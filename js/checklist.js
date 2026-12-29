// ── CHECKLISTS ─────────────────────────────────────────────────
// Task shape: { id, text, pts, done, pid, depth, collapsed, note, repeat, repeatCount, repeatGoal }
// depth: 0 = top-level, 1 = subtask, … up to checklistSettings.maxDepth
// pid: parent task id, or null for top-level
// collapsed: if true, children are hidden in the renderer

let lists=[], lidx=1, tidxc=1, activeList=null, totalPts=0;
let _dragSrcListId=null, _dragSrcTaskId=null;

// ── SETTINGS ────────────────────────────────────────────────────────────────
let checklistSettings = {
  fontSize: 'medium',      // 'xsmall' | 'small' | 'medium' | 'large' | 'xlarge'
  density: 'normal',       // 'supercompact' | 'compact' | 'normal' | 'relaxed'
  showPoints: true,
  defaultTaskPts: 10,
  defaultSubPts: 5,
  showProgressBar: true,
  confirmDelete: false,
  maxDepth: 2,             // max nesting depth (0-indexed); 2 = 3 levels
  dragReorder: true,       // allow vertical drag to reorder tasks
  dragIndent: true         // allow horizontal drag to reparent (indent/dedent)
};

// Returns the current max depth value (replaces old MAX_DEPTH constant)
function _maxDepth() { return checklistSettings.maxDepth; }

// Returns the deepest descendant depth offset relative to the given task's depth.
// e.g. if task is depth 1 and has a child at depth 2, returns 1.
function _maxDescendantOffset(tasks, id) {
  const children = tasks.filter(t => t.pid === id);
  if (!children.length) return 0;
  return 1 + Math.max(...children.map(c => _maxDescendantOffset(tasks, c.id)));
}

function _applyChecklistSettings() {
  const root = document.getElementById('checklistMain');
  if (!root) return;
  const fsMap = {
    xsmall: 'var(--text-2xs, 0.65rem)',
    small:  'var(--text-xs)',
    medium: 'var(--text-sm)',
    large:  'var(--text-base)',
    xlarge: 'var(--text-lg)'
  };
  root.style.setProperty('--cl-font-size', fsMap[checklistSettings.fontSize] || fsMap.medium);
  const pdMap = {
    supercompact: '1px var(--space-1)',
    compact: 'var(--space-1) var(--space-2)',
    normal: 'var(--space-3)',
    relaxed: 'var(--space-4) var(--space-5)'
  };
  root.style.setProperty('--cl-task-padding', pdMap[checklistSettings.density] || pdMap.normal);
  const pb = root.querySelector('.checklist-progress-bar');
  if (pb) pb.style.display = checklistSettings.showProgressBar ? '' : 'none';
}

function openChecklistSettings() {
  const panel = document.getElementById('clSettingsPanel');
  if (!panel) return;
  panel.classList.toggle('visible');
}

function _renderSettingsPanel() {
  let el = document.getElementById('clSettingsPanel');
  if (!el) {
    el = document.createElement('div');
    el.id = 'clSettingsPanel';
    el.className = 'cl-settings-panel';
    document.getElementById('checklistMain').prepend(el);
  }
  const d  = checklistSettings.density;
  const fs = checklistSettings.fontSize;
  const md = checklistSettings.maxDepth;
  el.innerHTML = `
    <div class="cl-settings-header">
      <span class="cl-settings-title"><i data-lucide="settings-2" style="width:13px;height:13px;vertical-align:-2px;"></i> List Settings</span>
      <button class="btn btn-icon btn-ghost btn-sm" onclick="openChecklistSettings()" title="Close settings"><i data-lucide="x" style="width:12px;height:12px;"></i></button>
    </div>
    <div class="cl-settings-grid">
      <div class="cl-settings-row">
        <label class="cl-settings-label">Font size</label>
        <div class="cl-seg-group">
          <button class="cl-seg-btn ${fs==='xsmall'?'active':''}" onclick="_clSetSetting('fontSize','xsmall')">XS</button>
          <button class="cl-seg-btn ${fs==='small'?'active':''}"  onclick="_clSetSetting('fontSize','small')">S</button>
          <button class="cl-seg-btn ${fs==='medium'?'active':''}" onclick="_clSetSetting('fontSize','medium')">M</button>
          <button class="cl-seg-btn ${fs==='large'?'active':''}"  onclick="_clSetSetting('fontSize','large')">L</button>
          <button class="cl-seg-btn ${fs==='xlarge'?'active':''}" onclick="_clSetSetting('fontSize','xlarge')">XL</button>
        </div>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Density</label>
        <div class="cl-seg-group">
          <button class="cl-seg-btn ${d==='supercompact'?'active':''}" onclick="_clSetSetting('density','supercompact')">S.Compact</button>
          <button class="cl-seg-btn ${d==='compact'?'active':''}"      onclick="_clSetSetting('density','compact')">Compact</button>
          <button class="cl-seg-btn ${d==='normal'?'active':''}"       onclick="_clSetSetting('density','normal')">Normal</button>
          <button class="cl-seg-btn ${d==='relaxed'?'active':''}"      onclick="_clSetSetting('density','relaxed')">Relaxed</button>
        </div>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Max nesting depth</label>
        <div class="cl-seg-group">
          <button class="cl-seg-btn ${md===1?'active':''}" onclick="_clSetSetting('maxDepth',1)">2 lvl</button>
          <button class="cl-seg-btn ${md===2?'active':''}" onclick="_clSetSetting('maxDepth',2)">3 lvl</button>
          <button class="cl-seg-btn ${md===3?'active':''}" onclick="_clSetSetting('maxDepth',3)">4 lvl</button>
          <button class="cl-seg-btn ${md===4?'active':''}" onclick="_clSetSetting('maxDepth',4)">5 lvl</button>
        </div>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Default task pts</label>
        <div class="num-wrap" style="width:80px;">
          <input type="number" id="clSetDefaultPts" value="${checklistSettings.defaultTaskPts}" min="1" max="999"
            onchange="_clSetSetting('defaultTaskPts', Math.max(1,parseInt(this.value)||1))">
          <div class="num-spin">
            <button onclick="_clStepSetting('defaultTaskPts',1)">▲</button>
            <button onclick="_clStepSetting('defaultTaskPts',-1)">▼</button>
          </div>
        </div>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Default subtask pts</label>
        <div class="num-wrap" style="width:80px;">
          <input type="number" id="clSetDefaultSubPts" value="${checklistSettings.defaultSubPts}" min="1" max="999"
            onchange="_clSetSetting('defaultSubPts', Math.max(1,parseInt(this.value)||1))">
          <div class="num-spin">
            <button onclick="_clStepSetting('defaultSubPts',1)">▲</button>
            <button onclick="_clStepSetting('defaultSubPts',-1)">▼</button>
          </div>
        </div>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Show points on tasks</label>
        <label class="cl-toggle-wrap">
          <input type="checkbox" ${checklistSettings.showPoints?'checked':''} onchange="_clSetSetting('showPoints',this.checked)">
          <span class="cl-toggle"></span>
        </label>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Show progress bar</label>
        <label class="cl-toggle-wrap">
          <input type="checkbox" ${checklistSettings.showProgressBar?'checked':''} onchange="_clSetSetting('showProgressBar',this.checked)">
          <span class="cl-toggle"></span>
        </label>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Confirm before deleting tasks</label>
        <label class="cl-toggle-wrap">
          <input type="checkbox" ${checklistSettings.confirmDelete?'checked':''} onchange="_clSetSetting('confirmDelete',this.checked)">
          <span class="cl-toggle"></span>
        </label>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Drag to reorder tasks</label>
        <label class="cl-toggle-wrap">
          <input type="checkbox" ${checklistSettings.dragReorder?'checked':''} onchange="_clSetSetting('dragReorder',this.checked)">
          <span class="cl-toggle"></span>
        </label>
      </div>
      <div class="cl-settings-row">
        <label class="cl-settings-label">Drag horizontally to indent/dedent</label>
        <label class="cl-toggle-wrap">
          <input type="checkbox" ${checklistSettings.dragIndent?'checked':''} onchange="_clSetSetting('dragIndent',this.checked)">
          <span class="cl-toggle"></span>
        </label>
      </div>
    </div>`;
  lucide.createIcons();
}

function _clSetSetting(key, value) {
  checklistSettings[key] = value;
  _renderSettingsPanel();
  _applyChecklistSettings();
  const ntp = document.getElementById('newTaskPts');
  if (ntp && key === 'defaultTaskPts') ntp.value = value;
}
function _clStepSetting(key, delta) {
  checklistSettings[key] = Math.max(1, (checklistSettings[key] || 1) + delta);
  _renderSettingsPanel();
  _applyChecklistSettings();
}

// ── HELPERS ──────────────────────────────────────────────────
function _getList(){ return lists.find(l=>l.id===activeList); }
function _getTask(id){ const l=_getList(); return l&&l.tasks.find(t=>t.id===id); }
function _descendants(tasks, pid){
  const direct=tasks.filter(t=>t.pid===pid);
  return direct.flatMap(t=>[t,..._descendants(tasks,t.id)]);
}
function _children(tasks, pid){ return tasks.filter(t=>t.pid===pid); }
function _reDepth(tasks, id, newDepth){
  const t=tasks.find(x=>x.id===id); if(!t) return;
  t.depth=newDepth;
  _children(tasks,id).forEach(c=>_reDepth(tasks,c.id,newDepth+1));
}

// ── LIST MANAGEMENT ────────────────────────────────────────────────
function openNewListModal(){ document.getElementById('newListModal').classList.remove('hidden'); document.getElementById('newListName').focus(); }
function createList(){
  const name=document.getElementById('newListName').value.trim();
  if(!name){ showToast('Enter a list name.','error'); return; }
  const icon=document.getElementById('newListIcon').value, id=lidx++;
  lists.push({id,name,icon,tasks:[]});
  closeModal('newListModal');
  document.getElementById('newListName').value='';
  renderLists(); selectList(id); showToast(`"${name}" created!`);
}

// ── RENAME LIST ──────────────────────────────────────────────────
function startRenameList(id){
  const list=lists.find(l=>l.id===id); if(!list) return;
  const titleEl=document.getElementById('checklist-title-text');
  if(!titleEl||titleEl.querySelector('input')) return;
  const inp=document.createElement('input');
  inp.style.cssText='font-family:var(--font-display);font-size:var(--text-lg);font-weight:700;background:var(--color-surface-2);border:1px solid var(--color-primary);border-radius:var(--radius-sm);padding:0 var(--space-2);color:var(--color-text);outline:none;width:100%;max-width:320px;';
  inp.value=list.name; titleEl.innerHTML=''; titleEl.appendChild(inp);
  inp.focus(); inp.select();
  const commit=()=>{ const val=inp.value.trim(); if(val) list.name=val; renderChecklist(); renderLists(); };
  inp.addEventListener('blur',commit);
  inp.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault();inp.blur();} if(e.key==='Escape'){inp.value=list.name;inp.blur();} e.stopPropagation(); });
}

// ── LIST DRAG-REORDER ───────────────────────────────────────────────
function _onListDragStart(e,id){ _dragSrcListId=id; e.dataTransfer.effectAllowed='move'; e.currentTarget.classList.add('dragging'); }
function _onListDragOver(e,id){ e.preventDefault(); if(_dragSrcListId===id) return; e.dataTransfer.dropEffect='move'; document.querySelectorAll('.list-item-btn').forEach(el=>el.classList.remove('drag-over')); e.currentTarget.classList.add('drag-over'); }
function _onListDrop(e,id){
  e.preventDefault();
  document.querySelectorAll('.list-item-btn').forEach(el=>el.classList.remove('drag-over','dragging'));
  if(_dragSrcListId===null||_dragSrcListId===id){ _dragSrcListId=null; return; }
  const from=lists.findIndex(l=>l.id===_dragSrcListId), to=lists.findIndex(l=>l.id===id);
  if(from<0||to<0){ _dragSrcListId=null; return; }
  const [moved]=lists.splice(from,1); lists.splice(to,0,moved);
  _dragSrcListId=null; renderLists();
}
function _onListDragEnd(){ document.querySelectorAll('.list-item-btn').forEach(el=>el.classList.remove('drag-over','dragging')); _dragSrcListId=null; }

function renderLists(){
  const sb=document.getElementById('listsSidebar');
  if(!lists.length){ sb.innerHTML='<p style="font-size:var(--text-xs);color:var(--color-text-faint);padding:var(--space-2);">No lists yet.</p>'; return; }
  sb.innerHTML=lists.map(l=>{
    const done=l.tasks.filter(t=>!t.pid&&t.done).length, tot=l.tasks.filter(t=>!t.pid).length;
    return `<div class="list-item-btn ${activeList===l.id?'active':''}"
      data-lid="${l.id}" draggable="true"
      onclick="if(!event.target.closest('.list-actions'))selectList(${l.id})"
      ondragstart="_onListDragStart(event,${l.id})" ondragover="_onListDragOver(event,${l.id})"
      ondrop="_onListDrop(event,${l.id})" ondragend="_onListDragEnd()" title="Drag to reorder" style="cursor:pointer;">
      <span class="list-label">${l.icon} ${l.name}</span>
      <span class="list-count">${done}/${tot}</span>
      <span class="list-actions" onclick="event.stopPropagation()">
        <button class="btn btn-icon btn-ghost btn-sm" title="Duplicate" onclick="duplicateList(${l.id})" style="width:22px;height:22px;"><i data-lucide="copy" style="width:10px;height:10px;"></i></button>
        <button class="btn btn-icon btn-danger btn-sm" title="Delete" onclick="deleteList(${l.id})" style="width:22px;height:22px;"><i data-lucide="trash-2" style="width:10px;height:10px;"></i></button>
      </span>
    </div>`;
  }).join('');
  lucide.createIcons();
}

function selectList(id){ activeList=id; renderLists(); renderChecklist(); }

// ── RENDER CHECKLIST ───────────────────────────────────────────────
function renderChecklist(){
  const main=document.getElementById('checklistMain'), list=_getList();
  if(!list) return;
  const top=list.tasks.filter(t=>!t.pid);
  const dpts=list.tasks.reduce((a,t)=>a+(t.done?t.pts:0),0);
  const tpts=list.tasks.reduce((a,t)=>a+t.pts,0);
  const dc=top.filter(t=>t.done).length, pct=top.length?Math.round(dc/top.length*100):0;
  const pbDisplay=checklistSettings.showProgressBar?'':'display:none;';
  main.innerHTML=`
    <div class="checklist-header">
      <div class="flex-row" style="gap:var(--space-2);min-width:0;">
        <span class="checklist-title" id="checklist-title-text">${list.icon} ${list.name}</span>
        <button class="btn btn-icon btn-ghost" style="width:26px;height:26px;flex-shrink:0;" title="Rename list" onclick="startRenameList(${list.id})">
          <i data-lucide="pencil" style="width:12px;height:12px;"></i>
        </button>
      </div>
      <div class="flex-row">
        <button class="btn btn-sm btn-ghost" onclick="clearDone()"><i data-lucide="check-check" style="width:12px;height:12px;"></i> Clear done</button>
        <button class="btn btn-icon btn-ghost" style="width:28px;height:28px;" title="List settings" onclick="openChecklistSettings()">
          <i data-lucide="settings-2" style="width:13px;height:13px;"></i>
        </button>
        <button class="btn btn-sm btn-danger" onclick="deleteList(${list.id})"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
      </div>
    </div>
    <div class="checklist-progress-bar" style="${pbDisplay}"><div class="checklist-progress-fill" style="width:${pct}%"></div></div>
    <div class="checklist-stats">
      <div class="stat-pill"><strong>${dc}</strong> / ${top.length} done</div>
      <div class="stat-pill"><strong>${pct}%</strong></div>
      <div class="stat-pill">✦ <strong>${dpts}</strong>/${tpts} pts</div>
    </div>
    <ul class="task-tree" id="taskTree">${_renderNodes(list.tasks,null)}</ul>
    <div class="add-task-row mt-3">
      <input type="text" id="newTaskInput" placeholder="Add a task… (Enter)" onkeydown="if(event.key==='Enter')addTask()">
      <div class="num-wrap"><input type="number" class="points-input" id="newTaskPts" value="${checklistSettings.defaultTaskPts}" min="1" max="100" title="Points"><div class="num-spin"><button onclick="stepNum('newTaskPts',1)">▲</button><button onclick="stepNum('newTaskPts',-1)">▼</button></div></div>
      <button class="btn btn-primary" onclick="addTask()"><i data-lucide="plus" style="width:13px;height:13px;"></i></button>
    </div>`;
  lucide.createIcons();
  _initExpandBtns();
  _applyChecklistSettings();
  _renderSettingsPanel();
  _attachTaskKeyboardNav();
  _attachPointerDrag();
}

// ── KEYBOARD NAVIGATION FOR TASKS ─────────────────────────────────────────────────
function _attachTaskKeyboardNav() {
  const tree = document.getElementById('taskTree');
  if (!tree || tree._klAttached) return;
  tree._klAttached = true;
  tree.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    const li = e.target.closest('.task-item');
    if (!li) return;
    const id = parseInt(li.id.replace('task-li-', ''));
    if (isNaN(id)) return;
    if (e.key === 'ArrowUp')   { e.preventDefault(); moveTaskUp(id); }
    if (e.key === 'ArrowDown') { e.preventDefault(); moveTaskDown(id); }
    if (e.key === 'ArrowRight'){ e.preventDefault(); indentTask(id); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); dedentTask(id); }
  });
}

// ── RECURSIVE NODE RENDERER ───────────────────────────────────────────────
function _renderNodes(tasks, pid){
  const siblings = tasks.filter(t=>t.pid===pid);
  return siblings.map((t, idx) => {
    const children=tasks.filter(c=>c.pid===t.id);
    const hasChildren=children.length>0;
    const isCollapsed=!!t.collapsed;
    const hasNote=t.note&&t.note.trim();
    const canHaveChildren=t.depth<_maxDepth();
    const depthClass=t.depth===0?'':('depth-'+t.depth);
    const isFirst = idx === 0;
    const isLast  = idx === siblings.length - 1;

    let collapseBtn='';
    if(canHaveChildren){
      if(!hasChildren){
        collapseBtn=`<span class="task-collapse-btn task-collapse-leaf" title="No subtasks yet">·</span>`;
      } else if(isCollapsed){
        collapseBtn=`<button class="task-collapse-btn task-collapse-closed" onclick="toggleCollapse(${t.id})" title="Expand subtasks">▶</button>`;
      } else {
        collapseBtn=`<button class="task-collapse-btn task-collapse-open" onclick="toggleCollapse(${t.id})" title="Collapse subtasks">▼</button>`;
      }
    }

    const childrenHtml=(!isCollapsed&&hasChildren)
      ? `<ul class="task-tree task-tree--nested">${_renderNodes(tasks,t.id)}</ul>`
      : '';

    const isRepeat = !!t.repeat;
    const rCount   = t.repeatCount || 0;
    const rGoal    = t.repeatGoal  || 0;
    const goalMet  = isRepeat && rGoal > 0 && rCount >= rGoal;
    let checkWidget;
    if (isRepeat) {
      const label = rGoal > 0 ? `${rCount}/${rGoal}` : `+${rCount}`;
      checkWidget = `<button class="task-repeat-btn${goalMet?' goal-met':''}" onclick="incrementRepeat(${t.id})" title="${goalMet?'Goal reached — click to reset':'Click to count one repetition'}">${label}</button>`;
    } else {
      checkWidget = `<div class="task-check" onclick="toggleTask(${t.id})" role="checkbox" aria-checked="${t.done}">${t.done?'<i data-lucide="check" style="width:11px;height:11px;"></i>':''}</div>`;
    }

    const ptsDisplay = checklistSettings.showPoints ? '' : 'display:none;';

    return `<li class="task-item ${t.done?'done':''} ${depthClass}" id="task-li-${t.id}"
        tabindex="0"
        data-task-id="${t.id}">
      <div class="task-drag-group">
        <span class="task-drag-handle" data-drag-handle title="Drag to reorder · drag left/right to indent/dedent">⠷</span>
        <div class="task-order-btns">
          <button class="task-order-btn${isFirst?' disabled':''}" onclick="moveTaskUp(${t.id})" title="Move up (Alt+↑)" ${isFirst?'disabled':''}>▲</button>
          <button class="task-order-btn${isLast?' disabled':''}" onclick="moveTaskDown(${t.id})" title="Move down (Alt+↓)" ${isLast?'disabled':''}>▼</button>
        </div>
      </div>
      ${collapseBtn}
      ${checkWidget}
      <div class="task-body">
        <div class="task-main-row">
          <span class="task-text" id="task-text-${t.id}">${t.text}</span>
          <span class="task-points" id="task-pts-${t.id}" style="${ptsDisplay}cursor:pointer;" onclick="editTaskPts(${t.id})" title="Click to edit points">✦${t.pts}</span>
          <div class="task-actions">
            <button class="btn btn-icon btn-ghost btn-sm" title="Edit" onclick="editTask(${t.id})"><i data-lucide="pencil" style="width:11px;height:11px;"></i></button>
            <button class="btn btn-icon btn-ghost btn-sm" title="Note" onclick="toggleNote(${t.id})"><i data-lucide="sticky-note" style="width:11px;height:11px;"></i></button>
            <button class="btn btn-icon btn-ghost btn-sm" title="Copy" onclick="copyTask(${t.id})"><i data-lucide="copy" style="width:11px;height:11px;"></i></button>
            <button class="btn btn-icon btn-ghost btn-sm ${isRepeat?'text-primary':''}" title="${isRepeat?'Repeatable (click to disable)':'Make repeatable'}" onclick="toggleRepeat(${t.id})">
              <i data-lucide="repeat" style="width:11px;height:11px;${isRepeat?'color:var(--color-primary);':''}"></i>
            </button>
            ${canHaveChildren
              ? `<button class="btn btn-icon btn-ghost btn-sm" title="Add subtask" onclick="showSubAdd(${t.id})"><i data-lucide="corner-down-right" style="width:11px;height:11px;"></i></button>`
              : ''}
            <button class="btn btn-icon btn-danger btn-sm" onclick="delTask(${t.id})"><i data-lucide="x" style="width:11px;height:11px;"></i></button>
          </div>
        </div>
        <button class="task-expand-btn" id="task-expbtn-${t.id}" onclick="toggleTaskExpand(${t.id})">Show more</button>
        ${hasNote
          ?`<div class="task-note" id="task-note-${t.id}">${t.note}</div><button class="task-expand-btn" id="task-notebtn-${t.id}" onclick="toggleNoteExpand(${t.id})">Show more</button>`
          :`<div class="task-note" id="task-note-${t.id}" style="display:none;"></div>`}
        <textarea class="task-note-input" id="task-note-input-${t.id}" placeholder="Add a note…" onblur="saveNote(${t.id})">${t.note||''}</textarea>
        ${childrenHtml}
        ${canHaveChildren?`
        <div class="sub-add-row" id="sub-add-row-${t.id}">
          <input type="text" id="sub-input-${t.id}" placeholder="Subtask… (Enter adds · Tab indents · Shift+Tab dedents)"
            style="flex:1;font-size:var(--text-xs);" onkeydown="_onSubKey(event,${t.id})">
          <div class="num-wrap">
            <input type="number" id="sub-pts-${t.id}" value="${checklistSettings.defaultSubPts}" min="1" max="100" style="width:48px;font-size:var(--text-xs);" title="Points">
            <div class="num-spin"><button onclick="stepNum('sub-pts-${t.id}',1)">▲</button><button onclick="stepNum('sub-pts-${t.id}',-1)">▼</button></div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="commitSub(${t.id})">Add</button>
          <button class="btn btn-ghost btn-sm" onclick="cancelSub(${t.id})">✕</button>
        </div>`:''}
      </div>
    </li>`;
  }).join('');
}

// ── POINTER-DRAG: REORDER + FREE-FORM REPARENT ───────────────────────────────
// dragReorder setting gates vertical swap.
// dragIndent setting gates horizontal reparent (indent = become child of drop target;
//   dedent = move up one level, keeping position near drop target).
// No setPointerCapture — document listeners cover the full viewport.
let _pd = {
  active: false,
  taskId: null,
  ghost: null,
  overTaskId: null,
  startX: 0,
  startY: 0,
  offsetX: 0,
  offsetY: 0,
  indentHint: null   // 'indent' | 'dedent' | null
};

const INDENT_THRESHOLD = 48;

let _pdDocListenersAttached = false;
function _ensurePdDocListeners() {
  if (_pdDocListenersAttached) return;
  _pdDocListenersAttached = true;
  document.addEventListener('pointermove',   _pdMove,   { passive: false });
  document.addEventListener('pointerup',     _pdEnd);
  document.addEventListener('pointercancel', _pdCancel);
}

function _attachPointerDrag() {
  _ensurePdDocListeners();
  const tree = document.getElementById('taskTree');
  if (!tree) return;
  tree.addEventListener('pointerdown', _pdStart, { passive: false });
}

function _pdStart(e) {
  const handle = e.target.closest('[data-drag-handle]');
  if (!handle) return;
  const li = handle.closest('.task-item');
  if (!li) return;
  const taskId = parseInt(li.dataset.taskId);
  if (isNaN(taskId)) return;

  e.preventDefault();
  // No setPointerCapture — it would swallow document-level events.

  const rect = li.getBoundingClientRect();
  _pd.active  = true;
  _pd.taskId  = taskId;
  _pd.startX  = e.clientX;
  _pd.startY  = e.clientY;
  _pd.offsetX = e.clientX - rect.left;
  _pd.offsetY = e.clientY - rect.top;
  _pd.overTaskId  = null;
  _pd.indentHint  = null;

  const ghost = li.cloneNode(true);
  ghost.id = 'pd-ghost';
  ghost.style.cssText = `position:fixed;z-index:9999;pointer-events:none;width:${rect.width}px;opacity:0.85;box-shadow:0 8px 32px oklch(0 0 0/0.25);left:${rect.left}px;top:${rect.top}px;transition:none;`;
  document.body.appendChild(ghost);
  _pd.ghost = ghost;
  li.classList.add('pd-dragging');
}

function _pdMove(e) {
  if (!_pd.active) return;
  e.preventDefault();

  _pd.ghost.style.left = (e.clientX - _pd.offsetX) + 'px';
  _pd.ghost.style.top  = (e.clientY - _pd.offsetY) + 'px';

  const dx = e.clientX - _pd.startX;

  // Horizontal indent/dedent hint
  let newHint = null;
  if (checklistSettings.dragIndent) {
    if (dx > INDENT_THRESHOLD)       newHint = 'indent';
    else if (dx < -INDENT_THRESHOLD) newHint = 'dedent';
  }
  if (newHint !== _pd.indentHint) {
    _pd.indentHint = newHint;
    _updateIndentIndicator(newHint);
  }

  // Track nearest task for drop target (used by both reorder and reparent)
  const items = document.querySelectorAll('#taskTree .task-item:not(.pd-dragging)');
  let best = null, bestDist = Infinity;
  items.forEach(item => {
    const r = item.getBoundingClientRect();
    const dist = Math.abs(e.clientY - (r.top + r.height / 2));
    if (dist < bestDist) { bestDist = dist; best = item; }
  });
  const overTaskId = best ? parseInt(best.dataset.taskId) : null;
  if (overTaskId !== _pd.overTaskId) {
    _pd.overTaskId = overTaskId;
    document.querySelectorAll('.task-item').forEach(el => el.classList.remove('pd-drop-target'));
    if (best && (checklistSettings.dragIndent && newHint || checklistSettings.dragReorder)) {
      best.classList.add('pd-drop-target');
    }
  }
}

function _updateIndentIndicator(hint) {
  const old = _pd.ghost && _pd.ghost.querySelector('#pd-indent-hint');
  if (old) old.remove();
  if (!hint || !_pd.ghost) return;
  const ind = document.createElement('div');
  ind.id = 'pd-indent-hint';
  ind.className = 'pd-indent-hint';
  ind.textContent = hint === 'indent' ? '→ Make child of target' : '← Move up one level';
  _pd.ghost.appendChild(ind);
}

function _pdGlow(srcId, targetId) {
  // Brief glow on both old and new positions after a swap/reparent
  requestAnimationFrame(() => {
    [srcId, targetId].forEach(id => {
      const li = document.getElementById('task-li-' + id);
      if (!li) return;
      li.classList.remove('pd-swap-glow');
      void li.offsetWidth; // reflow to restart animation
      li.classList.add('pd-swap-glow');
      li.addEventListener('animationend', () => li.classList.remove('pd-swap-glow'), { once: true });
    });
  });
}

function _pdEnd(e) {
  if (!_pd.active) return;

  const srcId    = _pd.taskId;
  const hint     = _pd.indentHint;
  const targetId = _pd.overTaskId;

  _pdCleanup();
  _pdReset();

  const list = _getList(); if (!list) return;

  // ── Horizontal drag: free-form reparent ──
  if (checklistSettings.dragIndent && hint && targetId !== null && targetId !== srcId) {
    const src    = list.tasks.find(t => t.id === srcId);
    const target = list.tasks.find(t => t.id === targetId);
    if (!src || !target) return;

    if (hint === 'indent') {
      // Make src a child of target (appended at end of target's children)
      const wouldBeDepth = target.depth + 1;
      const offset = _maxDescendantOffset(list.tasks, srcId);
      if (wouldBeDepth + offset > _maxDepth()) {
        showToast(`Can't indent: would exceed max depth (${_maxDepth() + 1} levels).`, 'error');
        return;
      }
      // Prevent making a task a child of its own descendant
      const descIds = new Set(_descendants(list.tasks, srcId).map(t => t.id));
      if (descIds.has(targetId)) {
        showToast("Can't indent a task under its own subtask.", 'error');
        return;
      }
      src.pid = target.id;
      _reDepth(list.tasks, srcId, wouldBeDepth);
      target.collapsed = false;
    } else {
      // dedent: move src up one level (become sibling of its current parent)
      if (src.depth === 0) { showToast('Already at top level.'); return; }
      const parent = list.tasks.find(t => t.id === src.pid);
      src.pid = parent ? parent.pid : null;
      _reDepth(list.tasks, srcId, src.depth - 1);
    }
    renderChecklist(); renderLists();
    _pdGlow(srcId, targetId);
    return;
  }

  // ── Vertical drag: reorder (same or cross parent) ──
  if (!checklistSettings.dragReorder) return;
  if (targetId === null || targetId === srcId) return;

  const src    = list.tasks.find(t => t.id === srcId);
  const target = list.tasks.find(t => t.id === targetId);
  if (!src || !target) return;

  if (src.pid === target.pid) {
    // Same-level reorder
    const siblings  = list.tasks.filter(t => t.pid === src.pid);
    const fromIdx   = siblings.findIndex(t => t.id === srcId);
    const toIdx     = siblings.findIndex(t => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const otherTasks = list.tasks.filter(t => t.pid !== src.pid);
    siblings.splice(fromIdx, 1);
    siblings.splice(toIdx, 0, src);
    list.tasks = [...otherTasks, ...siblings];
  } else {
    // Cross-parent: move src to be a sibling of target (under target's parent)
    const wouldBeDepth = target.depth;
    const offset = _maxDescendantOffset(list.tasks, srcId);
    if (wouldBeDepth + offset > _maxDepth()) {
      showToast(`Can't move here: would exceed max depth (${_maxDepth() + 1} levels).`, 'error');
      return;
    }
    const descIds = new Set(_descendants(list.tasks, srcId).map(t => t.id));
    if (descIds.has(targetId)) {
      showToast("Can't move a task under its own subtask.", 'error');
      return;
    }
    // Remove src from its current sibling group
    const oldSiblings = list.tasks.filter(t => t.pid === src.pid && t.id !== srcId);
    const newSiblings = list.tasks.filter(t => t.pid === target.pid);
    const toIdx = newSiblings.findIndex(t => t.id === targetId);
    newSiblings.splice(toIdx, 0, src);
    src.pid = target.pid;
    _reDepth(list.tasks, srcId, wouldBeDepth);
    // Rebuild tasks array preserving all other tasks
    const others = list.tasks.filter(t => t.pid !== src.pid && t.pid !== (src.pid) && t.id !== srcId && !oldSiblings.includes(t) && !newSiblings.includes(t));
    list.tasks = list.tasks.filter(t => t.id !== srcId && t.pid !== (target.pid === null ? undefined : target.pid) || false);
    // Simpler: just fix the moved task in place
    src.pid = target.pid;
    _reDepth(list.tasks, srcId, target.depth);
  }

  renderChecklist(); renderLists();
  _pdGlow(srcId, targetId);
}

function _pdCancel() {
  if (!_pd.active) return;
  _pdCleanup();
  _pdReset();
}

function _pdCleanup() {
  if (_pd.ghost) { _pd.ghost.remove(); _pd.ghost = null; }
  document.querySelectorAll('.pd-dragging, .pd-drop-target').forEach(el => {
    el.classList.remove('pd-dragging', 'pd-drop-target');
  });
}

function _pdReset() {
  _pd.active     = false;
  _pd.taskId     = null;
  _pd.ghost      = null;
  _pd.overTaskId = null;
  _pd.indentHint = null;
}

// ── MOVE TASK UP / DOWN ──────────────────────────────────────────────────────
function moveTaskUp(id) {
  const list = _getList(); if (!list) return;
  const t = list.tasks.find(x => x.id === id); if (!t) return;
  const siblings = list.tasks.filter(x => x.pid === t.pid);
  const idx = siblings.findIndex(x => x.id === id);
  if (idx <= 0) return;
  const other = list.tasks.filter(x => x.pid !== t.pid);
  siblings.splice(idx, 1); siblings.splice(idx - 1, 0, t);
  list.tasks = [...other, ...siblings];
  renderChecklist(); renderLists();
  requestAnimationFrame(() => { const li = document.getElementById('task-li-' + id); if (li) li.focus(); });
}
function moveTaskDown(id) {
  const list = _getList(); if (!list) return;
  const t = list.tasks.find(x => x.id === id); if (!t) return;
  const siblings = list.tasks.filter(x => x.pid === t.pid);
  const idx = siblings.findIndex(x => x.id === id);
  if (idx < 0 || idx >= siblings.length - 1) return;
  const other = list.tasks.filter(x => x.pid !== t.pid);
  siblings.splice(idx, 1); siblings.splice(idx + 1, 0, t);
  list.tasks = [...other, ...siblings];
  renderChecklist(); renderLists();
  requestAnimationFrame(() => { const li = document.getElementById('task-li-' + id); if (li) li.focus(); });
}

// ── COLLAPSE ─────────────────────────────────────────────────────────────────
function toggleCollapse(id){
  const t=_getTask(id); if(!t) return;
  t.collapsed=!t.collapsed;
  renderChecklist();
}

// ── REPEAT GOAL MODAL ────────────────────────────────────────────────────────
let _repeatGoalPendingId = null;

function _ensureRepeatGoalModal(){
  if(document.getElementById('repeatGoalModal')) return;
  const el = document.createElement('div');
  el.id = 'repeatGoalModal';
  el.className = 'repeat-goal-modal-overlay hidden';
  el.innerHTML = `
    <div class="repeat-goal-modal" role="dialog" aria-modal="true" aria-labelledby="rgmTitle">
      <h3 id="rgmTitle">Set repeat goal</h3>
      <p>How many repetitions = task complete?<br>Leave blank or set 0 for unlimited (no auto-complete).</p>
      <input type="number" id="rgmInput" min="0" placeholder="e.g. 10" />
      <div class="repeat-goal-modal-actions">
        <button class="btn btn-ghost" onclick="_cancelRepeatGoalModal()">Cancel</button>
        <button class="btn btn-primary" onclick="_confirmRepeatGoalModal()">Confirm</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  el.addEventListener('click', e => { if(e.target === el) _cancelRepeatGoalModal(); });
  document.getElementById('rgmInput').addEventListener('keydown', e => {
    if(e.key === 'Enter') _confirmRepeatGoalModal();
    if(e.key === 'Escape') _cancelRepeatGoalModal();
  });
}

function _openRepeatGoalModal(taskId){
  _ensureRepeatGoalModal();
  _repeatGoalPendingId = taskId;
  const overlay = document.getElementById('repeatGoalModal');
  const inp = document.getElementById('rgmInput');
  inp.value = '';
  overlay.classList.remove('hidden');
  requestAnimationFrame(() => inp.focus());
}

function _cancelRepeatGoalModal(){
  document.getElementById('repeatGoalModal').classList.add('hidden');
  _repeatGoalPendingId = null;
}

function _confirmRepeatGoalModal(){
  const id = _repeatGoalPendingId;
  document.getElementById('repeatGoalModal').classList.add('hidden');
  _repeatGoalPendingId = null;
  if(id === null) return;
  const raw = document.getElementById('rgmInput').value;
  const goal = Math.max(0, parseInt(raw) || 0);
  const list = _getList(); if(!list) return;
  const t = list.tasks.find(x => x.id === id); if(!t) return;
  t.repeat = true;
  t.repeatCount = 0;
  t.repeatGoal  = goal;
  t.done = false;
  renderChecklist();
}

// ── REPEAT TASK ─────────────────────────────────────────────────────────────
function toggleRepeat(id){
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  if(!t.repeat){
    _openRepeatGoalModal(id);
  } else {
    t.repeat = false;
    t.repeatCount = 0;
    t.repeatGoal  = 0;
    renderChecklist();
  }
}

function incrementRepeat(id){
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t||!t.repeat) return;

  const goalMet = t.repeatGoal > 0 && (t.repeatCount||0) >= t.repeatGoal;
  if(goalMet){
    t.repeatCount = 0;
    t.done = false;
    renderChecklist();
    return;
  }

  const prevCount = t.repeatCount || 0;
  t.repeatCount = prevCount + 1;

  requestAnimationFrame(()=>{
    const btn = document.querySelector(`#task-li-${id} .task-repeat-btn`);
    if(btn){ btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump'); }
  });

  if(t.repeatGoal > 0){
    const pts   = t.pts;
    const goal  = t.repeatGoal;
    const after  = Math.floor(pts * t.repeatCount / goal);
    const before = Math.floor(pts * prevCount      / goal);
    const award  = after - before;
    if(award > 0){
      totalPts += award;
      updateHeaderPts();
      if(typeof rewardsRender==='function') rewardsRender();
    }
    if(t.repeatCount >= goal){
      t.done = true;
      archNotify('task_done');
      showToast(`✦ +${award} pts! "${t.text}" — goal reached!`, 'success');
    } else {
      showToast(`↻ ${t.text}: ${t.repeatCount} / ${goal} reps${award>0?' (+'+award+' pts)':''}`);
    }
  } else {
    totalPts += t.pts;
    updateHeaderPts();
    if(typeof rewardsRender==='function') rewardsRender();
    showToast(`↻ ${t.text}: ${t.repeatCount} reps (+${t.pts} pts)`);
  }

  renderChecklist(); renderLists();
}

// ── KEYBOARD NAV FOR SUB-INPUTS ──────────────────────────────────────────────
function _onSubKey(e, pid){
  if(e.key==='Escape'){ e.preventDefault(); cancelSub(pid); return; }
  if(e.key==='Enter'){
    e.preventDefault();
    const inp=document.getElementById('sub-input-'+pid);
    if(!inp||!inp.value.trim()) return;
    _commitSubReturningId(pid);
    renderChecklist(); renderLists();
    requestAnimationFrame(()=>{
      showSubAdd(pid);
      const ni=document.getElementById('sub-input-'+pid); if(ni) ni.focus();
    });
    return;
  }
  if(e.key==='Tab'){
    e.preventDefault();
    const inp=document.getElementById('sub-input-'+pid);
    if(e.shiftKey){
      if(inp&&inp.value.trim()){
        const newId=_commitSubReturningId(pid);
        if(newId!==null){ renderChecklist(); renderLists(); dedentTask(newId); }
      } else { cancelSub(pid); }
    } else {
      if(!inp||!inp.value.trim()) return;
      const newId=_commitSubReturningId(pid);
      if(newId!==null){ renderChecklist(); renderLists(); indentTask(newId); }
    }
    return;
  }
}

// ── INDENT / DEDENT (keyboard / button) ──────────────────────────────────────
// These operate on the "sibling above" convention (standard for keyboard UX).
// Drag-based reparenting (free-form, any target) is handled in _pdEnd.
function indentTask(id){
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  const offset = _maxDescendantOffset(list.tasks, id);
  if(t.depth + 1 + offset > _maxDepth()){
    showToast(`Can't indent: max depth is ${_maxDepth()+1} levels.`,'error'); return;
  }
  const siblings=list.tasks.filter(x=>x.pid===t.pid);
  const idx=siblings.findIndex(x=>x.id===id);
  if(idx<1){ showToast('No task above at this level to indent under.'); return; }
  const newParent=siblings[idx-1];
  t.pid=newParent.id;
  _reDepth(list.tasks, id, newParent.depth+1);
  newParent.collapsed=false;
  renderChecklist(); renderLists();
}
function dedentTask(id){
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  if(t.depth===0){ showToast('Already at top level.'); return; }
  const parent=list.tasks.find(x=>x.id===t.pid);
  t.pid=parent?parent.pid:null;
  _reDepth(list.tasks, id, t.depth-1);
  renderChecklist(); renderLists();
}

// ── TASK CRUD ──────────────────────────────────────────────────────────────────
function addTask(){
  const list=_getList(); if(!list) return;
  const inp=document.getElementById('newTaskInput'), text=inp.value.trim(); if(!text) return;
  const pts=Math.max(1,parseInt(document.getElementById('newTaskPts').value)||checklistSettings.defaultTaskPts);
  list.tasks.push({id:tidxc++,text,pts,done:false,pid:null,depth:0,collapsed:false,note:'',repeat:false,repeatCount:0,repeatGoal:0});
  inp.value=''; renderChecklist(); renderLists();
  requestAnimationFrame(()=>{ const ni=document.getElementById('newTaskInput'); if(ni) ni.focus(); });
}

function showSubAdd(pid){
  const row=document.getElementById('sub-add-row-'+pid); if(!row) return;
  const wasVisible=row.classList.contains('visible');
  document.querySelectorAll('.sub-add-row.visible').forEach(r=>r.classList.remove('visible'));
  if(!wasVisible){ row.classList.add('visible'); const inp=document.getElementById('sub-input-'+pid); if(inp) inp.focus(); }
}
function cancelSub(pid){
  const row=document.getElementById('sub-add-row-'+pid); if(row) row.classList.remove('visible');
}

function _commitSubReturningId(pid){
  const inp=document.getElementById('sub-input-'+pid); if(!inp) return null;
  const text=inp.value.trim(); if(!text) return null;
  const ptsEl=document.getElementById('sub-pts-'+pid);
  const pts=Math.max(1,parseInt(ptsEl?.value)||checklistSettings.defaultSubPts);
  const list=_getList(); if(!list) return null;
  const parent=list.tasks.find(t=>t.id===pid);
  const newDepth=parent?parent.depth+1:0;
  const newId=tidxc++;
  list.tasks.push({id:newId,text,pts,done:false,pid,depth:newDepth,collapsed:false,note:'',repeat:false,repeatCount:0,repeatGoal:0});
  inp.value='';
  return newId;
}
function commitSub(pid){
  const id=_commitSubReturningId(pid);
  if(id===null) return;
  renderChecklist(); renderLists();
  requestAnimationFrame(()=>{
    showSubAdd(pid);
    const ni=document.getElementById('sub-input-'+pid); if(ni) ni.focus();
  });
}

function editTask(id){
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  const span=document.getElementById('task-text-'+id); if(!span) return;
  const oldText=t.text;
  span.outerHTML=`<input class="task-edit-input" id="task-edit-${id}"
    value="${oldText.replace(/"/g,'&quot;')}"
    onblur="saveEdit(${id})"
    onkeydown="if(event.key==='Enter')saveEdit(${id});if(event.key==='Escape'){this.value='${oldText.replace(/'/g,"\\'")}';saveEdit(${id});}">`;
  const inp=document.getElementById('task-edit-'+id); if(inp){ inp.focus(); inp.select(); }
}
function saveEdit(id){
  const inp=document.getElementById('task-edit-'+id); if(!inp) return;
  const val=inp.value.trim();
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  if(val) t.text=val; renderChecklist();
}

// ── EDIT POINTS INLINE ────────────────────────────────────────────────────────
function editTaskPts(id) {
  const list = _getList(); if (!list) return;
  const t = list.tasks.find(x => x.id === id); if (!t) return;
  const span = document.getElementById('task-pts-' + id); if (!span) return;
  const oldPts = t.pts;
  span.outerHTML = `<input class="task-pts-edit-input" id="task-pts-edit-${id}"
    type="number" value="${oldPts}" min="1" max="9999" style="width:56px;"
    onblur="saveTaskPts(${id})"
    onkeydown="if(event.key==='Enter')saveTaskPts(${id});if(event.key==='Escape'){document.getElementById('task-pts-edit-${id}').value=${oldPts};saveTaskPts(${id});}">`;
  const inp = document.getElementById('task-pts-edit-' + id);
  if (inp) { inp.focus(); inp.select(); }
}
function saveTaskPts(id) {
  const inp = document.getElementById('task-pts-edit-' + id); if (!inp) return;
  const val = Math.max(1, parseInt(inp.value) || 1);
  const list = _getList(); if (!list) return;
  const t = list.tasks.find(x => x.id === id); if (!t) return;
  t.pts = val;
  renderChecklist();
}

function toggleNote(id){
  const area=document.getElementById('task-note-input-'+id); if(!area) return;
  const vis=area.classList.toggle('visible');
  if(vis){ area.focus(); area.setSelectionRange(area.value.length,area.value.length); }
}
function saveNote(id){
  const area=document.getElementById('task-note-input-'+id); if(!area) return;
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  t.note=area.value.trim(); renderChecklist();
}

function copyTask(id){
  const list=_getList(); if(!list) return;
  const t=list.tasks.find(x=>x.id===id); if(!t) return;
  const cloneSubtree=(src, newPid, newDepth)=>{
    const nid=tidxc++;
    list.tasks.push({id:nid,text:src.id===id?src.text+' (copy)':src.text,pts:src.pts,done:false,pid:newPid,depth:newDepth,collapsed:false,note:src.note||'',repeat:src.repeat||false,repeatCount:0,repeatGoal:src.repeatGoal||0});
    _children(list.tasks,src.id).forEach(c=>cloneSubtree(c,nid,newDepth+1));
  };
  cloneSubtree(t,t.pid,t.depth);
  renderChecklist(); renderLists(); showToast('Task copied!');
}

function delTask(id){
  if (checklistSettings.confirmDelete) {
    const list = _getList(); if (!list) return;
    const t = list.tasks.find(x => x.id === id); if (!t) return;
    askConfirm(`Delete task "${t.text}"?`, 'Delete Task', 'Delete', (yes) => {
      if (!yes) return;
      _doDelTask(id);
    });
  } else {
    _doDelTask(id);
  }
}
function _doDelTask(id) {
  const list=_getList(); if(!list) return;
  const toRemove=new Set([id,..._descendants(list.tasks,id).map(t=>t.id)]);
  list.tasks=list.tasks.filter(t=>!toRemove.has(t.id));
  renderChecklist(); renderLists();
}

function toggleTask(id){
  const list=_getList(); if(!list) return;
  const task=list.tasks.find(t=>t.id===id); if(!task) return;
  task.done=!task.done;
  if(task.done){
    const desc=_descendants(list.tasks,id).filter(t=>!t.done);
    desc.forEach(t=>{ t.done=true; totalPts+=t.pts; });
    totalPts+=task.pts;
    updateHeaderPts();
    if(typeof rewardsRender==='function') rewardsRender();
    archNotify('task_done');
    showToast(`✦ +${task.pts} pts! "${task.text}"`, 'success');
  } else {
    _descendants(list.tasks,id).forEach(t=>{ if(t.done){ t.done=false; totalPts=Math.max(0,totalPts-t.pts); } });
    totalPts=Math.max(0,totalPts-task.pts);
    updateHeaderPts();
    if(typeof rewardsRender==='function') rewardsRender();
  }
  renderChecklist(); renderLists();
}

function clearDone(){
  const list=_getList(); if(!list) return;
  const toRemove=new Set();
  list.tasks.filter(t=>t.done).forEach(t=>{
    toRemove.add(t.id);
    _descendants(list.tasks,t.id).forEach(d=>toRemove.add(d.id));
  });
  list.tasks=list.tasks.filter(t=>!toRemove.has(t.id));
  renderChecklist(); renderLists();
}

function duplicateList(id){
  const orig=lists.find(l=>l.id===id); if(!orig) return;
  const newId=lidx++; const idMap={};
  const newTasks=[];
  const queue=[...orig.tasks.filter(t=>t.pid===null)];
  while(queue.length){
    const t=queue.shift();
    const nid=tidxc++; idMap[t.id]=nid;
    newTasks.push({...t,id:nid,pid:t.pid!==null?idMap[t.pid]:null,done:false,collapsed:false,repeatCount:0});
    orig.tasks.filter(c=>c.pid===t.id).forEach(c=>queue.push(c));
  }
  lists.push({id:newId,name:orig.name+' (copy)',icon:orig.icon,tasks:newTasks});
  renderLists(); selectList(newId); showToast(`"${orig.name}" duplicated!`);
}

function deleteList(id){
  const nm=(lists.find(l=>l.id===id)||{}).name||'list';
  askConfirm(`Delete list "${nm}"? This cannot be undone.`,'Delete List','Delete',(yes)=>{
    if(!yes) return;
    lists=lists.filter(l=>l.id!==id);
    if(activeList===id){ activeList=lists[0]?.id||null; }
    renderLists();
    if(activeList) renderChecklist();
    else document.getElementById('checklistMain').innerHTML='<div style="text-align:center;padding:var(--space-12);color:var(--color-text-faint);font-size:var(--text-sm);"><p>Select or create a list.</p></div>';
  });
}

// ── EXPAND / OVERFLOW BUTTONS ─────────────────────────────────────────────────
function _checkOverflow(el){ return el&&el.scrollHeight>el.clientHeight+2; }
function _initExpandBtns(){
  requestAnimationFrame(()=>{
    document.querySelectorAll('.task-text').forEach(el=>{
      const id=el.id.replace('task-text-',''); const btn=document.getElementById('task-expbtn-'+id);
      if(btn) btn.classList.toggle('visible',_checkOverflow(el));
    });
    document.querySelectorAll('.task-note').forEach(el=>{
      if(el.style.display==='none') return;
      const id=el.id.replace('task-note-',''); const btn=document.getElementById('task-notebtn-'+id);
      if(btn) btn.classList.toggle('visible',_checkOverflow(el));
    });
  });
}
function toggleTaskExpand(id){
  const el=document.getElementById('task-text-'+id), btn=document.getElementById('task-expbtn-'+id);
  if(!el) return; el.classList.toggle('expanded'); if(btn) btn.textContent=el.classList.contains('expanded')?'Show less':'Show more';
}
function toggleNoteExpand(id){
  const el=document.getElementById('task-note-'+id), btn=document.getElementById('task-notebtn-'+id);
  if(!el) return; el.classList.toggle('expanded'); if(btn) btn.textContent=el.classList.contains('expanded')?'Show less':'Show more';
}

// ── POINTS + HEADER ────────────────────────────────────────────────────────────
function updateHeaderPts(){
  const hp=document.getElementById('headerPoints'); if(hp) hp.textContent=`✦ ${totalPts} pts`;
  const lvl=document.getElementById('owlLevel'); if(lvl) lvl.textContent=Math.floor(totalPts/100)+1;
  const wiz=document.getElementById('owlWisdom'); if(wiz) wiz.textContent=totalPts;
}

// ── PERSISTENCE ───────────────────────────────────────────────────────────
registerStore('checklists', {
  save(){ return { lists, activeList, totalPts, settings: checklistSettings }; },
  load(d){
    lists = Array.isArray(d.lists) ? JSON.parse(JSON.stringify(d.lists)) : [];
    lidx  = lists.reduce((m,l)=>Math.max(m,l.id||0),0)+1;
    tidxc = lists.reduce((m,l)=>Math.max(m, ...(Array.isArray(l.tasks)?l.tasks.map(t=>t.id||0):[0])),0)+1;
    if(Number.isFinite(d.totalPts)) totalPts = Math.max(0, d.totalPts);
    if(d.settings && typeof d.settings==='object'){
      Object.keys(checklistSettings).forEach(k=>{ if(k in d.settings) checklistSettings[k]=d.settings[k]; });
    }
    _applyChecklistSettings();
    updateHeaderPts();
    activeList = lists.some(l=>l.id===d.activeList) ? d.activeList : (lists[0] ? lists[0].id : null);
    renderLists();
    if(activeList) renderChecklist();
    else document.getElementById('checklistMain').innerHTML='<div style="text-align:center;padding:var(--space-12);color:var(--color-text-faint);font-size:var(--text-sm);"><p>Select or create a list.</p></div>';
  },
  // Merge import: lists are added with new ids (task parent links remapped).
  // Points and checklist settings stay as they are.
  merge(d, ctx){
    if(!Array.isArray(d.lists) || !d.lists.length) return;
    d.lists.forEach(src=>{
      const l = JSON.parse(JSON.stringify(src));
      const map = new Map();
      (l.tasks||[]).forEach(t=>map.set(t.id, tidxc++));
      l.tasks = (l.tasks||[]).map(t=>({ ...t, id:map.get(t.id), pid: t.pid==null ? null : (map.get(t.pid) ?? null) }));
      l.id = lidx++;
      lists.push(l);
    });
    if(!activeList && lists.length) activeList = lists[0].id;
    renderLists(); if(activeList) renderChecklist();
    ctx.summary.push(_plural(d.lists.length,'list'));
  },
});

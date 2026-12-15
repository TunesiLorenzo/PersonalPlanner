// Shared UI: bottom sheet, toast, task row, task editor, quick-add.
import { html, useState, useEffect, useRef } from './vendor/preact-htm.js';
import { get, put, remove } from './store.js';
import {
  addTask, parseQuick, toggleDone, moveTask, today, tomorrow, thisWeekend, nextWeekend, nextMonday,
  categories, catOf, findCat, deadlineState, postpone,
} from './model.js';
import { shortDate, isDate } from './dates.js';
import { burst, haptic } from './fx.js';
import { dayProgress } from './stats.js';
import { dayInfo } from './model.js';

// ---------- feedback after completing something ----------
let lastFull = null;
// el: the element the burst starts from; msg: optional toast; quiet: no particles (e.g. a slip).
export function celebrate(el, msg, quiet = false) {
  haptic();
  const p = dayProgress();
  const key = `${p.done}/${p.total}`;
  if (!quiet && p.total && p.done === p.total && lastFull !== key) {
    lastFull = key;
    burst(null, true);
    showToast('Everything on today\'s list is done. Well played.');
    return;
  }
  if (!quiet) burst(el, Boolean(msg));
  if (msg) showToast(msg);
}

function onCheckTask(e, t) {
  const el = e.currentTarget;
  const wasDone = t.done;
  toggleDone(t);
  if (wasDone) return;
  const info = dayInfo(today());
  const top = info.top3.map((id) => get('tasks', id)).filter(Boolean);
  let msg = null;
  if (top.length === 3 && top.every((x) => x.done)) msg = 'Top 3 done!';
  else if (info.mustDo === t.id) msg = 'Must-do done — today already counts.';
  celebrate(el, msg);
}

// ---------- tiny UI state bus ----------
let sheet = null;
let toast = null;
let toastTimer = null;
const subs = new Set();
const notify = () => subs.forEach((f) => f());
export const uiSubscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export const currentSheet = () => sheet;
export const currentToast = () => toast;
export function showSheet(vnode) { sheet = vnode; notify(); }
export function closeSheet() { sheet = null; notify(); }
export function showToast(text) {
  toast = text; notify();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast = null; notify(); }, 2200);
}

// iOS only opens the keyboard if focus happens inside the tap handler.
// Focus a throwaway input now; the sheet's input takes focus over right after.
export function primeKeyboard() {
  const tmp = document.createElement('input');
  tmp.setAttribute('aria-hidden', 'true');
  tmp.style.cssText = 'position:fixed;top:0;left:0;opacity:0;height:0;font-size:16px;';
  document.body.appendChild(tmp);
  tmp.focus();
  setTimeout(() => tmp.remove(), 1000);
}

export function Sheet({ title, children }) {
  return html`
    <div class="sheet-backdrop" onClick=${(e) => e.target === e.currentTarget && closeSheet()}>
      <div class="sheet" role="dialog" aria-label=${title}>
        <div class="sheet-head">
          <h2>${title}</h2>
          <button class="icon-btn" onClick=${closeSheet} aria-label="Close">✕</button>
        </div>
        ${children}
      </div>
    </div>`;
}

// options: [{ v, label, cls? }]; clicking the selected option again clears it (if clearable).
export function Segmented({ options, value, onChange, clearable = false, small = false }) {
  return html`
    <div class="seg ${small ? 'seg-sm' : ''}" role="group">
      ${options.map((o) => html`
        <button type="button" class="seg-btn ${value === o.v ? 'on ' + (o.cls || '') : ''}"
          aria-pressed=${value === o.v}
          onClick=${(e) => onChange(value === o.v && clearable ? null : o.v, e)}>${o.label}</button>`)}
    </div>`;
}

// A small button that opens the native date picker.
export function DateButton({ label = 'Date…', value, onPick, cls = 'chip-btn' }) {
  return html`
    <label class="${cls} date-btn">
      ${label}
      <input type="date" value=${value || ''}
        onClick=${(e) => { try { e.currentTarget.showPicker?.(); } catch {} }}
        onChange=${(e) => e.currentTarget.value && onPick(e.currentTarget.value)} />
    </label>`;
}

export function whenLabel(when) {
  if (when === 'inbox') return 'Inbox';
  if (when === 'week') return 'This week';
  if (when === today()) return 'Today';
  if (when === tomorrow()) return 'Tomorrow';
  return isDate(when) ? shortDate(when) : when;
}

const DL_TEXT = {
  'hard-over': 'overdue', 'hard-today': 'due today', 'hard-soon': 'due',
  'flex-over': 'slipped', 'flex-today': 'today',
};

export function DeadlineBadge({ t }) {
  if (!t.due) return null;
  const state = deadlineState(t);
  const hard = t.dueKind === 'hard';
  const cls = state === 'hard-over' || state === 'hard-today' ? 'dl-bad' : state === 'flex-over' || state === 'hard-soon' ? 'dl-warn' : '';
  return html`
    <span class="dl ${cls}">
      <span class="dl-kind ${hard ? 'hard' : ''}">${hard ? 'Hard' : 'Flex'}</span>
      ${state && state !== 'hard-soon' ? DL_TEXT[state] + ' · ' : ''}${shortDate(t.due)}
      ${t.postponed > 0 && html`<span class="muted"> · postponed ${t.postponed}×</span>`}
    </span>`;
}

export function CatChip({ t }) {
  const { label, color } = catOf(t);
  if (!label) return null;
  return html`<span class="cat-chip"><span class="dot" style=${{ background: color }}></span>${label}</span>`;
}

export function TaskMeta({ t, showWhen = false }) {
  const hasMeta = showWhen || t.category || t.due;
  return html`
    ${hasMeta && html`<div class="task-meta">
      <${CatChip} t=${t} />
      ${showWhen && html`<span class="meta-when">${whenLabel(t.when)}</span>`}
      <${DeadlineBadge} t=${t} />
    </div>`}
    ${t.firstStep && !t.done && html`<div class="first-step">First step: ${t.firstStep}</div>`}`;
}

export function TaskRow({ t, children, highlight = false, showWhen = false }) {
  const { color } = catOf(t);
  return html`
    <li class="task ${t.done ? 'done' : ''} ${highlight ? 'must' : ''}" style=${{ '--c': color || 'transparent' }}>
      <button class="check" aria-label=${t.done ? 'Mark not done' : 'Mark done'} onClick=${(e) => onCheckTask(e, t)}>
        ${t.done ? '✓' : ''}
      </button>
      <div class="task-main" onClick=${() => showSheet(html`<${TaskEditor} id=${t.id} />`)}>
        <div class="task-title">${t.title}</div>
        <${TaskMeta} t=${t} showWhen=${showWhen} />
      </div>
      ${children && html`<div class="task-side">${children}</div>`}
    </li>`;
}

// Quick "move to" buttons, hiding the one the task is already in.
export function MoveActions({ t }) {
  const go = (when) => { moveTask(t.id, when); showToast(`Moved to ${whenLabel(when)}`); };
  const opts = [['Today', today()], ['Tmrw', tomorrow()], ['Wknd', thisWeekend()], ['Week', 'week'], ['Inbox', 'inbox']]
    .filter(([, w], i, arr) => w !== t.when && arr.findIndex(([, x]) => x === w) === i);
  return html`
    <div class="row-actions">
      ${opts.map(([label, w]) => html`<button class="chip-btn" onClick=${() => go(w)}>${label}</button>`)}
      <${DateButton} label="Day…" value=${isDate(t.when) ? t.when : ''} onPick=${go} />
    </div>`;
}

// For flexible deadlines that slipped: one tap to push them back.
export function PostponeActions({ t }) {
  const go = (to) => { postpone(t, to); showToast(`Postponed to ${shortDate(to)}`); };
  return html`
    <div class="row-actions">
      <span class="muted small">Postpone:</span>
      <button class="chip-btn" onClick=${() => go(tomorrow())}>Tmrw</button>
      <button class="chip-btn" onClick=${() => go(nextWeekend())}>Weekend</button>
      <button class="chip-btn" onClick=${() => go(nextMonday())}>Next week</button>
      <${DateButton} label="Day…" value=${t.due} onPick=${go} />
    </div>`;
}

// Actions suited to a task: postpone if a flexible deadline slipped, otherwise move.
export const SmartActions = ({ t }) =>
  deadlineState(t) === 'flex-over' ? html`<${PostponeActions} t=${t} />` : html`<${MoveActions} t=${t} />`;

// Two rows of chips: category, then its subcategories.
export function CategoryPicker({ category, sub, onChange }) {
  const cats = categories();
  const cat = findCat(category);
  if (!cats.length) return html`<p class="muted small">No categories yet. Add some in More → Categories.</p>`;
  return html`
    <div class="cat-picker">
      <div class="chips">
        ${cats.map((c) => html`
          <button type="button" class="chip-btn cat ${c.id === category ? 'on' : ''}" style=${{ '--c': c.color }}
            onClick=${() => onChange(c.id === category ? { category: null, sub: null } : { category: c.id, sub: null })}>
            <span class="dot"></span>${c.name}
          </button>`)}
      </div>
      ${cat && cat.subs.length > 0 && html`
        <div class="chips">
          ${cat.subs.map((s) => html`
            <button type="button" class="chip-btn sub ${s.id === sub ? 'on' : ''}" style=${{ '--c': cat.color }}
              onClick=${() => onChange({ category: cat.id, sub: s.id === sub ? null : s.id })}>${s.name}</button>`)}
        </div>`}
    </div>`;
}

// Due date + hard/flexible toggle.
export function DueField({ due, dueKind, onChange }) {
  return html`
    <div class="due-field">
      <label>Deadline<input type="date" value=${due || ''} onInput=${(e) => onChange({ due: e.currentTarget.value || null, dueKind })} /></label>
      ${due && html`
        <${Segmented} small value=${dueKind || 'flex'} onChange=${(v) => onChange({ due, dueKind: v })}
          options=${[{ v: 'flex', label: 'Flexible — can slide' }, { v: 'hard', label: 'Hard — must hit', cls: 'bad' }]} />`}
    </div>`;
}

export function TaskEditor({ id }) {
  const t = get('tasks', id);
  const [f, setF] = useState(t ? { ...t } : null);
  if (!t || !f) return html`<${Sheet} title="Task"><p class="muted">This task no longer exists.</p><//>`;
  const set = (k) => (e) => setF({ ...f, [k]: e.currentTarget.value });
  const whenMode = isDate(f.when) ? 'date' : f.when;
  const save = (e) => {
    e?.preventDefault();
    if (!f.title.trim()) return;
    put('tasks', id, {
      title: f.title.trim(), firstStep: (f.firstStep || '').trim(),
      category: f.category || null, sub: f.sub || null,
      due: f.due || null, dueKind: f.dueKind || 'flex', when: f.when,
    });
    closeSheet();
  };
  return html`
    <${Sheet} title="Edit task">
      <form class="form" onSubmit=${save}>
        <label>Title<input value=${f.title} onInput=${set('title')} /></label>
        <label>First physical step
          <input value=${f.firstStep || ''} onInput=${set('firstStep')} placeholder="e.g. open the draft and read the last paragraph" />
        </label>
        <label>Category</label>
        <${CategoryPicker} category=${f.category} sub=${f.sub} onChange=${(c) => setF({ ...f, ...c })} />
        <${DueField} due=${f.due} dueKind=${f.dueKind} onChange=${(d) => setF({ ...f, ...d })} />
        <label>When will you do it?</label>
        <${Segmented} small value=${whenMode} onChange=${(v) => setF({ ...f, when: v === 'date' ? (isDate(f.when) ? f.when : today()) : v })}
          options=${[{ v: 'inbox', label: 'Inbox' }, { v: 'week', label: 'This week' }, { v: 'date', label: 'A day' }]} />
        ${whenMode === 'date' && html`<input type="date" value=${f.when} onInput=${(e) => e.currentTarget.value && setF({ ...f, when: e.currentTarget.value })} />`}
        ${t.postponed > 0 && html`<p class="muted small">Postponed ${t.postponed} time${t.postponed > 1 ? 's' : ''}.</p>`}
        <div class="form-actions">
          <button type="button" class="btn danger-text" onClick=${() => { remove('tasks', id); closeSheet(); showToast('Task deleted'); }}>Delete</button>
          <button type="button" class="btn" onClick=${() => { toggleDone(t); closeSheet(); }}>${t.done ? 'Not done' : 'Done'}</button>
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    <//>`;
}

// Quick-add: type, Enter. "#writing" or "#work/writing" anywhere in the text sets the category.
export function QuickAdd({ defaultWhen = 'inbox', onAdded }) {
  const [text, setText] = useState('');
  const [when, setWhen] = useState(defaultWhen);
  const [cat, setCat] = useState({ category: null, sub: null });
  const [more, setMore] = useState(false);
  const [dl, setDl] = useState({ due: null, dueKind: 'flex' });
  const [firstStep, setFirstStep] = useState('');
  const ref = useRef();
  useEffect(() => { ref.current?.focus(); }, []);

  const submit = (e) => {
    e.preventDefault();
    const parsed = parseQuick(ref.current?.value ?? text);
    if (!parsed.title) return;
    const target = when === 'today' ? today() : when === 'wknd' ? thisWeekend() : when;
    const category = parsed.category || cat.category;
    const sub = parsed.category ? parsed.sub : cat.sub;
    const id = addTask({ title: parsed.title, category, sub, when: target, ...dl, firstStep: firstStep.trim() });
    closeSheet();
    showToast(`Added to ${whenLabel(target)}`);
    onAdded?.(id);
  };
  return html`
    <${Sheet} title="Add task">
      <form class="form" onSubmit=${submit}>
        <input ref=${ref} class="big-input" value=${text} onInput=${(e) => setText(e.currentTarget.value)}
          placeholder="What needs doing?" enterkeyhint="done" autocomplete="off" />
        <${CategoryPicker} category=${cat.category} sub=${cat.sub} onChange=${setCat} />
        <${Segmented} small value=${when} onChange=${setWhen}
          options=${[{ v: 'inbox', label: 'Inbox' }, { v: 'today', label: 'Today' }, { v: 'wknd', label: 'Weekend' }, { v: 'week', label: 'This week' }]} />
        ${more ? html`
          <label>First physical step<input value=${firstStep} onInput=${(e) => setFirstStep(e.currentTarget.value)} placeholder="The very first thing you'd physically do" /></label>
          <${DueField} due=${dl.due} dueKind=${dl.dueKind} onChange=${setDl} />`
        : html`<button type="button" class="link-btn" onClick=${() => setMore(true)}>+ deadline, first step</button>`}
        <div class="form-actions">
          <button type="submit" class="btn primary wide">Add</button>
        </div>
      </form>
    <//>`;
}

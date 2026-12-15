// Shared UI: bottom sheet, toast, task row, task editor, quick-add.
import { html, useState, useEffect, useRef } from './vendor/preact-htm.js';
import { get, getDoc, put, remove } from './store.js';
import { addTask, parseQuick, toggleDone, moveTask, today, tomorrow } from './model.js';
import { shortDate, isDate } from './dates.js';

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

// options: [{ v, label }]; clicking the selected option again clears it (if clearable).
export function Segmented({ options, value, onChange, clearable = false, small = false }) {
  return html`
    <div class="seg ${small ? 'seg-sm' : ''}" role="group">
      ${options.map((o) => html`
        <button type="button" class="seg-btn ${value === o.v ? 'on ' + (o.cls || '') : ''}"
          aria-pressed=${value === o.v}
          onClick=${() => onChange(value === o.v && clearable ? null : o.v)}>${o.label}</button>`)}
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

export function TaskMeta({ t, showWhen = false }) {
  const overdue = t.due && t.due < today() && !t.done;
  const parts = [
    showWhen && html`<span class="meta-when">${whenLabel(t.when)}</span>`,
    t.tag && html`<span class="tag">#${t.tag}</span>`,
    t.due && html`<span class="due ${overdue ? 'over' : ''}">due ${shortDate(t.due)}</span>`,
  ].filter(Boolean);
  return html`
    ${parts.length > 0 && html`<div class="task-meta">${parts}</div>`}
    ${t.firstStep && !t.done && html`<div class="first-step">First step: ${t.firstStep}</div>`}`;
}

export function TaskRow({ t, children, highlight = false, showWhen = false }) {
  return html`
    <li class="task ${t.done ? 'done' : ''} ${highlight ? 'must' : ''}">
      <button class="check" aria-label=${t.done ? 'Mark not done' : 'Mark done'} onClick=${() => toggleDone(t)}>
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
  const opts = [['Today', today()], ['Tmrw', tomorrow()], ['Week', 'week'], ['Inbox', 'inbox']]
    .filter(([, w]) => w !== t.when);
  return html`
    <div class="move-actions">
      ${opts.map(([label, w]) => html`<button class="chip-btn" onClick=${() => go(w)}>${label}</button>`)}
      <${DateButton} label="Day…" value=${isDate(t.when) ? t.when : ''} onPick=${go} />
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
      tag: (f.tag || '').trim().replace(/^#/, '').toLowerCase() || null,
      due: f.due || null, when: f.when,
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
        <div class="row2">
          <label>Tag<${TagInput} value=${f.tag || ''} onInput=${set('tag')} /></label>
          <label>Due<input type="date" value=${f.due || ''} onInput=${set('due')} /></label>
        </div>
        <label>When</label>
        <${Segmented} small value=${whenMode} onChange=${(v) => setF({ ...f, when: v === 'date' ? (isDate(f.when) ? f.when : today()) : v })}
          options=${[{ v: 'inbox', label: 'Inbox' }, { v: 'week', label: 'This week' }, { v: 'date', label: 'A day' }]} />
        ${whenMode === 'date' && html`<input type="date" value=${f.when} onInput=${(e) => e.currentTarget.value && setF({ ...f, when: e.currentTarget.value })} />`}
        <div class="form-actions">
          <button type="button" class="btn danger-text" onClick=${() => { remove('tasks', id); closeSheet(); showToast('Task deleted'); }}>Delete</button>
          <button type="button" class="btn" onClick=${() => { toggleDone(t); closeSheet(); }}>${t.done ? 'Not done' : 'Done'}</button>
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    <//>`;
}

export function TagInput({ value, onInput }) {
  const tags = getDoc().settings.tags || [];
  return html`
    <input list="tag-list" value=${value} onInput=${onInput} placeholder="paper, admin…" />
    <datalist id="tag-list">${tags.map((t) => html`<option value=${t} />`)}</datalist>`;
}

// Quick-add: type, Enter. "#tag" anywhere in the text sets the tag.
export function QuickAdd({ defaultWhen = 'inbox', onAdded }) {
  const [text, setText] = useState('');
  const [when, setWhen] = useState(defaultWhen);
  const [more, setMore] = useState(false);
  const [due, setDue] = useState('');
  const [firstStep, setFirstStep] = useState('');
  const ref = useRef();
  useEffect(() => { ref.current?.focus(); }, []);
  const tags = getDoc().settings.tags || [];

  const submit = (e) => {
    e.preventDefault();
    const { title, tag } = parseQuick(ref.current?.value ?? text);
    if (!title) return;
    const target = when === 'today' ? today() : when;
    const id = addTask({ title, tag, when: target, due: due || null, firstStep: firstStep.trim() });
    closeSheet();
    showToast(`Added to ${whenLabel(target)}`);
    onAdded?.(id);
  };
  return html`
    <${Sheet} title="Add task">
      <form class="form" onSubmit=${submit}>
        <input ref=${ref} class="big-input" value=${text} onInput=${(e) => setText(e.currentTarget.value)}
          placeholder="What needs doing?" enterkeyhint="done" autocomplete="off" />
        <div class="tag-hints">
          ${tags.map((t) => html`<button type="button" class="chip-btn" onClick=${() => { setText((x) => (x.trim() + ' #' + t).trim() + ' '); ref.current?.focus(); }}>#${t}</button>`)}
        </div>
        <${Segmented} small value=${when} onChange=${setWhen}
          options=${[{ v: 'inbox', label: 'Inbox' }, { v: 'today', label: 'Today' }, { v: 'week', label: 'This week' }]} />
        ${more ? html`
          <label>First physical step<input value=${firstStep} onInput=${(e) => setFirstStep(e.currentTarget.value)} placeholder="The very first thing you'd physically do" /></label>
          <label>Due<input type="date" value=${due} onInput=${(e) => setDue(e.currentTarget.value)} /></label>`
        : html`<button type="button" class="link-btn" onClick=${() => setMore(true)}>+ first step, due date</button>`}
        <div class="form-actions">
          <button type="submit" class="btn primary wide">Add</button>
        </div>
      </form>
    <//>`;
}

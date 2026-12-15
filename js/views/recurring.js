// Chores & bills: the management page, the editor and the row used on Today and Week.
import { html, useState, useRef, useEffect } from '../vendor/preact-htm.js';
import { put, remove } from '../store.js';
import { today, tomorrow, catOf } from '../model.js';
import { shortDate } from '../dates.js';
import {
  recurringItems, dueInfo, doneOn, completeRecurring, undoRecurring, snoozeRecurring, addRecurring, ruleText, getRecurring,
} from '../recurring.js';
import { Sheet, Segmented, showSheet, closeSheet, showToast, CategoryPicker, CatChip, celebrate, primeKeyboard } from '../ui.js';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const editRecurring = (id) => { if (!id) primeKeyboard(); showSheet(html`<${RecurringEditor} id=${id} />`); };

// One chore/bill. `date` = the day it is being ticked for (today, or a day in Week).
export function RecurringRow({ r, date = today(), snooze = true }) {
  const t = today();
  const done = doneOn(r, date);
  const info = dueInfo(r, t);
  const toggle = (e) => {
    if (done) { undoRecurring(r, date); return; }
    const el = e.currentTarget;
    completeRecurring(r, date);
    const next = dueInfo(getRecurring(r.id), t);
    celebrate(el, `${r.title} done. Next: ${next.days === 0 ? 'today' : shortDate(next.due)}.`);
  };
  return html`
    <li class="task rec ${done ? 'done' : ''}" style=${{ '--c': catOf(r).color || 'transparent' }}>
      <button class="check" aria-label=${done ? 'Mark not done' : 'Mark done'} onClick=${toggle}>${done ? '✓' : ''}</button>
      <div class="task-main" onClick=${() => editRecurring(r.id)}>
        <div class="task-title">${r.title}</div>
        <div class="task-meta">
          ${!done && html`<span class="dl ${info.state === 'overdue' ? 'dl-bad' : info.state === 'today' ? 'dl-warn' : ''}">${info.label}</span>`}
          <span class="muted small">↻ ${ruleText(r.rule)}</span>
          <${CatChip} t=${r} />
        </div>
      </div>
      ${snooze && !done && info.days <= 0 && html`
        <div class="task-side"><button class="chip-btn" title="Not today: move it to tomorrow"
          onClick=${() => { snoozeRecurring(r, tomorrow()); showToast(`${r.title}: tomorrow`); }}>Tmrw</button></div>`}
    </li>`;
}

export function RecurringView() {
  const t = today();
  const items = recurringItems().map((r) => ({ r, i: dueInfo(r, t) })).sort((a, b) => a.i.days - b.i.days);
  const groups = [
    ['Due now', items.filter((x) => x.i.days <= 0)],
    ['This week', items.filter((x) => x.i.days > 0 && x.i.days <= 6)],
    ['Later', items.filter((x) => x.i.days > 6)],
  ].filter(([, xs]) => xs.length);
  return html`
    <header class="page-head"><div><div class="eyebrow">Recurring</div><h1>Chores & bills</h1></div></header>
    <p class="muted small">Things that come back: chores, errands, bills. Tick them when done and the next date is worked out for you.
      Due ones show on Today.</p>
    ${groups.map(([label, xs]) => html`
      <section class="card">
        <div class="card-head"><h2>${label}</h2></div>
        <ul class="tasks">${xs.map(({ r }) => html`<${RecurringRow} key=${r.id} r=${r} />`)}</ul>
      </section>`)}
    ${items.length === 0 && html`<p class="empty">Nothing recurring yet.</p>`}
    <button class="slot-btn" onClick=${() => editRecurring(null)}>+ Add a chore or bill</button>`;
}

function RecurringEditor({ id }) {
  const existing = id ? getRecurring(id) : null;
  const [f, setF] = useState(() => existing
    ? { ...existing, rule: { every: 'days', n: 7, weekdays: [], monthDay: 1, ...existing.rule } }
    : { title: '', category: 'chore', sub: null, note: '', rule: { every: 'week', n: 7, weekdays: ['Sat'], monthDay: 1 }, lastDone: null });
  const ref = useRef();
  useEffect(() => { if (!id) ref.current?.focus(); }, []);
  if (id && !existing) return html`<${Sheet} title="Chore"><p class="muted">This item no longer exists.</p><//>`;
  const rule = f.rule;
  const setRule = (p) => setF((x) => ({ ...x, rule: { ...x.rule, ...p } }));

  const save = (e) => {
    e?.preventDefault();
    const title = (ref.current?.value ?? f.title).trim();
    if (!title) return;
    const clean = rule.every === 'days' ? { every: 'days', n: Math.max(1, Math.min(365, Number(rule.n) || 1)) }
      : rule.every === 'week' ? { every: 'week', weekdays: rule.weekdays.length ? rule.weekdays : ['Sat'] }
      : { every: 'month', monthDay: Math.max(1, Math.min(31, Number(rule.monthDay) || 1)) };
    const fields = { title, category: f.category || null, sub: f.sub || null, note: (f.note || '').trim(), rule: clean };
    if (id) {
      const lastChanged = (f.lastDone || null) !== (existing.lastDone || null);
      const history = lastChanged && f.lastDone ? [...(existing.history || []), f.lastDone].sort() : existing.history;
      put('recurring', id, { ...fields, ...(lastChanged ? { lastDone: f.lastDone || null, history, snoozeUntil: null } : {}) });
    } else {
      addRecurring({ ...fields, lastDone: f.lastDone || null, history: f.lastDone ? [f.lastDone] : [] });
      showToast(`Added: ${title}`);
    }
    closeSheet();
  };
  const del = () => {
    if (!confirm(`Delete "${f.title}"?`)) return;
    remove('recurring', id); closeSheet(); showToast('Deleted');
  };
  const t = today();
  const preview = dueInfo({ ...f, rule, start: existing?.start ?? t, snoozeUntil: null }, t);

  return html`
    <${Sheet} title=${id ? 'Edit chore or bill' : 'New chore or bill'}>
      <form class="form" onSubmit=${save}>
        <label>What<input ref=${ref} name="title" value=${f.title} onInput=${(e) => { const v = e.currentTarget.value; setF((x) => ({ ...x, title: v })); }}
          placeholder="e.g. Water the plants" autocomplete="off" /></label>
        <label>Repeats</label>
        <${Segmented} small value=${rule.every} onChange=${(v) => v && setRule({ every: v })}
          options=${[{ v: 'days', label: 'Every N days' }, { v: 'week', label: 'Weekdays' }, { v: 'month', label: 'Monthly' }]} />
        ${rule.every === 'days' && html`
          <label>Every how many days, counted from when you last did it
            <input type="number" name="n" min="1" max="365" value=${rule.n} onInput=${(e) => setRule({ n: e.currentTarget.value })} /></label>`}
        ${rule.every === 'week' && html`
          <div class="chips">
            ${WEEK.map((d) => html`<button type="button" class="chip-btn ${rule.weekdays.includes(d) ? 'on' : ''}"
              onClick=${() => setF((x) => ({ ...x, rule: { ...x.rule, weekdays: x.rule.weekdays.includes(d) ? x.rule.weekdays.filter((y) => y !== d) : [...x.rule.weekdays, d] } }))}>${d}</button>`)}
          </div>`}
        ${rule.every === 'month' && html`
          <label>Day of the month <span class="muted">(31 = last day)</span>
            <input type="number" name="monthDay" min="1" max="31" value=${rule.monthDay} onInput=${(e) => setRule({ monthDay: e.currentTarget.value })} /></label>`}
        <label>Last done <span class="muted">(optional, sets the next date)</span>
          <input type="date" name="lastDone" max=${t} value=${f.lastDone || ''} onInput=${(e) => { const v = e.currentTarget.value || null; setF((x) => ({ ...x, lastDone: v })); }} /></label>
        <p class="muted small" data-test="preview">${ruleText(rule)} · next ${preview.label.replace('due ', '')}</p>
        <label>Category</label>
        <${CategoryPicker} category=${f.category} sub=${f.sub} onChange=${(c) => setF((x) => ({ ...x, ...c }))} />
        <label>Note (optional)<input value=${f.note || ''} onInput=${(e) => { const v = e.currentTarget.value; setF((x) => ({ ...x, note: v })); }} placeholder="e.g. bank transfer, reference 123" /></label>
        ${existing?.history?.length > 0 && html`<p class="muted small">Done ${existing.history.length} time${existing.history.length === 1 ? '' : 's'} · last ${shortDate(existing.history[existing.history.length - 1])}</p>`}
        <div class="form-actions">
          ${id && html`<button type="button" class="btn danger-text" onClick=${del}>Delete</button>`}
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    <//>`;
}

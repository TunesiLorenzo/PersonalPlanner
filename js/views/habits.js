import { html, useState } from '../vendor/preact-htm.js';
import { get, put, remove, list } from '../store.js';
import { allHabits, addHabit, moveHabit, today, SLOTS, dayInfo, scheduledOn, templates, targetOf, minCountOf } from '../model.js';
import { daysBetween, addDays } from '../dates.js';
import { Sheet, Segmented, showSheet, closeSheet, showToast } from '../ui.js';
import { HabitCheck, AvoidCheck } from './today.js';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const slotName = (s) => (SLOTS.find(([k]) => k === s) || [, 'Anytime'])[1];

function summary(h) {
  if (h.builtin === 'top3') return h.noMin ? 'Automatic: all top-3 done = done, must-do only = partly'
    : 'Automatic: all top-3 done = done, must-do done = bad-day minimum';
  const parts = [slotName(h.slot)];
  if (h.time && h.builtin !== 'wake') parts.push(h.time);
  if (targetOf(h) > 1) parts.push(`${targetOf(h)}× a day`);
  if (h.days?.length) parts.push(WEEK.filter((d) => h.days.includes(d)).join(' '));
  if (h.dayTypes?.length) parts.push(templates().filter((t) => h.dayTypes.includes(t.id)).map((t) => t.short || t.name).join(' + ') + ' days');
  if (h.showOnToday === false) parts.push('not on Today');
  return parts.join(' · ');
}

function minLine(h) {
  if (h.noMin) return 'No bad-day minimum' + (h.partial && targetOf(h) <= 1 ? ' · can be partly done' : '');
  if (targetOf(h) > 1) return `Bad-day minimum: ${minCountOf(h)} of ${targetOf(h)}${h.minimum ? ' · ' + h.minimum : ''}`;
  return (h.minimum ? `Bad-day minimum: ${h.minimum}` : '') + (h.partial ? `${h.minimum ? ' · ' : ''}can be partly done` : '');
}

// Stats for a cut-back habit, from its log.
function avoidStats(id) {
  const t = today();
  const entries = list('habitLog').filter((e) => e.habit === id);
  const slips = entries.filter((e) => e.status === 'slip').map((e) => e.date).sort();
  const last = slips[slips.length - 1];
  const since = addDays(t, -29);
  const clean30 = entries.filter((e) => e.status === 'clean' && e.date >= since && e.date <= t).length;
  return {
    sinceSlip: last ? (last === t ? 'slipped today' : `${daysBetween(last, t)} days since last slip`) : 'no slips logged',
    clean30,
  };
}

export function HabitsView({ embedded = false }) {
  const all = allHabits();
  const build = all.filter((h) => h.kind !== 'avoid' && !h.archived);
  const avoid = all.filter((h) => h.kind === 'avoid' && !h.archived);
  const off = all.filter((h) => h.archived);
  const date = today();
  const type = dayInfo(date).type;
  const edit = (id, kind) => showSheet(html`<${HabitEditor} id=${id} kind=${kind} />`);

  return html`
    ${!embedded && html`<header class="page-head"><div><div class="eyebrow">Habits</div><h1>Routine & habits</h1></div></header>`}

    <section class="card">
      <div class="card-head"><h2>Routine</h2><span class="muted small">things to do</span></div>
      <ul class="habit-list">
        ${build.map((h, i) => html`
          <li class="habit-row">
            <div class="habit-main" onClick=${() => edit(h.id)}>
              <div class="check-title">${h.name || '(unnamed)'}</div>
              <div class="muted small">${summary(h)}</div>
              ${h.builtin !== 'top3' && html`<div class="muted small">${minLine(h)}</div>`}
            </div>
            <${Reorder} id=${h.id} first=${i === 0} last=${i === build.length - 1} />
            ${h.showOnToday === false && h.builtin !== 'top3' && scheduledOn(h, date, type) && html`
              <div class="habit-today"><${HabitCheck} habit=${h} date=${date} /></div>`}
          </li>`)}
      </ul>
      <button class="slot-btn" onClick=${() => edit(null, 'build')}>+ Add routine item</button>
    </section>

    <section class="card">
      <div class="card-head"><h2>Cutting back</h2><span class="muted small">log today here or on Today</span></div>
      <ul class="habit-list">
        ${avoid.map((h, i) => {
          const s = avoidStats(h.id);
          return html`
            <li class="habit-row">
              <div class="habit-main" onClick=${() => edit(h.id)}>
                <div class="check-title">${h.name}</div>
                <div class="muted small">${s.sinceSlip} · ${s.clean30} clean days in the last 30${h.showOnToday === false ? ' · private (not on Today)' : ''}</div>
              </div>
              <${Reorder} id=${h.id} first=${i === 0} last=${i === avoid.length - 1} />
              <div class="habit-today"><${AvoidCheck} habit=${h} date=${date} noTitle /></div>
            </li>`;
        })}
      </ul>
      <button class="slot-btn" onClick=${() => edit(null, 'avoid')}>+ Add habit to cut back on</button>
    </section>

    ${off.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Turned off</h2></div>
        <ul class="habit-list">
          ${off.map((h) => html`<li class="habit-row"><div class="habit-main" onClick=${() => edit(h.id)}>
            <div class="check-title muted">${h.name}</div></div>
            <button class="chip-btn" onClick=${() => put('habits', h.id, { archived: false })}>Turn on</button></li>`)}
        </ul>
      </section>`}
  `;
}

function Reorder({ id, first, last }) {
  return html`
    <div class="reorder">
      <button class="icon-btn" aria-label="Move up" disabled=${first} onClick=${() => moveHabit(id, -1)}>↑</button>
      <button class="icon-btn" aria-label="Move down" disabled=${last} onClick=${() => moveHabit(id, 1)}>↓</button>
    </div>`;
}

const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

function HabitEditor({ id, kind }) {
  const existing = id ? get('habits', id) : null;
  const [f, setF] = useState(existing ? { days: [], dayTypes: [], ...existing }
    : kind === 'avoid' ? { kind, name: '', countable: false, unit: '', showOnToday: true }
    : { kind, name: '', slot: 'evening', time: '', minimum: '', days: [], dayTypes: [], showOnToday: true });
  const avoid = f.kind === 'avoid';
  const builtin = f.builtin;
  const target = targetOf(f);
  const set = (k) => (e) => { const el = e.currentTarget; const v = el.type === 'checkbox' ? el.checked : el.value; setF((p) => ({ ...p, [k]: v })); };

  const save = (e) => {
    e?.preventDefault();
    if (!f.name.trim()) return;
    const hid = id || addHabit(f.kind);
    const { id: _i, updatedAt: _u, ...rest } = f;
    put('habits', hid, { ...rest, name: f.name.trim() });
    closeSheet();
  };
  const del = () => {
    if (!confirm(`Delete "${f.name}"? Its history stays in your data but won't be shown.`)) return;
    remove('habits', id); closeSheet(); showToast('Deleted');
  };
  const toggleOff = () => { put('habits', id, { archived: !existing.archived }); closeSheet(); };

  return html`
    <${Sheet} title=${id ? 'Edit' : avoid ? 'New habit to cut back on' : 'New routine item'}>
      <form class="form" onSubmit=${save}>
        <label>Name<input value=${f.name} onInput=${set('name')}
          placeholder=${avoid ? 'e.g. Oversnacking' : 'e.g. Exercise + stretch'} /></label>

        ${!avoid && builtin !== 'top3' && html`
          <label>Time of day</label>
          <${Segmented} small value=${f.slot || 'morning'} onChange=${(v) => v && setF((p) => ({ ...p, slot: v }))}
            options=${SLOTS.map(([v, label]) => ({ v, label }))} />
          ${builtin === 'wake'
            ? html`<p class="muted small">The wake-up target time is set in More → Settings.</p>`
            : html`<label>Time (optional)<input type="time" value=${f.time || ''} onInput=${set('time')} /></label>`}
          <label>Which days <span class="muted">(none selected = every day)</span></label>
          <div class="chips">
            ${WEEK.map((d) => html`<button type="button" class="chip-btn ${f.days.includes(d) ? 'on' : ''}"
              onClick=${() => setF((p) => ({ ...p, days: toggleIn(p.days, d) }))}>${d}</button>`)}
          </div>
          <label>Day type <span class="muted">(none selected = both)</span></label>
          <div class="chips">
            ${templates().map((t) => [t.id, t.name]).map(([v, label]) => html`
              <button type="button" class="chip-btn ${f.dayTypes.includes(v) ? 'on' : ''}"
                onClick=${() => setF((p) => ({ ...p, dayTypes: toggleIn(p.dayTypes, v) }))}>${label}</button>`)}
          </div>
          ${builtin !== 'wake' && html`
            <label>Times per day <span class="muted">(more than 1 gives you a tap counter)</span></label>
            <div class="stepper">
              <button type="button" class="icon-btn" aria-label="Fewer times" disabled=${target <= 1}
                onClick=${() => setF((p) => ({ ...p, target: Math.max(1, targetOf(p) - 1) }))}>−</button>
              <span class="count-num" data-test="target">${target}×</span>
              <button type="button" class="icon-btn" aria-label="More times" disabled=${target >= 20}
                onClick=${() => setF((p) => ({ ...p, target: Math.min(20, targetOf(p) + 1) }))}>+</button>
            </div>`}
          <label class="check-label"><input type="checkbox" name="hasMin" checked=${!f.noMin}
            onChange=${(e) => { const on = e.currentTarget.checked; setF((p) => ({ ...p, noMin: !on })); }} />
            Has a bad-day minimum (a smaller version that still counts)</label>
          ${!f.noMin && target > 1 && html`
            <label>Bad-day minimum: how many times
              <input type="number" name="minCount" min="1" max=${target} value=${minCountOf({ ...f, target })}
                onInput=${(e) => { const v = Number(e.currentTarget.value); setF((p) => ({ ...p, minCount: v || '' })); }} /></label>`}
          ${!f.noMin && html`
            <label>${target > 1 ? 'Note (optional)' : 'Bad-day minimum (still counts)'}
              <input value=${f.minimum || ''} onInput=${set('minimum')} placeholder=${target > 1 ? 'e.g. small glasses are fine' : 'e.g. 5 minutes of stretching'} /></label>`}
          ${target <= 1 && builtin !== 'wake' && html`
            <label class="check-label"><input type="checkbox" name="partial" checked=${!!f.partial} onChange=${set('partial')} />
              Allow "Partly" (keeps the streak alive, counts half)</label>`}
          ${target > 1 && html`<p class="muted small">Fewer than ${f.noMin ? target : minCountOf({ ...f, target })} counts as partly done: it keeps the streak alive and counts half.</p>`}`}

        ${builtin === 'top3' && html`
          <label class="check-label"><input type="checkbox" name="hasMin" checked=${!f.noMin}
            onChange=${(e) => { const on = e.currentTarget.checked; setF((p) => ({ ...p, noMin: !on })); }} />
            Must-do alone counts as the bad-day minimum (untick: it counts as partly done)</label>`}

        ${avoid && html`
          <label class="check-label"><input type="checkbox" checked=${!!f.countable} onChange=${set('countable')} />
            Also track an amount when I slip</label>
          ${f.countable && html`<label>Unit<input value=${f.unit || ''} onInput=${set('unit')} placeholder="e.g. drinks" /></label>`}`}

        ${builtin !== 'top3' && html`
          <label class="check-label"><input type="checkbox" checked=${f.showOnToday !== false} onChange=${set('showOnToday')} />
            Show on the Today screen${avoid ? ' (untick to keep it private to this tab)' : ''}</label>`}

        <div class="form-actions">
          ${id && !builtin && html`<button type="button" class="btn danger-text" onClick=${del}>Delete</button>`}
          ${id && html`<button type="button" class="btn" onClick=${toggleOff}>${existing.archived ? 'Turn on' : 'Turn off'}</button>`}
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    <//>`;
}

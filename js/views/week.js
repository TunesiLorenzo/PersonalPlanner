import { html } from '../vendor/preact-htm.js';
import { list } from '../store.js';
import { tasksWhen, sortTasks, dayInfo, today, setDay, typeOptions } from '../model.js';
import { weekDates, shortDate, isDate, isoWeekId, daysBetween } from '../dates.js';
import { TaskRow, SmartActions, Segmented } from '../ui.js';
import { dueNow, dueWithin } from '../recurring.js';
import { RecurringRow, editRecurring } from './recurring.js';

export function WeekView() {
  const t0 = today();
  const dates = weekDates(t0);
  const lastDay = dates[6];
  const bucket = sortTasks(tasksWhen('week'));
  const all = list('tasks');
  const later = sortTasks(all.filter((t) => !t.done && isDate(t.when) && t.when > lastDay));
  const chores = [...dueNow(t0), ...dueWithin(daysBetween(t0, lastDay), t0)];

  return html`
    <header class="page-head">
      <div><div class="eyebrow">This week · ${isoWeekId(t0).split('-')[1]}</div>
      <h1>${shortDate(dates[0])} – ${shortDate(lastDay)}</h1></div>
    </header>

    <section class="card">
      <div class="card-head"><h2>This week</h2><span class="muted small">no day yet</span></div>
      ${bucket.length === 0 ? html`<p class="muted small">Nothing unscheduled for this week.</p>` : html`
        <ul class="tasks">${bucket.map((t) => html`<${TaskRow} t=${t}><${SmartActions} t=${t} /><//>`)}</ul>`}
    </section>

    <section class="card">
      <div class="card-head"><h2>Chores & bills</h2><a class="link-btn small" href="#/recurring">Manage</a></div>
      ${chores.length === 0 ? html`<p class="muted small">Nothing recurring due this week.</p>` : html`
        <ul class="tasks">${chores.map((r) => html`<${RecurringRow} key=${r.id} r=${r} />`)}</ul>`}
      <button class="slot-btn" onClick=${() => editRecurring(null)}>+ Add a chore or bill</button>
    </section>

    ${dates.filter((d) => d >= t0).map((d) => {
      const info = dayInfo(d);
      const ts = sortTasks(all.filter((t) => t.when === d && (!t.done || d === t0)));
      return html`
        <section class="card ${d === t0 ? 'is-today' : ''}">
          <div class="card-head">
            <h2>${d === t0 ? 'Today' : shortDate(d)}</h2>
            <${Segmented} small value=${info.type} onChange=${(v) => setDay(d, { type: v })}
              options=${typeOptions(true)} />
          </div>
          ${ts.length === 0 ? html`<p class="muted small">No tasks.</p>` : html`
            <ul class="tasks">${ts.map((t) => html`<${TaskRow} t=${t} highlight=${info.mustDo === t.id}><${SmartActions} t=${t} /><//>`)}</ul>`}
        </section>`;
    })}

    ${later.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Later</h2></div>
        <ul class="tasks">${later.map((t) => html`<${TaskRow} t=${t} showWhen><${SmartActions} t=${t} /><//>`)}</ul>
      </section>`}
  `;
}

// Weekly review: a five-step walk-through. About ten minutes, once a week.
import { html, useState, useRef } from '../vendor/preact-htm.js';
import { get, remove } from '../store.js';
import {
  today, tasksWhen, carriedOver, sortTasks, moveTask, dayInfo, dayType, setDay, typeOptions, openTasks, catOf, toggleDone,
} from '../model.js';
import { addDays, shortDate, isDate, dayAbbr } from '../dates.js';
import {
  reviewTarget, weekRec, putWeek, lookbackDates, weekSummary, priorities, priorityDone, addPriority, removePriority,
  togglePriority, finishReview,
} from '../review.js';
import { recurringItems, dueDate } from '../recurring.js';
import { TaskRow, DateButton, Segmented, showToast, CatChip, whenLabel, celebrate } from '../ui.js';
import { StatTile, HBars } from '../charts.js';
import { burst } from '../fx.js';

const STEPS = ['Look back', 'Inbox', 'Days', 'Priorities', 'Done'];
let stepMemo = { mon: null, step: 0 }; // survives re-renders and tab switches within a session

export function ReviewView() {
  const mon = reviewTarget(today());
  const [step, setStepState] = useState(stepMemo.mon === mon ? stepMemo.step : 0);
  const setStep = (s) => { stepMemo = { mon, step: s }; setStepState(s); window.scrollTo(0, 0); };
  const rec = weekRec(mon);
  const Body = [LookBack, ClearInbox, PlanDays, SetPriorities, Finish][step];
  return html`
    <header class="page-head">
      <div><div class="eyebrow">Weekly review${rec.reviewedAt ? ' · done ✓' : ''}</div>
        <h1>Week of ${shortDate(mon)}</h1></div>
    </header>
    <ol class="steps" aria-label="Review steps">
      ${STEPS.map((label, i) => html`
        <li><button class="step ${i === step ? 'on' : ''} ${i < step ? 'past' : ''}" aria-current=${i === step ? 'step' : null}
          onClick=${() => setStep(i)}><span class="step-n">${i + 1}</span><span class="step-label">${label}</span></button></li>`)}
    </ol>
    <${Body} mon=${mon} />
    <div class="form-actions review-nav">
      ${step > 0 && html`<button class="btn" onClick=${() => setStep(step - 1)}>Back</button>`}
      ${step < STEPS.length - 1 && html`<button class="btn primary" onClick=${() => setStep(step + 1)}>Next: ${STEPS[step + 1]}</button>`}
    </div>`;
}

// ---------- 1. look back ----------
function LookBack({ mon }) {
  const t = today();
  const dates = lookbackDates(mon, t);
  const s = weekSummary(dates, t);
  const rec = weekRec(mon);
  if (!dates.length) return html`<p class="empty">Nothing to look back on yet.</p>`;
  return html`
    <p class="muted small">${shortDate(dates[0])} – ${shortDate(dates[dates.length - 1])}. Just notice; no judging.</p>
    <div class="stat-grid three">
      <${StatTile} label="Tasks done" value=${s.tasks} delta=${s.tasks - s.tasksPrev} deltaLabel="vs week before" />
      <${StatTile} label="Must-do days" value=${s.top3Days ? `${s.mustDo}/${s.top3Days}` : '—'} sub=${s.top3Days ? 'days with a top 3' : 'no top 3 picked'} />
      <${StatTile} label="Chores & bills" value=${s.chores} sub="done" />
    </div>
    ${s.build.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Routine</h2><span class="muted small">days kept</span></div>
        <ul class="kept-list">
          ${s.build.map(({ h, r, streak }) => html`
            <li>
              <span class="kept-name">${h.name}</span>
              <span class="meter" role="img" aria-label=${`${r.pct}%`}><span style=${{ width: `${r.pct}%` }}></span></span>
              <span class="kept-num">${fmtN(r.good)}/${r.total}${streak >= 2 ? html` <span class="streak">${streak} d</span>` : ''}</span>
            </li>`)}
        </ul>
      </section>`}
    ${s.avoid.some((x) => x.logged) && html`
      <section class="card">
        <div class="card-head"><h2>Cutting back</h2></div>
        <ul class="kept-list">
          ${s.avoid.filter((x) => x.logged).map(({ h, clean, slip }) => html`
            <li><span class="kept-name">${h.name}</span><span class="muted small">${clean} clean · ${slip} slip${slip === 1 ? '' : 's'}</span></li>`)}
        </ul>
      </section>`}
    ${s.byCat.length > 0 && html`
      <section class="card"><div class="card-head"><h2>Where the done tasks went</h2></div><${HBars} rows=${s.byCat} /></section>`}
    <section class="card form">
      <label>What went well?
        <textarea name="good" rows="2" value=${rec.good || ''} placeholder="One thing is enough"
          onChange=${(e) => putWeek(mon, { good: e.currentTarget.value })}></textarea></label>
      <label>What got in the way?
        <textarea name="hard" rows="2" value=${rec.hard || ''} placeholder="e.g. late nights, phone in bed"
          onChange=${(e) => putWeek(mon, { hard: e.currentTarget.value })}></textarea></label>
    </section>`;
}
const fmtN = (n) => (Number.isInteger(n) ? n : n.toFixed(1));

// ---------- 2. clear the inbox ----------
let kept = new Set();
function ClearInbox({ mon }) {
  const [, force] = useState(0);
  const t = today();
  const inbox = sortTasks(tasksWhen('inbox')).filter((x) => !kept.has(x.id));
  const late = sortTasks(carriedOver(t));
  const keep = (id) => { kept.add(id); force((x) => x + 1); };
  const future = mon > t;
  const Actions = ({ x }) => {
    const go = (when) => { moveTask(x.id, when); showToast(`${x.title} → ${whenLabel(when)}`); };
    return html`
      <div class="row-actions">
        ${future ? html`<button class="chip-btn" onClick=${() => go(mon)}>Mon</button>`
          : html`<button class="chip-btn" onClick=${() => go(t)}>Today</button>`}
        <button class="chip-btn" onClick=${() => go('week')}>Week</button>
        <${DateButton} label="Day…" value=${isDate(x.when) ? x.when : ''} onPick=${go} />
        ${x.when === 'inbox' && html`<button class="chip-btn" title="Leave it in the inbox for later" onClick=${() => keep(x.id)}>Keep</button>`}
        ${x.when !== 'inbox' && html`<button class="chip-btn" onClick=${() => go('inbox')}>Inbox</button>`}
        <button class="chip-btn danger-text" aria-label="Delete" title="Delete" onClick=${() => { remove('tasks', x.id); showToast('Deleted'); }}>✕</button>
      </div>`;
  };
  const left = inbox.length + late.length;
  return html`
    <p class="muted small">Give every task a place: a day, this week, or back to the inbox for later. Tick it if it's already done, ✕ if it no longer matters.</p>
    ${late.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Slipped past their day</h2><span class="muted small">${late.length}</span></div>
        <ul class="tasks">${late.map((x) => html`<${TaskRow} key=${x.id} t=${x} showWhen><${Actions} x=${x} /><//>`)}</ul>
      </section>`}
    <section class="card">
      <div class="card-head"><h2>Inbox</h2><span class="muted small">${inbox.length} to sort${kept.size ? ` · ${kept.size} kept` : ''}</span></div>
      ${inbox.length === 0 ? html`<p class="all-clear">${left === 0 ? 'All clear. Nice.' : 'Inbox sorted.'}</p>`
        : html`<ul class="tasks">${inbox.map((x) => html`<${TaskRow} key=${x.id} t=${x}><${Actions} x=${x} /><//>`)}</ul>`}
    </section>`;
}

// ---------- 3. plan the days ----------
function PlanDays({ mon }) {
  const t = today();
  const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(mon, i));
  const open = openTasks();
  const chores = recurringItems().map((r) => ({ r, due: dueDate(r, t) }));
  return html`
    <p class="muted small">Which days are you on campus, at home, or off? The day type sets the schedule and the work window.</p>
    <section class="card">
      <ul class="plan-days">
        ${dates.map((d) => {
          const info = dayInfo(d);
          const tasks = open.filter((x) => x.when === d);
          const hard = open.filter((x) => x.due === d && x.dueKind === 'hard');
          const due = chores.filter((c) => c.due === d || (d === dates[0] && c.due < d));
          const win = info.startBy && info.stopAt ? `${info.startBy}–${info.stopAt}` : 'no work';
          return html`
            <li class="plan-day ${d < t ? 'past' : ''}">
              <div class="plan-head"><strong>${dayAbbr(d)} ${shortDate(d).replace(/^\S+\s/, '')}</strong>
                <${Segmented} small value=${dayType(d)} onChange=${(v) => v && setDay(d, { type: v })} options=${typeOptions(true)} /></div>
              <div class="plan-meta muted small">
                <span>${win}</span>
                ${tasks.length > 0 && html`<span>${tasks.length} task${tasks.length === 1 ? '' : 's'}</span>`}
                ${hard.map((x) => html`<span class="dl dl-bad">Hard: ${x.title}</span>`)}
                ${due.map((c) => html`<span>↻ ${c.r.title}</span>`)}
              </div>
            </li>`;
        })}
      </ul>
    </section>`;
}

// ---------- 4. priorities ----------
export function PriorityList({ mon, editable = false }) {
  const list = priorities(mon);
  const toggle = (p, e) => {
    const el = e.currentTarget;
    const was = priorityDone(p);
    const t = p.taskId && get('tasks', p.taskId);
    if (t) toggleDone(t); else togglePriority(mon, p.id);
    if (!was) celebrate(el, 'Weekly priority done!');
  };
  return html`
    <ul class="tasks priorities">
      ${list.map((p, i) => {
        const done = priorityDone(p);
        const t = p.taskId && get('tasks', p.taskId);
        return html`
          <li class="task ${done ? 'done' : ''}" style=${{ '--c': (t && catOf(t).color) || 'transparent' }}>
            <button class="check" aria-label=${done ? 'Mark not done' : 'Mark done'} onClick=${(e) => toggle(p, e)}>${done ? '✓' : ''}</button>
            <div class="task-main"><div class="task-title"><span class="prio-n">${i + 1}</span>${t ? t.title : p.text}</div>
              ${t && html`<div class="task-meta"><${CatChip} t=${t} />${t.due && html`<span class="muted small">due ${shortDate(t.due)}</span>`}</div>`}</div>
            ${editable && html`<div class="task-side"><button class="icon-btn" aria-label="Remove priority" onClick=${() => removePriority(mon, p.id)}>−</button></div>`}
          </li>`;
      })}
    </ul>`;
}

function SetPriorities({ mon }) {
  const ref = useRef();
  const list = priorities(mon);
  const end = addDays(mon, 6);
  const used = new Set(list.map((p) => p.taskId).filter(Boolean));
  const open = openTasks().filter((x) => !used.has(x.id));
  const suggestions = [
    ...sortTasks(open.filter((x) => x.due && x.due <= end && x.dueKind === 'hard')),
    ...sortTasks(open.filter((x) => x.when === 'week' || (isDate(x.when) && x.when >= mon && x.when <= end))),
    ...sortTasks(open.filter((x) => x.due && x.due <= end && x.dueKind !== 'hard')),
  ].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i).slice(0, 8);
  const add = (e) => {
    e.preventDefault();
    if (addPriority(mon, ref.current.value)) ref.current.value = '';
  };
  return html`
    <p class="muted small">Up to three things that would make this week a good one. Not everything: the few that matter.</p>
    <section class="card">
      <div class="card-head"><h2>This week's priorities</h2><span class="muted small">${list.length}/3</span></div>
      ${list.length > 0 && html`<${PriorityList} mon=${mon} editable />`}
      ${list.length < 3 && html`
        <form class="form" onSubmit=${add}>
          <input ref=${ref} name="priority" class="big-input" placeholder=${list.length ? 'Another priority' : 'e.g. Send chapter 2 draft'} autocomplete="off" enterkeyhint="done" />
        </form>`}
    </section>
    ${list.length < 3 && suggestions.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>From your tasks</h2><span class="muted small">tap to add</span></div>
        <div class="chips suggest">
          ${suggestions.map((x) => html`<button class="chip-btn" style=${{ '--c': catOf(x).color || 'var(--border)' }}
            onClick=${() => addPriority(mon, x.title, x.id)}>${x.due && x.dueKind === 'hard' ? '⚑ ' : ''}${x.title}</button>`)}
        </div>
      </section>`}`;
}

// ---------- 5. done ----------
function Finish({ mon }) {
  const rec = weekRec(mon);
  const t = today();
  const types = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(mon, i)).map((d) => `${dayAbbr(d)} ${dayInfo(d).tpl.short || ''}`);
  const inbox = tasksWhen('inbox').length;
  const finish = (e) => {
    finishReview(mon);
    burst(e.currentTarget, true);
    showToast('Week planned. One day at a time now.');
    kept = new Set();
    stepMemo = { mon: null, step: 0 };
    setTimeout(() => { location.hash = '#/week'; }, 600);
  };
  return html`
    <section class="card">
      <div class="card-head"><h2>Your week</h2></div>
      <p class="plan-strip">${types.join(' · ')}</p>
      ${priorities(mon).length ? html`<${PriorityList} mon=${mon} />` : html`<p class="muted small">No priorities set. That's allowed.</p>`}
      <p class="muted small">${inbox === 0 ? 'Inbox empty.' : `${inbox} task${inbox === 1 ? '' : 's'} left in the inbox for later.`}</p>
    </section>
    <button class="btn primary wide finish-btn" onClick=${finish}>${rec.reviewedAt ? 'Save review again' : 'Finish review'}</button>
    ${mon > t && html`<p class="muted small center">Today and Week will show these from ${shortDate(mon)}.</p>`}`;
}


import { html, useState, useRef, useEffect } from '../vendor/preact-htm.js';
import { get, getDoc } from '../store.js';
import {
  dayInfo, setDay, addToTop3, removeFromTop3, habitStatus, habitEntry, setHabit, carriedOver, tasksWhen,
  sortTasks, addTask, parseQuick, today, openTasks, deadlineState, routineFor, avoidHabits, SLOTS, typeOptions,
} from '../model.js';
import { prettyDate, toMin, logicalNowMin, duration } from '../dates.js';
import { syncStatus, describeStatus } from '../sync.js';
import { Segmented, TaskRow, MoveActions, SmartActions, Sheet, showSheet, closeSheet, primeKeyboard, celebrate } from '../ui.js';
import { streaks, missedYesterday, dayProgress } from '../stats.js';
import { Ring } from '../charts.js';

export function TodayView() {
  const date = today();
  const info = dayInfo(date);
  const top3Tasks = info.top3.map((id) => get('tasks', id));
  const shown = new Set(info.top3);
  const others = sortTasks(tasksWhen(date).filter((t) => !shown.has(t.id)));
  others.forEach((t) => shown.add(t.id));
  const deadlines = sortTasks(openTasks().filter((t) => !shown.has(t.id) && deadlineState(t, date)));
  deadlines.forEach((t) => shown.add(t.id));
  const carried = sortTasks(carriedOver(date).filter((t) => !shown.has(t.id)));
  const [morning, daytime, evening] = SLOTS.map(([slot]) => routineFor(date, slot, info.type));
  const avoid = avoidHabits().filter((h) => h.showOnToday !== false);
  const progress = dayProgress(date);
  const missed = missedYesterday(date);

  return html`
    <header class="page-head">
      <div>
        <div class="eyebrow">Today</div>
        <h1>${prettyDate(date)}</h1>
      </div>
      <div class="head-side">
        ${progress.total > 0 && html`<${Ring} done=${progress.done} total=${progress.total} />`}
        <a href="#/more" class="sync-state ${syncStatus().state}" title=${describeStatus()}>${describeStatus()}</a>
      </div>
    </header>

    <${Segmented} value=${info.type} onChange=${(v) => setDay(date, { type: v })}
      options=${typeOptions()} />

    ${missed.map((h) => html`
      <div class="banner" role="note">
        <strong>Never miss twice.</strong> You missed <em>${h.name}</em> yesterday.
        ${h.minimum ? html` Even the bad-day minimum counts today: ${h.minimum}.` : ' Do any version of it today.'}
      </div>`)}

    <${RoutineCard} title="Morning" items=${morning} date=${date} />

    <${WorkWindow} info=${info} date=${date} />

    <section class="card">
      <div class="card-head"><h2>Top 3</h2><span class="muted small">★ = must do</span></div>
      <ul class="tasks">
        ${top3Tasks.map((t) => html`
          <${TaskRow} t=${t} highlight=${info.mustDo === t.id}>
            <button class="icon-btn star ${info.mustDo === t.id ? 'on' : ''}" title="Make this the must-do"
              aria-label="Must do" onClick=${() => setDay(date, { mustDo: t.id })}>★</button>
            <button class="icon-btn" title="Remove from top 3" aria-label="Remove from top 3"
              onClick=${() => removeFromTop3(date, t.id)}>−</button>
          <//>`)}
      </ul>
      ${info.top3.length < 3 && html`
        <button class="slot-btn" onClick=${() => { primeKeyboard(); showSheet(html`<${PickTop3} date=${date} />`); }}>
          + ${info.top3.length === 0 ? 'Pick your must-do' : `Pick task ${info.top3.length + 1} of 3`}
        </button>`}
    </section>

    ${deadlines.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Deadlines</h2><span class="muted small">overdue, today, hard ones soon</span></div>
        <ul class="tasks">
          ${deadlines.map((t) => html`<${TaskRow} t=${t} showWhen><${SmartActions} t=${t} /><//>`)}
        </ul>
      </section>`}

    ${carried.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Carried over</h2><span class="muted small">planned for earlier days</span></div>
        <ul class="tasks">
          ${carried.map((t) => html`<${TaskRow} t=${t} showWhen><${MoveActions} t=${t} /><//>`)}
        </ul>
      </section>`}

    ${others.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Also today</h2></div>
        <ul class="tasks">
          ${others.map((t) => html`
            <${TaskRow} t=${t}>
              ${info.top3.length < 3 && html`<button class="chip-btn" onClick=${() => addToTop3(date, t.id)}>Top 3</button>`}
            <//>`)}
        </ul>
      </section>`}

    <${RoutineCard} title="During the day" items=${daytime} date=${date} />
    <${RoutineCard} title="Evening" items=${evening} date=${date} />

    ${avoid.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>End-of-day check-in</h2><span class="muted small">honest, not judged</span></div>
        ${avoid.map((h) => html`<${AvoidCheck} habit=${h} date=${date} />`)}
      </section>`}

    <${Schedule} info=${info} />

    <p class="muted small center"><a href="#/habits">Edit routine & habits</a></p>
  `;
}

function RoutineCard({ title, items, date }) {
  if (!items.length) return null;
  return html`
    <section class="card">
      <div class="card-head"><h2>${title}</h2></div>
      ${items.map((h) => html`<${HabitCheck} habit=${h} date=${date} />`)}
    </section>`;
}

export function HabitCheck({ habit, date }) {
  const status = habitStatus(date, habit);
  const wake = habit.builtin === 'wake';
  const title = wake ? `Woke up by ${getDoc().settings.wakeTime}?` : habit.name;
  const labels = wake ? ['On time', 'Bad-day min', 'Missed'] : ['Done', 'Bad-day min', 'Missed'];
  const streak = date === today() ? streaks(habit).current : 0;
  const onChange = (v, e) => {
    setHabit(date, habit.id, v);
    if (v !== 'full' && v !== 'min') return;
    const n = streaks(habit).current;
    celebrate(e?.target, v === 'min' ? 'Bad-day minimum still counts.' : n >= 2 ? `${habit.name}: ${n} days in a row` : null);
  };
  return html`
    <div class="check-row">
      <div class="check-head">
        <div>
          <div class="check-title">${title}${habit.time && !wake && html` <span class="muted small">· ${habit.time}</span>`}</div>
          ${habit.minimum && html`<div class="muted small">Bad-day minimum: ${habit.minimum}</div>`}
        </div>
        ${streak >= 2 && html`<span class="streak ${status ? '' : 'at-risk'}" title="Current streak">${streak} d</span>`}
      </div>
      <${Segmented} small clearable value=${status} onChange=${onChange}
        options=${[{ v: 'full', label: labels[0], cls: 'ok' }, { v: 'min', label: labels[1], cls: 'meh' }, { v: 'miss', label: labels[2], cls: 'bad' }]} />
    </div>`;
}

export function AvoidCheck({ habit, date, noTitle = false }) {
  const entry = habitEntry(date, habit.id);
  const status = entry?.status || null;
  const count = entry?.count || 0;
  return html`
    <div class="check-row">
      ${!noTitle && html`<div class="check-title">${habit.name}</div>`}
      <${Segmented} small clearable value=${status} onChange=${(v, e) => {
          setHabit(date, habit.id, v, { count: v === 'slip' ? Math.max(count, 1) : 0 });
          if (v === 'clean') { const n = streaks(habit).current; celebrate(e?.target, n >= 2 ? `${n} clean days in a row` : 'Clean day logged.'); }
          if (v === 'slip') celebrate(null, 'Logged. Honest tracking is the win — tomorrow is a fresh day.', true);
        }}
        options=${[{ v: 'clean', label: 'Clean', cls: 'ok' }, { v: 'slip', label: 'Slipped', cls: 'meh' }]} />
      ${habit.countable && status === 'slip' && html`
        <div class="stepper">
          <button class="icon-btn" aria-label="Less" onClick=${() => setHabit(date, habit.id, 'slip', { count: Math.max(1, count - 1) })}>−</button>
          <span>${count} ${habit.unit || ''}</span>
          <button class="icon-btn" aria-label="More" onClick=${() => setHabit(date, habit.id, 'slip', { count: count + 1 })}>+</button>
        </div>`}
    </div>`;
}

function WorkWindow({ info, date }) {
  const settings = getDoc().settings;
  const start = toMin(info.startBy), stop = toMin(info.stopAt);
  const now = logicalNowMin(settings.dayStartsAt);
  let status = '', cls = '';
  if (start == null && stop == null) status = `No work planned today — ${info.tpl.name || 'rest'}. Enjoy it.`;
  if (start != null && stop != null) {
    if (now < start) { status = `Start work by ${info.startBy} — in ${duration(start - now)}`; }
    else if (now < stop) { status = `Work time. Stop at ${info.stopAt} — ${duration(stop - now)} left`; cls = 'ok'; }
    else { status = `Work is over for today. Close the laptop.`; cls = 'stop'; }
  }
  return html`
    <section class="card">
      <div class="card-head"><h2>Work window</h2></div>
      <div class="row2">
        <label>Start work by<input type="time" value=${info.startBy || ''} onChange=${(e) => setDay(date, { startBy: e.currentTarget.value })} /></label>
        <label>Stop work at<input type="time" value=${info.stopAt || ''} onChange=${(e) => setDay(date, { stopAt: e.currentTarget.value })} /></label>
      </div>
      ${status && html`<div class="status ${cls}">${status}</div>`}
    </section>`;
}

function Schedule({ info }) {
  const blocks = info.tpl.blocks || [];
  if (!blocks.length) return null;
  const now = logicalNowMin(getDoc().settings.dayStartsAt);
  return html`
    <section class="card">
      <div class="card-head"><h2>${info.tpl.name || 'Schedule'}</h2><a class="link-btn small" href=${'#/templates?t=' + info.type}>Edit</a></div>
      <ol class="blocks">
        ${blocks.map((b) => {
          const s = toMin(b.start), e = toMin(b.end) ?? s + 30;
          const cls = now >= e ? 'past' : now >= s ? 'now' : '';
          return html`
            <li class="block ${cls}">
              <span class="block-time">${b.start}${b.end ? '–' + b.end : ''}</span>
              <span class="block-body"><span class="block-label">${b.label}</span>
                ${b.note && html`<span class="muted small">${b.note}</span>`}</span>
            </li>`;
        })}
      </ol>
    </section>`;
}

function PickTop3({ date }) {
  const [text, setText] = useState('');
  const ref = useRef();
  useEffect(() => { ref.current?.focus(); }, []);
  const info = dayInfo(date);
  const seen = new Set(info.top3);
  const groups = [
    ['Carried over', carriedOver(date)],
    ['Today', tasksWhen(date)],
    ['This week', tasksWhen('week')],
    ['Inbox', tasksWhen('inbox')],
  ].map(([label, ts]) => [label, sortTasks(ts).filter((t) => !seen.has(t.id))]).filter(([, ts]) => ts.length);

  const pick = (id) => { addToTop3(date, id); closeSheet(); };
  const create = (e) => {
    e.preventDefault();
    const { title, category, sub } = parseQuick(ref.current?.value ?? text);
    if (!title) return;
    pick(addTask({ title, category, sub, when: date }));
  };
  return html`
    <${Sheet} title=${info.top3.length === 0 ? 'Pick your must-do' : 'Pick a top-3 task'}>
      <form class="form" onSubmit=${create}>
        <input ref=${ref} class="big-input" placeholder="New task, or pick one below" value=${text}
          onInput=${(e) => setText(e.currentTarget.value)} enterkeyhint="done" autocomplete="off" />
      </form>
      ${groups.length === 0 && html`<p class="muted">No other open tasks. Type one above.</p>`}
      ${groups.map(([label, ts]) => html`
        <div class="pick-group">
          <div class="eyebrow">${label}</div>
          <ul class="pick-list">
            ${ts.map((t) => html`<li><button class="pick-btn" onClick=${() => pick(t.id)}>${t.title}</button></li>`)}
          </ul>
        </div>`)}
    <//>`;
}

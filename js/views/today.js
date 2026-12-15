import { html, useState, useRef, useEffect } from '../vendor/preact-htm.js';
import { get, getDoc } from '../store.js';
import {
  dayInfo, setDay, addToTop3, removeFromTop3, habitStatus, setHabit, carriedOver, tasksWhen,
  sortTasks, addTask, parseQuick, today,
} from '../model.js';
import { prettyDate, toMin, logicalNowMin, duration } from '../dates.js';
import { Segmented, TaskRow, MoveActions, Sheet, showSheet, closeSheet, primeKeyboard } from '../ui.js';

export function TodayView() {
  const date = today();
  const info = dayInfo(date);
  const settings = getDoc().settings;
  const top3Tasks = info.top3.map((id) => get('tasks', id));
  const others = sortTasks(tasksWhen(date).filter((t) => !info.top3.includes(t.id)));
  const carried = sortTasks(carriedOver(date));

  return html`
    <header class="page-head">
      <div>
        <div class="eyebrow">Today</div>
        <h1>${prettyDate(date)}</h1>
      </div>
    </header>

    <${Segmented} value=${info.type} onChange=${(v) => setDay(date, { type: v })}
      options=${[{ v: 'uni', label: 'University day' }, { v: 'home', label: 'Home day' }]} />

    <section class="card">
      <${HabitCheck} date=${date} id="wake" title=${`Woke up by ${settings.wakeTime}?`}
        labels=${['On time', 'Bad-day min', 'Missed']} />
      <${HabitCheck} date=${date} id="move" title="Morning walk / movement"
        labels=${['Done', 'Bad-day min', 'Skipped']} />
    </section>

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

    ${carried.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Carried over</h2><span class="muted small">from earlier days</span></div>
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

    <${Schedule} info=${info} />
  `;
}

function HabitCheck({ date, id, title, labels }) {
  const habit = get('habits', id);
  if (!habit) return null;
  const status = habitStatus(date, habit);
  return html`
    <div class="check-row">
      <div>
        <div class="check-title">${title}</div>
        ${habit.minimum && html`<div class="muted small">Bad-day minimum: ${habit.minimum}</div>`}
      </div>
      <${Segmented} small clearable value=${status} onChange=${(v) => setHabit(date, id, v)}
        options=${[{ v: 'full', label: labels[0], cls: 'ok' }, { v: 'min', label: labels[1], cls: 'meh' }, { v: 'miss', label: labels[2], cls: 'bad' }]} />
    </div>`;
}

function WorkWindow({ info, date }) {
  const settings = getDoc().settings;
  const start = toMin(info.startBy), stop = toMin(info.stopAt);
  const now = logicalNowMin(settings.dayStartsAt);
  let status = '', cls = '';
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
      <div class="card-head"><h2>${info.tpl.name || 'Schedule'}</h2></div>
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
    const { title, tag } = parseQuick(ref.current?.value ?? text);
    if (!title) return;
    pick(addTask({ title, tag, when: date }));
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
            ${ts.map((t) => html`<li><button class="pick-btn" onClick=${() => pick(t.id)}>
              ${t.title}${t.tag && html` <span class="tag">#${t.tag}</span>`}</button></li>`)}
          </ul>
        </div>`)}
    <//>`;
}

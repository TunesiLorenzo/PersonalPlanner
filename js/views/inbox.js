import { html, useState } from '../vendor/preact-htm.js';
import { tasksWhen, sortTasks, openTasks, groupByDeadline, categories } from '../model.js';
import { TaskRow, SmartActions, Segmented } from '../ui.js';

const GROUPS = [['overdue', 'Overdue'], ['week', 'Due this week'], ['later', 'Due later'], ['none', 'No deadline']];

// Filter state survives switching tabs (module-level, not persisted).
let saved = { mode: 'inbox', cat: null };

export function InboxView() {
  const [state, setState] = useState(saved);
  const set = (patch) => { saved = { ...state, ...patch }; setState(saved); };
  const { mode, cat } = state;
  const filter = (ts) => (cat ? ts.filter((t) => t.category === cat) : ts);

  const inbox = filter(sortTasks(tasksWhen('inbox')));
  const all = filter(openTasks());
  const groups = groupByDeadline(all);

  return html`
    <header class="page-head">
      <div><div class="eyebrow">${mode === 'inbox' ? 'Inbox' : 'All open tasks'}</div>
      <h1>${mode === 'inbox' ? (inbox.length ? `${inbox.length} to sort` : 'Empty') : `${all.length} open`}</h1></div>
    </header>

    <${Segmented} value=${mode} onChange=${(v) => set({ mode: v })}
      options=${[{ v: 'inbox', label: 'Inbox' }, { v: 'all', label: 'All open, by deadline' }]} />

    <div class="chips filter">
      <button class="chip-btn ${!cat ? 'on' : ''}" onClick=${() => set({ cat: null })}>All</button>
      ${categories().map((c) => html`
        <button class="chip-btn cat ${cat === c.id ? 'on' : ''}" style=${{ '--c': c.color }}
          onClick=${() => set({ cat: cat === c.id ? null : c.id })}><span class="dot"></span>${c.name}</button>`)}
    </div>

    ${mode === 'inbox'
      ? (inbox.length === 0
        ? html`<p class="empty">Nothing to sort. Capture anything with <b>+</b> (or press <kbd>n</kbd>).</p>`
        : html`
          <section class="card">
            <ul class="tasks">${inbox.map((t) => html`<${TaskRow} t=${t}><${SmartActions} t=${t} /><//>`)}</ul>
          </section>`)
      : all.length === 0
        ? html`<p class="empty">No open tasks.</p>`
        : GROUPS.filter(([k]) => groups[k].length).map(([k, label]) => html`
          <section class="card">
            <div class="card-head"><h2>${label}</h2><span class="muted small">${groups[k].length}</span></div>
            <ul class="tasks">${groups[k].map((t) => html`<${TaskRow} t=${t} showWhen><${SmartActions} t=${t} /><//>`)}</ul>
          </section>`)}
  `;
}

import { html } from '../vendor/preact-htm.js';
import { tasksWhen, sortTasks } from '../model.js';
import { TaskRow, MoveActions } from '../ui.js';

export function InboxView() {
  const tasks = sortTasks(tasksWhen('inbox'));
  return html`
    <header class="page-head">
      <div><div class="eyebrow">Inbox</div><h1>${tasks.length ? `${tasks.length} to sort` : 'Empty'}</h1></div>
    </header>
    ${tasks.length === 0
      ? html`<p class="empty">Nothing here. Capture anything with <b>+</b> (or press <kbd>n</kbd>).</p>`
      : html`
        <section class="card">
          <ul class="tasks">
            ${tasks.map((t) => html`<${TaskRow} t=${t}><${MoveActions} t=${t} /><//>`)}
          </ul>
        </section>`}
  `;
}

import { html, render, useState, useEffect } from './vendor/preact-htm.js';
import { subscribe } from './store.js';
import { tasksWhen } from './model.js';
import { uiSubscribe, currentSheet, currentToast, showSheet, closeSheet, primeKeyboard, QuickAdd } from './ui.js';
import { TodayView } from './views/today.js';
import { InboxView } from './views/inbox.js';
import { WeekView } from './views/week.js';
import { HabitsView } from './views/habits.js';
import { SettingsView } from './views/settings.js';
import { startSync, syncSubscribe } from './sync.js';

const ROUTES = {
  today: { label: 'Today', icon: '◐', view: TodayView },
  inbox: { label: 'Inbox', icon: '▤', view: InboxView },
  week: { label: 'Week', icon: '▦', view: WeekView },
  habits: { label: 'Habits', icon: '◎', view: HabitsView },
  more: { label: 'More', icon: '⋯', view: SettingsView },
};

const route = () => { const r = location.hash.replace(/^#\/?/, ''); return ROUTES[r] ? r : 'today'; };

function openQuickAdd() {
  primeKeyboard();
  showSheet(html`<${QuickAdd} defaultWhen="inbox" />`);
}

function App() {
  const [, force] = useState(0);
  useEffect(() => {
    const rerender = () => force((x) => x + 1);
    const unsubs = [subscribe(rerender), uiSubscribe(rerender), syncSubscribe(rerender)];
    const onHash = () => { closeSheet(); rerender(); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onHash);
    document.addEventListener('visibilitychange', rerender);
    const tick = setInterval(rerender, 60 * 1000); // keeps "now" and the date fresh
    const onKey = (e) => {
      if (e.key === 'Escape') return closeSheet();
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
      if (!typing && !currentSheet() && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'n' || e.key === 'q')) {
        e.preventDefault();
        openQuickAdd();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      unsubs.forEach((u) => u());
      window.removeEventListener('hashchange', onHash);
      document.removeEventListener('visibilitychange', rerender);
      document.removeEventListener('keydown', onKey);
      clearInterval(tick);
    };
  }, []);

  const r = route();
  const View = ROUTES[r].view;
  const inboxCount = tasksWhen('inbox').length;
  const sheet = currentSheet();
  const toast = currentToast();

  return html`
    <main class="page">
      <${View} />
    </main>
    <button class="fab" aria-label="Add task (n)" title="Add task (n)" onClick=${openQuickAdd}>+</button>
    <nav class="tabbar">
      ${Object.entries(ROUTES).map(([key, x]) => html`
        <a href=${'#/' + key} class="tab ${r === key ? 'on' : ''}" aria-current=${r === key ? 'page' : null}>
          <span class="tab-icon">${x.icon}</span>
          <span class="tab-label">${x.label}</span>
          ${key === 'inbox' && inboxCount > 0 && html`<span class="badge">${inboxCount}</span>`}
        </a>`)}
    </nav>
    ${sheet}
    ${toast && html`<div class="toast" role="status">${toast}</div>`}
  `;
}

render(html`<${App} />`, document.getElementById('app'));
startSync();

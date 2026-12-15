import { html, render, useState, useEffect } from './vendor/preact-htm.js';
import { subscribe } from './store.js';
import { tasksWhen } from './model.js';
import { uiSubscribe, currentSheet, currentToast, showSheet, closeSheet, primeKeyboard, QuickAdd } from './ui.js';
import { TodayView } from './views/today.js';
import { InboxView } from './views/inbox.js';
import { WeekView } from './views/week.js';
import { ProgressShell } from './views/progress.js';
import { hideTip } from './charts.js';
import { SettingsView } from './views/settings.js';
import { TemplatesView } from './views/templates.js';
import { RecurringView } from './views/recurring.js';
import { ReviewView } from './views/review.js';
import { RemindersView } from './views/reminders.js';
import { startSync, syncSubscribe } from './sync.js';

const Progress = () => html`<${ProgressShell} route=${route()} />`;

// tab: which bottom-bar tab lights up for the route.
const ROUTES = {
  today: { label: 'Today', icon: '◐', view: TodayView },
  inbox: { label: 'Inbox', icon: '▤', view: InboxView },
  week: { label: 'Week', icon: '▦', view: WeekView },
  progress: { label: 'Progress', icon: '◔', view: Progress },
  log: { view: Progress, tab: 'progress' },
  habits: { view: Progress, tab: 'progress' },
  more: { label: 'More', icon: '⋯', view: SettingsView },
  templates: { view: TemplatesView, tab: 'more' },
  recurring: { view: RecurringView, tab: 'week' },
  review: { view: ReviewView, tab: 'week' },
  reminders: { view: RemindersView, tab: 'more' },
};
const TABS = Object.entries(ROUTES).filter(([, x]) => x.label);

const route = () => { const r = location.hash.replace(/^#\/?/, '').split('?')[0]; return ROUTES[r] ? r : 'today'; };

function openQuickAdd() {
  primeKeyboard();
  showSheet(html`<${QuickAdd} defaultWhen="inbox" />`);
}

function App() {
  const [, force] = useState(0);
  useEffect(() => {
    const rerender = () => force((x) => x + 1);
    const unsubs = [subscribe(rerender), uiSubscribe(rerender), syncSubscribe(rerender)];
    const onHash = () => { closeSheet(); hideTip(); rerender(); window.scrollTo(0, 0); };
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
  const tab = ROUTES[r].tab || r;
  const inboxCount = tasksWhen('inbox').length;
  const sheet = currentSheet();
  const toast = currentToast();

  return html`
    <main class="page" key=${location.hash.split('?')[0] === '#/' + r ? location.hash : r}>
      <${View} />
    </main>
    <button class="fab" aria-label="Add task (n)" title="Add task (n)" onClick=${openQuickAdd}>+</button>
    <nav class="tabbar">
      ${TABS.map(([key, x]) => html`
        <a href=${'#/' + key} class="tab ${tab === key ? 'on' : ''}" aria-current=${tab === key ? 'page' : null}>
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

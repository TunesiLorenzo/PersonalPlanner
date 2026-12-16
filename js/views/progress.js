import { html, useState } from '../vendor/preact-htm.js';
import { today, habits, categories, catOf, dayInfo, toggleDone, tasksWhen } from '../model.js';
import { getDoc, put } from '../store.js';
import { addDays, shortDate, parse, toMin } from '../dates.js';
import {
  lastNDates, doneByDate, dayStatus, streaks, rate, daysSinceSlip, countOn, top3Outcome, doneByCategory, isGood, fracOn, cellExtra,
} from '../stats.js';
import { ChartCard, StatTile, ColumnChart, HBars, Cell, CalendarHeat, HeatLegend, STATUS_TEXT } from '../charts.js';
import { Segmented, CatChip, showToast } from '../ui.js';
import { HabitCheck, AvoidCheck } from './today.js';
import { HabitsView } from './habits.js';
import { doneOnDate, undoRecurring } from '../recurring.js';

// Sub-navigation shared by #/progress, #/log and #/habits.
export function ProgressShell({ route }) {
  return html`
    <header class="page-head"><div><div class="eyebrow">Progress</div>
      <h1>${route === 'log' ? 'Log' : route === 'habits' ? 'Routine & habits' : 'Overview'}</h1></div></header>
    <${Segmented} value=${route} onChange=${(v) => v && (location.hash = '#/' + v)}
      options=${[{ v: 'progress', label: 'Overview' }, { v: 'log', label: 'Log' }, { v: 'habits', label: 'Habits' }]} />
    ${route === 'log' ? html`<${LogView} />` : route === 'habits' ? html`<${HabitsView} embedded />` : html`<${Overview} />`}`;
}

// ===================== Overview =====================

let savedRange = 30;
let savedHabit = null;

function Overview() {
  const [range, setRangeState] = useState(savedRange);
  const [sel, setSelState] = useState(savedHabit);
  const setRange = (v) => { savedRange = v; setRangeState(v); };
  const setSel = (v) => { savedHabit = v; setSelState(v); };

  const t = today();
  const dates = lastNDates(range, t);
  const prevDates = lastNDates(range, addDays(t, -range));
  const done = doneByDate();
  const countIn = (ds) => ds.reduce((s, d) => s + (done.get(d)?.length || 0), 0);
  const nowCount = countIn(dates), prevCount = countIn(prevDates);

  const outcomes = dates.map((d) => top3Outcome(d, t)).filter((o) => o);
  const mustDoHit = outcomes.filter((o) => o === 'full' || o === 'min').length;
  const allTop3 = outcomes.filter((o) => o === 'full').length;

  const hs = habits();
  const build = hs.filter((h) => h.kind !== 'avoid');
  const avoid = hs.filter((h) => h.kind === 'avoid');
  const withStreaks = build.map((h) => ({ h, s: streaks(h, t) }));
  const bestNow = withStreaks.reduce((a, b) => (b.s.current > (a?.s.current ?? -1) ? b : a), null);

  const series = dates.map((d) => {
    const ts = done.get(d) || [];
    const byCat = new Map();
    for (const x of ts) { const c = catOf(x); const k = c.cat?.name || 'No category'; byCat.set(k, { n: (byCat.get(k)?.n || 0) + 1, color: c.color }); }
    return { date: d, value: ts.length, lines: [...byCat].map(([name, v]) => ({ value: String(v.n), label: name, key: v.color || '#5b636e' })) };
  });
  const cats = doneByCategory(dates, done);
  const selected = hs.find((h) => h.id === sel) || null;
  const matrixDates = lastNDates(14, t);

  return html`
    <div class="filter-row">
      <${Segmented} small value=${range} onChange=${(v) => v && setRange(v)}
        options=${[{ v: 7, label: '7 days' }, { v: 30, label: '30 days' }, { v: 90, label: '90 days' }]} />
    </div>

    <div class="stat-grid">
      <${StatTile} label="Tasks done" value=${nowCount} delta=${nowCount - prevCount} deltaLabel=${`vs previous ${range} days`} />
      <${StatTile} label="Must-do done" value=${outcomes.length ? `${mustDoHit}/${outcomes.length}` : '—'}
        sub=${outcomes.length ? `days · all top 3 on ${allTop3}` : 'no top 3 picked yet'} />
      <${StatTile} label="Best current streak" value=${bestNow && bestNow.s.current ? `${bestNow.s.current} d` : '—'}
        sub=${bestNow && bestNow.s.current ? bestNow.h.name : 'log a habit to start one'} />
      <${StatTile} label="Routine kept" value=${(() => {
        let g = 0, n = 0; for (const h of build) { const r = rate(h, dates, t); g += r.good; n += r.total; }
        return n ? `${Math.round((g / n) * 100)}%` : '—'; })()} sub="of scheduled routine days" />
    </div>

    <${ChartCard} title="Tasks done per day" subtitle=${`last ${range} days · dashed line = average`}
      table=${{ head: ['Day', 'Tasks done'], rows: [...series].reverse().map((s) => [shortDate(s.date), s.value]) }}>
      <${ColumnChart} data=${series} unit="done" />
    <//>

    ${cats.length > 0 && html`
      <${ChartCard} title="Done by category" subtitle=${`last ${range} days`}
        table=${{ head: ['Category', 'Tasks done'], rows: cats.map((c) => [c.name, c.n]) }}>
        <${HBars} rows=${cats} />
      <//>`}

    <${ChartCard} title="Habits, last 14 days" subtitle="tap a habit for its history"
      table=${{ head: ['Habit', ...matrixDates.map((d) => shortDate(d))], rows: hs.map((h) => [h.name, ...matrixDates.map((d) => STATUS_TEXT[dayStatus(h, d, t) ?? 'null'])]) }}>
      <div class="matrix" style=${{ '--n': matrixDates.length }}>
        <span></span>
        ${matrixDates.map((d) => html`<span class="matrix-day">${shortDate(d).split(' ')[0].slice(0, 1)}</span>`)}
        ${hs.map((h) => html`
          <button class="matrix-name ${sel === h.id ? 'on' : ''}" onClick=${() => setSel(sel === h.id ? null : h.id)}>${h.name}</button>
          ${matrixDates.map((d) => html`<${Cell} status=${dayStatus(h, d, t)} date=${d} name=${h.name}
            extra=${cellExtra(h, d)} frac=${fracOn(h, d)} />`)}`)}
      </div>
      <${HeatLegend} />
    <//>

    ${selected && html`<${HabitDetail} key=${selected.id} h=${selected} dates=${dates} range=${range} onClose=${() => setSel(null)} />`}

    ${!selected && avoid.length > 0 && html`
      <section class="card">
        <div class="card-head"><h2>Cutting back</h2><span class="muted small">last ${range} days</span></div>
        <ul class="cutback">
          ${avoid.map((h) => {
            const since = daysSinceSlip(h, t);
            const r = rate(h, dates, t);
            const slips = dates.filter((d) => dayStatus(h, d, t) === 'slip').length;
            return html`<li onClick=${() => setSel(h.id)}>
              <span class="cutback-name">${h.name}</span>
              <span class="cutback-big">${since == null ? '—' : since}</span>
              <span class="muted small">${since == null ? 'no slips logged' : since === 0 ? 'slipped today' : `day${since === 1 ? '' : 's'} since last slip`} · ${r.good} clean, ${slips} slip${slips === 1 ? '' : 's'}</span>
            </li>`;
          })}
        </ul>
      </section>`}
  `;
}

function HabitDetail({ h, dates, range, onClose }) {
  const t = today();
  const s = streaks(h, t);
  const r = rate(h, dates, t);
  const avoid = h.kind === 'avoid';
  const since = avoid ? daysSinceSlip(h, t) : null;
  const counts = h.countable ? dates.map((d) => ({ date: d, value: countOn(h, d) })) : null;
  return html`
    <section class="card detail-card">
      <div class="card-head"><h2>${h.name}</h2><button class="link-btn small" onClick=${onClose}>Close</button></div>
      <div class="stat-grid three">
        <${StatTile} label=${avoid ? 'Clean streak' : 'Current streak'} value=${`${s.current} d`} />
        <${StatTile} label="Best streak" value=${`${s.best} d`} />
        ${avoid
          ? html`<${StatTile} label="Since last slip" value=${since == null ? '—' : `${since} d`} />`
          : html`<${StatTile} label=${`Kept, ${range} days`} value=${r.pct == null ? '—' : `${r.pct}%`} sub=${r.total ? `${r.good} of ${r.total} days` : ''} />`}
      </div>
      <${CalendarHeat} dates=${dates} name=${h.name} statusOf=${(d) => dayStatus(h, d, t)}
        extraOf=${(d) => cellExtra(h, d)} fracOf=${(d) => fracOn(h, d)} />
      <${HeatLegend} avoid=${avoid} />
      ${counts && counts.some((c) => c.value > 0) && html`
        <div class="sub-chart"><div class="muted small">${h.unit || 'Amount'} per day</div>
          <${ColumnChart} data=${counts} unit=${h.unit || ''} height=${90} /></div>`}
    </section>`;
}

// ===================== Log =====================

let logState = { days: 14, cat: null, q: '' };

function LogView() {
  const [st, setSt] = useState(logState);
  const set = (p) => { logState = { ...st, ...p }; setSt(logState); };
  const [open, setOpen] = useState(() => new Set([location.hash.includes('day=yesterday') ? addDays(today(), -1) : today()]));
  const t = today();
  const done = doneByDate();
  const q = st.q.trim().toLowerCase();
  const match = (x) => (!st.cat || x.category === st.cat) && (!q || x.title.toLowerCase().includes(q));
  const searching = Boolean(q || st.cat);

  // Searching scans all history; browsing shows the last N days.
  const dates = searching
    ? [...done.keys()].filter((d) => done.get(d).some(match)).sort().reverse()
    : lastNDates(st.days, t).reverse();
  const hs = habits();

  const toggle = (d) => { const n = new Set(open); n.has(d) ? n.delete(d) : n.add(d); setOpen(n); };

  return html`
    <div class="filter-row log-filters">
      <input class="search" type="search" placeholder="Search finished tasks…" value=${st.q} onInput=${(e) => set({ q: e.currentTarget.value })} />
      <div class="chips">
        <button class="chip-btn ${!st.cat ? 'on' : ''}" onClick=${() => set({ cat: null })}>All</button>
        ${categories().map((c) => html`<button class="chip-btn cat ${st.cat === c.id ? 'on' : ''}" style=${{ '--c': c.color }}
          onClick=${() => set({ cat: st.cat === c.id ? null : c.id })}><span class="dot"></span>${c.name}</button>`)}
      </div>
    </div>
    ${searching && dates.length === 0 && html`<p class="empty">No finished tasks match.</p>`}
    <ol class="log">
      ${dates.map((d) => {
        const tasks = (done.get(d) || []).filter(match);
        const info = dayInfo(d);
        const isOpen = searching || open.has(d); // search results open so the matches are visible
        const entries = hs.map((h) => ({ h, s: dayStatus(h, d, t) })).filter((x) => x.s !== 'off');
        const good = entries.filter((x) => isGood(x.h, x.s)).length;
        const top3 = top3Outcome(d, t);
        const chores = searching ? [] : doneOnDate(d);
        const pending = !searching && d < t ? tasksWhen(d) : [];
        return html`
          <li class="log-day ${isOpen ? 'open' : ''} ${d === t ? 'is-today' : ''}" key=${d}>
            <button class="log-head" onClick=${() => toggle(d)} aria-expanded=${isOpen}>
              <span class="log-date"><strong>${d === t ? 'Today' : d === addDays(t, -1) ? 'Yesterday' : shortDate(d)}</strong>
                <span class="muted small">${info.tpl.short || info.tpl.name || ''}</span></span>
              <span class="log-summary">
                <span class="log-pill">${tasks.length} done</span>
                ${chores.length > 0 && html`<span class="log-pill" title="Chores & bills done">↻ ${chores.length}</span>`}
                ${top3 && html`<span class="log-pill ${top3}">${top3 === 'full' ? 'top 3 ✓' : top3 === 'min' ? 'must-do ✓' : 'top 3 ✗'}</span>`}
                <span class="log-cells">${entries.map((x) => html`<${Cell} status=${x.s} date=${d} name=${x.h.name} frac=${fracOn(x.h, d)} />`)}</span>
              </span>
              <span class="chev">${isOpen ? '▾' : '▸'}</span>
            </button>
            ${isOpen && html`
              <div class="log-body">
                ${pending.length > 0 && html`
                  <div class="eyebrow">Planned tasks</div>
                  <ul class="log-tasks">${pending.map((x) => html`
                    <li style=${{ '--c': catOf(x).color || 'transparent' }}>
                      <span class="log-title">${x.title}<${CatChip} t=${x} /></span>
                      <button class="chip-btn" onClick=${() => {
                        const at = parse(d);
                        at.setMinutes(toMin(getDoc().settings.dayStartsAt || '04:00') + 60);
                        put('tasks', x.id, { done: true, doneAt: at.getTime(), backfilled: true });
                        showToast('Marked done on this day');
                      }}>Mark done</button>
                    </li>`)}</ul>`}
                ${tasks.length > 0 ? html`
                  <ul class="log-tasks">${tasks.map((x) => html`
                    <li style=${{ '--c': catOf(x).color || 'transparent' }}>
                      <span class="log-time">${x.backfilled ? 'Added later' : new Date(x.doneAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                      <span class="log-title">${x.title}<${CatChip} t=${x} /></span>
                      <button class="chip-btn" onClick=${() => { toggleDone(x); showToast('Marked not done'); }}>Undo</button>
                    </li>`)}</ul>`
                : html`<p class="muted small">No tasks finished${searching ? ' matching the filter' : ''}.</p>`}
                ${chores.length > 0 && html`
                  <div class="eyebrow">Chores & bills</div>
                  <ul class="log-tasks">${chores.map((r) => html`
                    <li style=${{ '--c': catOf(r).color || 'transparent' }}>
                      <span class="log-time">↻</span>
                      <span class="log-title">${r.title}<${CatChip} t=${r} /></span>
                      <button class="chip-btn" onClick=${() => { undoRecurring(r, d); showToast('Marked not done'); }}>Undo</button>
                    </li>`)}</ul>`}
                ${!searching && html`
                  <div class="log-habits">
                    <div class="eyebrow">Habits · ${good}/${entries.length}${d !== t ? ' · tap to fix a missed entry' : ''}</div>
                    ${hs.filter((h) => h.builtin !== 'top3' && dayStatus(h, d, t) !== 'off').map((h) => h.kind === 'avoid'
                      ? html`<${AvoidCheck} habit=${h} date=${d} />`
                      : html`<${HabitCheck} habit=${h} date=${d} />`)}
                  </div>`}
              </div>`}
          </li>`;
      })}
    </ol>
    ${!searching && html`<button class="slot-btn" onClick=${() => set({ days: st.days + 14 })}>Show 14 earlier days</button>`}
  `;
}

// Small chart components in plain HTML/CSS (animatable, no library).
// Colours: validated with the dataviz palette checker on the app's dark card surface.
import { html, useState } from './vendor/preact-htm.js';
import { shortDate, parse } from './dates.js';

// ---------- shared tooltip (text only, set via textContent) ----------
let tipEl = null;
function tip() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'viz-tip';
    tipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tipEl);
    addEventListener('scroll', hideTip, { passive: true });
  }
  return tipEl;
}
// lines: [{ value, label, key? }] -> value leads, label follows, optional colour key.
export function showTip(target, title, lines) {
  const el = tip();
  el.replaceChildren();
  const h = document.createElement('div'); h.className = 'viz-tip-title'; h.textContent = title; el.appendChild(h);
  for (const l of lines) {
    const row = document.createElement('div'); row.className = 'viz-tip-row';
    if (l.key) { const k = document.createElement('span'); k.className = 'viz-tip-key'; k.style.background = l.key; row.appendChild(k); }
    const v = document.createElement('strong'); v.textContent = l.value; row.appendChild(v);
    if (l.label) { const s = document.createElement('span'); s.textContent = ' ' + l.label; row.appendChild(s); }
    el.appendChild(row);
  }
  const r = target.getBoundingClientRect();
  el.style.display = 'block';
  const w = el.offsetWidth, hgt = el.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  const top = r.top - hgt - 8 > 8 ? r.top - hgt - 8 : r.bottom + 8;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}
export function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

const tipProps = (title, lines) => ({
  tabindex: 0,
  onPointerEnter: (e) => showTip(e.currentTarget, title, lines),
  onPointerLeave: hideTip,
  onFocus: (e) => showTip(e.currentTarget, title, lines),
  onBlur: hideTip,
});

// ---------- card with a table-view twin ----------
export function ChartCard({ title, subtitle, table, children }) {
  const [asTable, setAsTable] = useState(false);
  return html`
    <section class="card viz-card">
      <div class="card-head">
        <div><h2>${title}</h2>${subtitle && html`<div class="muted small">${subtitle}</div>`}</div>
        ${table && html`<button class="link-btn small" onClick=${() => setAsTable(!asTable)}>${asTable ? 'Chart' : 'Table'}</button>`}
      </div>
      ${asTable && table ? html`
        <div class="viz-table-wrap"><table class="viz-table">
          <thead><tr>${table.head.map((h) => html`<th>${h}</th>`)}</tr></thead>
          <tbody>${table.rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody>
        </table></div>` : children}
    </section>`;
}

// ---------- stat tile ----------
// delta: number (signed) vs `deltaLabel`; upGood decides its colour.
export function StatTile({ label, value, sub, delta, deltaLabel, upGood = true }) {
  const dir = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const good = delta === 0 || delta == null ? '' : (delta > 0) === upGood ? 'good' : 'bad';
  return html`
    <div class="stat-tile">
      <div class="stat-label">${label}</div>
      <div class="stat-value">${value}</div>
      ${delta != null && html`<div class="stat-delta ${good}">${dir === 'up' ? '▲' : dir === 'down' ? '▼' : '■'} ${delta > 0 ? '+' : ''}${delta} ${deltaLabel}</div>`}
      ${sub && html`<div class="muted small">${sub}</div>`}
    </div>`;
}

const niceMax = (v) => {
  if (v <= 4) return Math.max(1, v);
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return v;
};

// ---------- column chart (one series) ----------
// data: [{ date, value, lines? }]; avg reference line optional.
export function ColumnChart({ data, unit = '', showAvg = true, height = 140 }) {
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, max / 2, max];
  const avg = data.length ? data.reduce((s, d) => s + d.value, 0) / data.length : 0;
  const peak = data.reduce((m, d, i) => (d.value > (data[m]?.value ?? -1) ? i : m), 0);
  const every = data.length > 31 ? 14 : data.length > 14 ? 7 : data.length > 7 ? 2 : 1;
  return html`
    <div class="cols" style=${{ '--h': `${height}px` }}>
      <div class="cols-plot">
        ${ticks.map((t) => html`<div class="cols-grid" style=${{ bottom: `${(t / max) * 100}%` }}><span>${t}</span></div>`)}
        ${showAvg && avg > 0 && html`<div class="cols-ref" style=${{ bottom: `${(avg / max) * 100}%` }}><span>avg ${avg.toFixed(1)}</span></div>`}
        <div class="cols-bars ${data.length > 40 ? 'dense' : ''}">
          ${data.map((d, i) => html`
            <div class="col-slot" key=${d.date} ...${tipProps(shortDate(d.date), [{ value: `${d.value}${unit ? ' ' + unit : ''}`, label: '' }, ...(d.lines || [])])}>
              <div class="col-bar ${d.value === 0 ? 'zero' : ''}" style=${{ height: `${(d.value / max) * 100}%` }}>
                ${i === peak && d.value > 0 && html`<span class="col-label">${d.value}</span>`}
              </div>
            </div>`)}
        </div>
      </div>
      <div class="cols-x">
        ${data.map((d, i) => html`<span key=${d.date}>${(data.length - 1 - i) % every === 0 ? xLabel(d.date, data.length) : ''}</span>`)}
      </div>
    </div>`;
}
const xLabel = (date, n) => (n <= 7 ? parse(date).toLocaleDateString(undefined, { weekday: 'narrow' }) : String(parse(date).getDate()));

// ---------- ranked horizontal bars (identity colour per row) ----------
export function HBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return html`
    <ul class="hbars">
      ${rows.map((r) => html`
        <li key=${r.id} ...${tipProps(r.name, [{ value: String(r.n), label: r.n === 1 ? 'task' : 'tasks' }])}>
          <span class="hbar-label"><span class="dot" style=${{ background: r.color || 'var(--viz-neutral)' }}></span>${r.name}</span>
          <span class="hbar-track"><span class="hbar" style=${{ width: `${(r.n / max) * 100}%`, background: r.color || 'var(--viz-neutral)' }}></span></span>
          <span class="hbar-value">${r.n}</span>
        </li>`)}
    </ul>`;
}

// ---------- habit cells ----------
export const STATUS_TEXT = {
  full: 'Done', min: 'Bad-day minimum', partial: 'Partly done', miss: 'Missed', clean: 'Clean', slip: 'Slipped',
  off: 'Not scheduled', future: '', null: 'No entry',
};
// frac: share done (0..1) for partial cells; drawn as a fill level, so it reads without colour.
export function Cell({ status, date, name, extra, frac }) {
  const s = status ?? 'none';
  const style = s === 'partial' ? { '--frac': `${Math.round((frac ?? 0.5) * 100)}%` } : null;
  return html`<span class="hcell s-${s}" style=${style} ...${status === 'future' ? {} : tipProps(`${name} · ${shortDate(date)}`, [{ value: STATUS_TEXT[status ?? 'null'], label: extra || '' }])}>
    ${(s === 'miss' || s === 'slip') && html`<i aria-hidden="true">×</i>`}
  </span>`;
}

// Calendar heatmap: weeks as columns, Mon..Sun rows.
export function CalendarHeat({ dates, statusOf, name, extraOf, fracOf }) {
  const first = dates[0];
  const lead = (parse(first).getDay() + 6) % 7; // Monday-based offset
  const cells = [...Array(lead).fill(null), ...dates];
  const weeks = Math.ceil(cells.length / 7);
  return html`
    <div class="calheat" style=${{ '--weeks': weeks }}>
      ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => html`<span class="calheat-day" style=${{ gridRow: i + 1 }}>${d}</span>`)}
      ${cells.map((d, i) => d
        ? html`<span key=${d} style=${{ gridRow: (i % 7) + 1, gridColumn: Math.floor(i / 7) + 2 }}><${Cell} status=${statusOf(d)} date=${d} name=${name} extra=${extraOf?.(d)} frac=${fracOf?.(d)} /></span>`
        : html`<span key=${'pad' + i} style=${{ gridRow: (i % 7) + 1, gridColumn: Math.floor(i / 7) + 2 }}></span>`)}
    </div>`;
}

export function HeatLegend({ avoid = false }) {
  const items = avoid ? [['clean', 'Clean'], ['slip', 'Slipped'], ['none', 'No entry']]
    : [['full', 'Done'], ['min', 'Bad-day min'], ['partial', 'Partly done'], ['miss', 'Missed'], ['none', 'No entry'], ['off', 'Not scheduled']];
  return html`<div class="heat-legend">${items.map(([s, l]) => html`
    <span><span class="hcell s-${s} legend">${(s === 'miss' || s === 'slip') && html`<i>×</i>`}</span>${l}</span>`)}</div>`;
}

// Progress ring (Today header).
export function Ring({ done, total, size = 52 }) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  return html`
    <div class="ring ${total && done >= total ? 'complete' : ''}" style=${{ width: `${size}px`, height: `${size}px` }}
      role="img" aria-label=${`${done} of ${total} done today`}>
      <svg width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`}>
        <circle class="ring-track" cx=${size / 2} cy=${size / 2} r=${r} />
        <circle class="ring-fill" cx=${size / 2} cy=${size / 2} r=${r}
          stroke-dasharray=${c} stroke-dashoffset=${c * (1 - pct)} transform=${`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span class="ring-text">${done}/${total}</span>
    </div>`;
}

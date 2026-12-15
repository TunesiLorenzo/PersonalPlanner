import { html, useState } from '../vendor/preact-htm.js';
import { get, remove, defaultDoc } from '../store.js';
import {
  templates, saveTemplate, setTemplateWeekdays, duplicateTemplate, sortBlocks, BUILTIN_TEMPLATES, today, dayType,
} from '../model.js';
import { Segmented, showToast } from '../ui.js';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const param = () => new URLSearchParams(location.hash.split('?')[1] || '').get('t');

export function TemplatesView() {
  const all = templates();
  const [sel, setSel] = useState(() => param() || dayType(today()));
  const [openBlock, setOpenBlock] = useState(null);
  const tpl = get('templates', sel) || all[0];
  if (!tpl) return html`<p class="empty">No templates.</p>`;
  const id = tpl.id;
  const builtin = BUILTIN_TEMPLATES.includes(id);
  const blocks = tpl.blocks || [];
  const save = (patch) => saveTemplate(id, patch);
  const pick = (v) => { if (v) { setSel(v); setOpenBlock(null); } };

  const setBlock = (i, patch, resort = false) => {
    const next = blocks.map((b, j) => (j === i ? { ...b, ...patch } : b));
    save({ blocks: resort ? sortBlocks(next) : next });
    if (resort) setOpenBlock(sortBlocks(next).indexOf(next[i]));
  };
  const addBlock = () => {
    const last = blocks[blocks.length - 1];
    const start = last?.end || '12:00';
    const [h, m] = start.split(':').map(Number);
    const end = `${String(Math.min(23, h + (m + 30 >= 60 ? 1 : 0))).padStart(2, '0')}:${String((m + 30) % 60).padStart(2, '0')}`;
    const next = sortBlocks([...blocks, { start, end, label: 'New block', note: '' }]);
    save({ blocks: next });
    setOpenBlock(next.findIndex((b) => b.label === 'New block' && b.start === start));
  };
  const delBlock = (i) => { save({ blocks: blocks.filter((_, j) => j !== i) }); setOpenBlock(null); };

  const duplicate = () => { const nid = duplicateTemplate(id); setSel(nid); showToast('New day type created — rename it'); };
  const reset = () => {
    if (!confirm(`Reset "${tpl.name}" to the original template? Your changes to it are lost.`)) return;
    const { id: _i, updatedAt: _u, ...orig } = defaultDoc().templates[id];
    save(orig);
    setOpenBlock(null);
  };
  const del = () => {
    if (!confirm(`Delete the "${tpl.name}" day type? Days that used it fall back to their weekday default.`)) return;
    remove('templates', id);
    setSel(all.find((t) => t.id !== id)?.id);
  };

  return html`
    <header class="page-head"><div><div class="eyebrow"><a href="#/more">More</a> › Day templates</div><h1>${tpl.name}</h1></div></header>

    <${Segmented} value=${id} onChange=${pick} options=${all.map((t) => ({ v: t.id, label: t.short || t.name }))} />

    <section class="card form" key=${'meta-' + id}>
      <div class="row2">
        <label>Name<input value=${tpl.name} onChange=${(e) => e.currentTarget.value.trim() && save({ name: e.currentTarget.value.trim() })} /></label>
        <label>Short label<input value=${tpl.short || ''} maxlength="10" onChange=${(e) => save({ short: e.currentTarget.value.trim() })} /></label>
      </div>
      <div class="row2">
        <label>Start work by<input type="time" value=${tpl.startWork || ''} onChange=${(e) => save({ startWork: e.currentTarget.value })} /></label>
        <label>Stop work at<input type="time" value=${tpl.stopWork || ''} onChange=${(e) => save({ stopWork: e.currentTarget.value })} /></label>
      </div>
      ${tpl.startWork || tpl.stopWork
        ? html`<button class="link-btn small" onClick=${() => save({ startWork: '', stopWork: '' })}>No work on this day type</button>`
        : html`<p class="muted small">No work window — Today will say so.</p>`}
      <label>Use by default on <span class="muted">(each weekday belongs to one day type)</span></label>
      <div class="chips">
        ${WEEK.map((d) => html`<button type="button" class="chip-btn ${(tpl.days || []).includes(d) ? 'on' : ''}"
          onClick=${() => setTemplateWeekdays(id, (tpl.days || []).includes(d) ? tpl.days.filter((x) => x !== d) : [...(tpl.days || []), d])}>${d}</button>`)}
      </div>
      <p class="muted small">Days not claimed here use the default day type from Settings. You can always switch a single day on Today or in Week.</p>
    </section>

    <section class="card">
      <div class="card-head"><h2>Schedule</h2><span class="muted small">tap a block to edit</span></div>
      <ol class="blocks edit">
        ${blocks.map((b, i) => openBlock === i ? html`
          <li class="block-edit" key=${'e' + i}>
            <div class="row2">
              <label>From<input type="time" value=${b.start} onChange=${(e) => setBlock(i, { start: e.currentTarget.value }, true)} /></label>
              <label>To<input type="time" value=${b.end || ''} onChange=${(e) => setBlock(i, { end: e.currentTarget.value })} /></label>
            </div>
            ${b.end && b.start && b.end <= b.start && html`<p class="error-text small">Ends before it starts.</p>`}
            <label>What<input value=${b.label} onChange=${(e) => setBlock(i, { label: e.currentTarget.value })} /></label>
            <label>Note / suggestion<input value=${b.note || ''} placeholder="e.g. read a paper on the train" onChange=${(e) => setBlock(i, { note: e.currentTarget.value })} /></label>
            <div class="form-actions">
              <button class="btn danger-text" onClick=${() => delBlock(i)}>Delete block</button>
              <button class="btn primary" onClick=${() => setOpenBlock(null)}>Done</button>
            </div>
          </li>` : html`
          <li class="block clickable" key=${'v' + i} onClick=${() => setOpenBlock(i)}>
            <span class="block-time">${b.start}${b.end ? '–' + b.end : ''}</span>
            <span class="block-body"><span class="block-label">${b.label}</span>
              ${b.note && html`<span class="muted small">${b.note}</span>`}</span>
          </li>`)}
      </ol>
      <button class="slot-btn" onClick=${addBlock}>+ Add block</button>
    </section>

    <div class="form-actions start">
      <button class="btn" onClick=${duplicate}>Duplicate as new day type</button>
      ${builtin
        ? html`<button class="btn" onClick=${reset}>Reset to original</button>`
        : html`<button class="btn danger-text" onClick=${del}>Delete day type</button>`}
    </div>
  `;
}

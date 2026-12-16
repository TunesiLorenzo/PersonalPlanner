// More → Reminders: phone notifications through ntfy, sent by the Google script.
import { html, useState } from '../vendor/preact-htm.js';
import { getDoc, put } from '../store.js';
import { habits } from '../model.js';
import { getConfig, callAction, syncNow } from '../sync.js';
import { showToast } from '../ui.js';

export const newTopic = () => {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint8Array(20));
  return 'planner-' + [...r].map((x) => abc[x % abc.length]).join('');
};

const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

export function RemindersView() {
  if (getConfig()?.encrypted) return html`
    <header class="page-head"><div><div class="eyebrow">Phone notifications</div><h1>Reminders</h1></div></header>
    <section class="card"><p>Server reminders are unavailable while encrypted sync is enabled. The server cannot read your planner to schedule them.</p></section>`;
  return html`<${ReminderSettings} />`;
}

function ReminderSettings() {
  const s = getDoc().settings;
  const r = s.reminders || {};
  const set = (patch) => put('settings', null, {
    reminders: { ...r, ...patch },
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || s.timeZone || '',
  });
  const enable = (on) => set({ enabled: on, topic: r.topic || newTopic(), click: appUrl() });
  const timed = habits().filter((h) => h.kind !== 'avoid' && !h.builtin && h.time);
  const server = (r.server || 'https://ntfy.sh').replace(/\/+$/, '');
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
  const synced = Boolean(getConfig());

  const run = async (what) => {
    setBusy(what); setResult(null);
    try {
      await syncNow(); // the script reads the synced settings
      if (what === 'test') {
        const d = await callAction('notify-test', { reminders: r });
        setResult({ ok: true, text: d.scheduled ? 'Sent. Check your phone.'
          : 'Sent, but the 5-minute check is not running: run setupReminders in the Apps Script editor.' });
      } else {
        setPreview(await callAction('reminders-preview'));
      }
    } catch (e) { setResult({ ok: false, text: e.message }); }
    setBusy(null);
  };

  return html`
    <header class="page-head"><div><div class="eyebrow">Phone notifications</div><h1>Reminders</h1></div></header>

    <section class="card form">
      <label class="check-label big"><input type="checkbox" name="enabled" checked=${!!r.enabled}
        onChange=${(e) => enable(e.currentTarget.checked)} /> Send reminders to my phone</label>
      <p class="muted small">Your Google script checks every 5 minutes and sends through <a href="https://ntfy.sh" target="_blank" rel="noopener">ntfy</a>, a free notification app.
        ${!synced && html` <strong>Connect sync first</strong> (More → Sync): the script that sends them is the same one.`}</p>
      ${r.enabled && html`
        <ol class="howto">
          <li>Install <strong>ntfy</strong> on your phone (Play Store, F-Droid or App Store).</li>
          <li>Tap <strong>+</strong>, and subscribe to this topic${server !== 'https://ntfy.sh' ? html` on server <code>${server}</code>` : ''}:
            <div class="topic-row"><code class="topic" data-test="topic">${r.topic}</code>
              <button type="button" class="chip-btn" onClick=${() => navigator.clipboard?.writeText(r.topic).then(() => showToast('Copied'), () => showToast('Copy failed: select it by hand'))}>Copy</button></div></li>
          <li>In the Apps Script editor run <strong>setupReminders</strong> once (README → Deploy → 4).</li>
          <li>Press <strong>Send test</strong> below.</li>
        </ol>
        <p class="privacy small"><strong>Privacy:</strong> on ntfy.sh anyone who knows the topic name can read it, so the name is long and random,
          and messages never contain habit names or task titles: only times, counts and neutral text.</p>`}
    </section>

    ${r.enabled && html`
      <section class="card form">
        <div class="card-head"><h2>What to send</h2></div>
        <label class="check-label"><input type="checkbox" name="morning" checked=${r.morning !== false} onChange=${(e) => set({ morning: e.currentTarget.checked })} />
          Morning summary at wake time (${s.wakeTime}): day type and how many tasks, hard deadlines and chores</label>
        <label class="check-label"><input type="checkbox" name="work" checked=${r.work !== false} onChange=${(e) => set({ work: e.currentTarget.checked })} />
          Start and stop of the work window</label>
        <${TimeRow} label="Evening check-in, if something is still unlogged" name="evening" value=${r.evening} onChange=${(v) => set({ evening: v })} />
        <${TimeRow} label="Wind down for bed" name="bedtime" value=${r.bedtime} onChange=${(v) => set({ bedtime: v })} />
        <${TimeRow} label=${`Weekly review (from ${s.reviewDay || 'Sun'} until it's done)`} name="review" value=${r.review} onChange=${(v) => set({ review: v })} />
        <p class="muted small">Empty time = off.</p>
      </section>

      <section class="card">
        <div class="card-head"><h2>Routine items</h2><span class="muted small">at their time, if not yet logged</span></div>
        ${timed.length === 0 ? html`<p class="muted small">Give a routine item a time (Progress → Habits) to get a reminder for it.</p>` : html`
          <ul class="remind-list">
            ${timed.map((h) => html`
              <li>
                <label class="check-label"><input type="checkbox" checked=${!!h.remind} onChange=${(e) => put('habits', h.id, { remind: e.currentTarget.checked })} />
                  <span><strong>${h.time}</strong> ${h.name}</span></label>
                ${h.remind && html`<input class="small-input" placeholder=${`Routine reminder (${h.time})`} value=${h.remindText || ''}
                  aria-label=${`Notification text for ${h.name}`}
                  onChange=${(e) => put('habits', h.id, { remindText: e.currentTarget.value.trim() })} />`}
              </li>`)}
          </ul>
          <p class="muted small">The notification says “Routine reminder (19:00)” unless you write your own text. It shows on the lock screen and passes through ntfy, so keep it neutral.</p>`}
      </section>

      <section class="card">
        <div class="card-head"><h2>Check</h2></div>
        <div class="form-actions start">
          <button class="btn primary" disabled=${!!busy || !synced} onClick=${() => run('test')}>${busy === 'test' ? 'Sending…' : 'Send test'}</button>
          <button class="btn" disabled=${!!busy || !synced} onClick=${() => run('preview')}>${busy === 'preview' ? 'Loading…' : 'Today’s reminders'}</button>
        </div>
        ${result && html`<p class="${result.ok ? 'ok-text' : 'error-text'}" role="status">${result.text}</p>`}
        ${preview && html`
          <ul class="preview-list" data-test="preview">
            ${preview.items.length === 0 && html`<li class="muted small">Nothing left to send today.</li>`}
            ${preview.items.map((m) => html`<li class=${m.sent ? 'sent' : ''}><span class="pv-time">${m.time}</span>
              <span><strong>${m.title}</strong> · ${m.message}</span>${m.sent ? html`<span class="muted small">sent</span>` : ''}</li>`)}
          </ul>
          <p class="muted small">As the script sees it now (${preview.now}). Items already logged are skipped.</p>`}
      </section>

      <details class="card advanced">
        <summary>Advanced</summary>
        <div class="form">
          <label>ntfy server<input name="server" value=${r.server || 'https://ntfy.sh'} onChange=${(e) => set({ server: e.currentTarget.value.trim() || 'https://ntfy.sh' })} /></label>
          <label>Topic<input name="topicInput" value=${r.topic} onChange=${(e) => e.currentTarget.value.trim() && set({ topic: e.currentTarget.value.trim() })} /></label>
          <button type="button" class="btn" onClick=${() => { if (confirm('Make a new topic name? You will need to subscribe to it again on your phone.')) set({ topic: newTopic() }); }}>New random topic</button>
          <p class="muted small">Self-hosted ntfy or a protected topic: put an access token in the script's Script Properties as <code>NTFY_TOKEN</code>.
            Times use this device's time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
        </div>
      </details>`}
  `;
}

function TimeRow({ label, name, value, onChange }) {
  return html`
    <div class="time-row">
      <label class="check-label"><input type="checkbox" checked=${!!value} onChange=${(e) => onChange(e.currentTarget.checked ? (DEFAULTS[name] || '21:00') : '')} /> ${label}</label>
      ${value && html`<input type="time" name=${name} value=${value} onChange=${(e) => onChange(e.currentTarget.value)} />`}
    </div>`;
}
const DEFAULTS = { evening: '21:30', bedtime: '23:00', review: '19:00' };


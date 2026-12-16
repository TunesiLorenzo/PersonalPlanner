import { html, useState } from '../vendor/preact-htm.js';
import { getDoc, put, importDoc, uid } from '../store.js';
import { categories, saveCategories, countTasksInCategory, PALETTE, typeOptions } from '../model.js';
import { Segmented, showToast } from '../ui.js';
import { REVIEW_DAYS } from '../review.js';
import { getConfig, setConfig, testConnection, syncNow, syncStatus, describeStatus, connectEncrypted, isUnlocked } from '../sync.js';

export const APP_VERSION = '0.6.0';

export function SettingsView() {
  const s = getDoc().settings;
  const set = (patch) => put('settings', null, patch);

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(getDoc(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `planner-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importBackup = async (e) => {
    const file = e.currentTarget.files[0];
    if (!file) return;
    try { importDoc(JSON.parse(await file.text())); showToast('Backup merged in'); }
    catch { showToast('That file is not a planner backup'); }
  };

  return html`
    <header class="page-head"><div><div class="eyebrow">More</div><h1>Settings</h1></div></header>

    <${SyncSettings} />

    <section class="card form">
      <div class="row2">
        <label>Wake-time target<input type="time" value=${s.wakeTime} onChange=${(e) => set({ wakeTime: e.currentTarget.value })} /></label>
        <label>Day starts at<input type="time" value=${s.dayStartsAt} onChange=${(e) => set({ dayStartsAt: e.currentTarget.value })} /></label>
      </div>
      <p class="muted small">Before "day starts at", the app still shows the previous day, so late nights don't flip the date.</p>
      <label>Weekly review day <span class="muted">(Today reminds you from then until it's done)</span></label>
      <${Segmented} small value=${s.reviewDay || 'Sun'} onChange=${(v) => v && set({ reviewDay: v })}
        options=${REVIEW_DAYS.map((d) => ({ v: d, label: d }))} />
      <label>Default day type <span class="muted">(for weekdays no template claims)</span></label>
      <${Segmented} small value=${s.defaultDayType} onChange=${(v) => v && set({ defaultDayType: v })}
        options=${typeOptions(true)} />
      <a class="btn" href="#/templates">Edit day templates →</a>
    </section>

    <${CategoryEditor} />

    <section class="card form">
      <div class="card-head"><h2>Routine & habits</h2></div>
      <a class="btn" href="#/habits">Edit routine & habits →</a>
      <a class="btn" href="#/recurring">Chores & bills →</a>
      <a class="btn" href="#/reminders">Phone reminders →${getDoc().settings.reminders?.enabled ? ' (on)' : ''}</a>
    </section>

    <section class="card form">
      <div class="card-head"><h2>Backup</h2></div>
      <div class="form-actions start">
        <button class="btn" onClick=${exportBackup}>Export JSON</button>
        <label class="btn file-btn">Import JSON<input type="file" accept="application/json,.json" onChange=${importBackup} /></label>
      </div>
    </section>

    ${['localhost', '127.0.0.1'].includes(location.hostname) && html`<${LocalServer} />`}

    <p class="muted small center">Planner v${APP_VERSION}</p>
  `;
}

function LocalServer() {
  const [message, setMessage] = useState('');
  const [restarting, setRestarting] = useState(false);
  const restart = async () => {
    setRestarting(true);
    try {
      const response = await fetch('/restart', { method: 'POST', headers: { 'X-Planner-Shutdown': '1' } });
      if (!response.ok) throw new Error();
      setMessage('Restarting local server…');
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        try {
          const status = await fetch('/server-status', { method: 'POST', headers: { 'X-Planner-Shutdown': '1' } });
          if (status.ok) { setMessage('Local server restarted.'); return; }
        } catch { /* Wait for the new process. */ }
      }
      setMessage('Server did not come back. Run the launcher to start it again.');
    } catch { setMessage('Could not restart the local server.'); }
    finally { setRestarting(false); }
  };
  const stop = async () => {
    try {
      const response = await fetch('/shutdown', { method: 'POST', headers: { 'X-Planner-Shutdown': '1' } });
      if (!response.ok) throw new Error();
      setMessage('Server stopped. Run the launcher to start it again.');
    } catch { setMessage('Could not stop the local server.'); }
  };
  return html`<section class="card form">
    <div class="card-head"><h2>Local server</h2></div>
    <p class="muted small">Controls the server on this computer only.</p>
    <button class="btn" onClick=${restart} disabled=${restarting}>Restart server</button>
    <button class="btn" onClick=${stop} disabled=${restarting}>Turn off server</button>
    ${message && html`<p class="muted small" role="status">${message}</p>`}
  </section>`;
}

function CategoryEditor() {
  const cats = categories();
  const [colorFor, setColorFor] = useState(null);
  const update = (id, fn) => saveCategories(cats.map((c) => (c.id === id ? fn(c) : c)));

  const addCat = (e) => {
    e.preventDefault();
    const input = e.currentTarget.elements.name;
    const name = input.value.trim();
    if (!name) return;
    const used = new Set(cats.map((c) => c.color));
    const color = PALETTE.find((p) => !used.has(p)) || PALETTE[cats.length % PALETTE.length];
    saveCategories([...cats, { id: uid(), name, color, subs: [] }]);
    input.value = '';
  };
  const delCat = (c) => {
    const n = countTasksInCategory(c.id);
    if (!confirm(`Delete category "${c.name}"?${n ? ` ${n} open task(s) will become uncategorised.` : ''}`)) return;
    saveCategories(cats.filter((x) => x.id !== c.id));
  };
  const moveCat = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= cats.length) return;
    const next = [...cats];
    [next[i], next[j]] = [next[j], next[i]];
    saveCategories(next);
  };
  const addSub = (c) => (e) => {
    e.preventDefault();
    const input = e.currentTarget.elements.name;
    const name = input.value.trim();
    if (!name) return;
    update(c.id, (x) => ({ ...x, subs: [...x.subs, { id: uid(), name }] }));
    input.value = '';
  };
  const renameSub = (c, s) => {
    const name = prompt('Rename subcategory', s.name);
    if (name && name.trim()) update(c.id, (x) => ({ ...x, subs: x.subs.map((y) => (y.id === s.id ? { ...y, name: name.trim() } : y)) }));
  };
  const delSub = (c, s) => {
    const n = countTasksInCategory(c.id, s.id);
    if (n && !confirm(`Delete "${c.name} · ${s.name}"? ${n} open task(s) keep "${c.name}" only.`)) return;
    update(c.id, (x) => ({ ...x, subs: x.subs.filter((y) => y.id !== s.id) }));
  };

  return html`
    <section class="card">
      <div class="card-head"><h2>Categories</h2><span class="muted small">tap a name to rename</span></div>
      ${cats.map((c, i) => html`
        <div class="cat-edit">
          <div class="cat-edit-head">
            <button class="swatch" style=${{ background: c.color }} aria-label="Change colour" title="Change colour"
              onClick=${() => setColorFor(colorFor === c.id ? null : c.id)}></button>
            <input class="cat-name" value=${c.name} aria-label="Category name"
              onChange=${(e) => e.currentTarget.value.trim() && update(c.id, (x) => ({ ...x, name: e.currentTarget.value.trim() }))} />
            <button class="icon-btn" aria-label="Move up" disabled=${i === 0} onClick=${() => moveCat(i, -1)}>↑</button>
            <button class="icon-btn" aria-label="Delete category" onClick=${() => delCat(c)}>✕</button>
          </div>
          ${colorFor === c.id && html`
            <div class="palette">
              ${PALETTE.map((p) => html`<button class="swatch ${p === c.color ? 'on' : ''}" style=${{ background: p }} aria-label=${p}
                onClick=${() => { update(c.id, (x) => ({ ...x, color: p })); setColorFor(null); }}></button>`)}
            </div>`}
          <div class="chips">
            ${c.subs.map((s) => html`
              <span class="chip-btn sub-edit" style=${{ '--c': c.color }}>
                <button class="bare" onClick=${() => renameSub(c, s)}>${s.name}</button>
                <button class="bare x" aria-label=${'Delete ' + s.name} onClick=${() => delSub(c, s)}>×</button>
              </span>`)}
            <form class="chip-form" onSubmit=${addSub(c)}>
              <input name="name" class="chip-input" placeholder="+ subcategory" enterkeyhint="done" autocomplete="off" />
            </form>
          </div>
        </div>`)}
      <form class="add-row" onSubmit=${addCat}>
        <input name="name" placeholder="New category, e.g. Sport" autocomplete="off" />
        <button class="btn" type="submit">Add</button>
      </form>
    </section>`;
}

function SyncSettings() {
  const cfg = getConfig();
  const st = syncStatus();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const connect = async (e) => {
    e.preventDefault();
    const els = e.currentTarget.elements;
    const next = { url: els.url.value.trim(), key: els.key.value.trim() };
    if (!/^https?:\/\//.test(next.url) || !next.key) { setErr('Paste both the web app URL and the sync key.'); return; }
    setBusy(true); setErr(null);
    try {
      if (els.passphrase.value) await connectEncrypted(next, els.passphrase.value);
      else { await testConnection(next); setConfig(next); await syncNow(); }
      showToast('Connected — syncing');
    } catch (ex) { setErr(ex.message); }
    setBusy(false);
  };
  const enableEncryption = async (e) => {
    e.preventDefault();
    const passphrase = e.currentTarget.elements.passphrase.value;
    if (!cfg.encrypted && passphrase.length < 12) { setErr('Choose a passphrase of at least 12 characters.'); return; }
    if (!cfg.encrypted && passphrase !== e.currentTarget.elements.confirmPassphrase.value) { setErr('Passphrases do not match.'); return; }
    if (!cfg.encrypted && !confirm('Encrypt the synced planner? Server reminders will stop. Old Drive backups may still contain readable data. Keep your passphrase safe; it cannot be recovered.')) return;
    setBusy(true); setErr(null);
    try { await connectEncrypted(cfg, passphrase, !cfg.encrypted); showToast('Encrypted sync connected'); }
    catch (ex) { setErr(ex.message); }
    setBusy(false);
  };
  const disconnect = () => {
    if (!confirm('Stop syncing on this device? Your data stays here and in Google Drive.')) return;
    setConfig(null);
  };

  return html`
    <section class="card form">
      <div class="card-head"><h2>Sync</h2><span class="sync-state ${st.state}">${describeStatus(st)}</span></div>
      ${cfg ? html`
        <p class="muted small">${cfg.encrypted ? 'Encrypted sync. The passphrase stays in this browser session; enter it again in a new session.' : 'Connected to Google Drive. Changes sync automatically in the background.'}</p>
        <div class="form-actions start">
          <button class="btn" onClick=${() => syncNow()} disabled=${st.state === 'syncing'}>Sync now</button>
          <button class="btn danger-text" onClick=${disconnect}>Disconnect this device</button>
        </div>
        ${(!cfg.encrypted || !isUnlocked()) && html`
          <form class="form" onSubmit=${enableEncryption}>
            <label>${cfg.encrypted ? 'Encryption passphrase' : 'New encryption passphrase'}<input name="passphrase" type="password" autocomplete="off" required /></label>
            ${!cfg.encrypted && html`<label>Repeat passphrase<input name="confirmPassphrase" type="password" autocomplete="off" required /></label>
              <p class="muted small">Use at least 12 characters. Server reminders will stop; existing Drive backups may remain readable. A lost passphrase cannot be recovered.</p>`}
            ${err && html`<p class="error-text small">${err}</p>`}
            <button class="btn primary" type="submit" disabled=${busy}>${busy ? 'Working…' : cfg.encrypted ? 'Unlock sync' : 'Enable encryption'}</button>
          </form>`}`
      : html`
        <p class="muted small">Paste the web app URL and sync key from your Google Apps Script (see README → Deploy). Do this once on each device.</p>
        <form class="form" onSubmit=${connect}>
          <label>Web app URL<input name="url" type="url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" /></label>
          <label>Sync key<input name="key" type="password" autocomplete="off" /></label>
          <label>Encryption passphrase <span class="muted">(if already enabled)</span><input name="passphrase" type="password" autocomplete="off" /></label>
          ${err && html`<p class="error-text small">${err}</p>`}
          <div class="form-actions start"><button class="btn primary" type="submit" disabled=${busy}>${busy ? 'Connecting…' : 'Connect'}</button></div>
        </form>`}
    </section>`;
}

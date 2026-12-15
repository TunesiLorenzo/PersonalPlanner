import { html } from '../vendor/preact-htm.js';
import { getDoc, put, importDoc } from '../store.js';
import { Segmented, showToast } from '../ui.js';

export const APP_VERSION = '0.1.0';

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

    <section class="card form">
      <div class="row2">
        <label>Wake-time target<input type="time" value=${s.wakeTime} onChange=${(e) => set({ wakeTime: e.currentTarget.value })} /></label>
        <label>Day starts at<input type="time" value=${s.dayStartsAt} onChange=${(e) => set({ dayStartsAt: e.currentTarget.value })} /></label>
      </div>
      <p class="muted small">Before "day starts at", the app still shows the previous day, so late nights don't flip the date.</p>
      <label>Default day type</label>
      <${Segmented} small value=${s.defaultDayType} onChange=${(v) => v && set({ defaultDayType: v })}
        options=${[{ v: 'uni', label: 'University' }, { v: 'home', label: 'Home' }]} />
      <label>Tags (comma separated)
        <input value=${(s.tags || []).join(', ')}
          onChange=${(e) => set({ tags: e.currentTarget.value.split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean) })} />
      </label>
    </section>

    <section class="card form">
      <div class="card-head"><h2>Backup</h2></div>
      <div class="form-actions start">
        <button class="btn" onClick=${exportBackup}>Export JSON</button>
        <label class="btn file-btn">Import JSON<input type="file" accept="application/json,.json" onChange=${importBackup} /></label>
      </div>
    </section>

    <p class="muted small center">Planner v${APP_VERSION}</p>
  `;
}

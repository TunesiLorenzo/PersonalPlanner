# Planner

A personal routine & task planner. It's an installable web app (PWA) for phone and PC that works offline. It will sync through Google Drive (step 2) and send reminders through ntfy (step 7).

**Build status**

| Step | Feature | Status |
|---|---|---|
| 1 | App shell, offline, Today view, task inbox, week planning | ✅ done |
| 2 | Google Drive sync (Apps Script) + GitHub Pages deploy | ⏳ next |
| 3 | Editable day templates | — |
| 4 | Recurring needs | — |
| 5 | Habits & streaks | — |
| 6 | Weekly review | — |
| 7 | ntfy reminders | — |

The backlog of parked features is in [BACKLOG.md](BACKLOG.md).

## Run locally

You only need Python. There is no build step and nothing to install.

```bash
python -m http.server 8000
```

Open http://localhost:8000. Data is stored in your browser (`localStorage`).

Tips:
- Use your browser's device toolbar (F12 → phone icon) to see the mobile layout.
- The service worker serves files from its cache and refreshes them in the background. When you edit code, reload twice, or tick **Application → Service workers → Update on reload** in DevTools.
- Press **n** anywhere to add a task.

## How it works

- **No build step.** The code is plain ES modules in `js/`. The UI uses [Preact](https://preactjs.com) with `htm` templates, kept as one file in `js/vendor/preact-htm.js` (htm 3.1.1, `preact/standalone`).
- **Local-first.** The whole planner is one JSON document, saved in `localStorage` on each device. Every record has an `updatedAt` timestamp. Deletes are kept as markers (`deleted: true`) so they reach the other device. Merging two copies keeps the newer version of each record ([js/store.js](js/store.js)).
- **Offline.** [sw.js](sw.js) caches the app's files. If you add a new JS file, add it to `SHELL` in `sw.js`.
- **The day starts at 04:00** (configurable), so at 01:30 the app still shows the previous day.

### Data model

```
settings   { wakeTime, dayStartsAt, defaultDayType, tags[] }
templates  { uni|home: { name, startWork, stopWork, blocks:[{start,end,label,note}] } }
days       { "YYYY-MM-DD": { type, top3:[taskId], mustDo, startBy, stopAt } }   only fields you changed; the rest comes from the template
tasks      { id: { title, tag, due, firstStep, when: "inbox"|"week"|"YYYY-MM-DD", done, doneAt, createdAt } }
recurring  { id: { title, rule, anchor, lastDone } }                             step 4
habits     { id: { name, minimum, auto?, order } }    defaults: wake, move, phone, top3
habitLog   { "YYYY-MM-DD|habitId": { status: "full"|"min"|"miss" } }
weeks      { "YYYY-Www": { uniDays:["Tue","Thu"], priorities[], reviewedAt } }      step 6
```

The Today view's wake and movement check-ins write to `habitLog`. "Top 3 done" is calculated: all three done counts as `full`, and the must-do done counts as `min` (the bad-day version).

### Quick-add

Tap **+** (or press **n**), type, then press Enter. Writing `#tag` anywhere in the text sets the tag, for example `Email Anna about the draft #admin`. New tasks go to the inbox unless you pick Today or This week.

## Deploy

*(Written in step 2: GitHub Pages + the Google Apps Script sync backend.)*

## Regenerate icons

```bash
python tools/make_icons.py
```

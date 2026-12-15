# Planner

A personal routine & task planner. It's an installable web app (PWA) for phone and PC that works offline. It will sync through Google Drive (step 2) and send reminders through ntfy (step 7).

**Build status**

| Step | Feature | Status |
|---|---|---|
| 1 | App shell, offline, Today view, task inbox, week planning | ✅ done |
| 1b | Categories + subcategories with colours, hard/flexible deadlines, "All open" view, editable routine, cut-back habits | ✅ done |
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
settings   { wakeTime, dayStartsAt, defaultDayType,
             categories: [{ id, name, color, subs: [{ id, name }] }] }
templates  { uni|home: { name, startWork, stopWork, blocks:[{start,end,label,note}] } }
days       { "YYYY-MM-DD": { type, top3:[taskId], mustDo, startBy, stopAt } }   only fields you changed; the rest comes from the template
tasks      { id: { title, category, sub, firstStep, when: "inbox"|"week"|"YYYY-MM-DD",
                   due, dueKind: "hard"|"flex", postponed, done, doneAt, createdAt } }
recurring  { id: { title, rule, anchor, lastDone } }                             step 4
habits     { id: { name, kind: "build"|"avoid", order, archived, showOnToday,
                   build: slot: "morning"|"daytime"|"evening", time, days:["Mon",…], dayTypes:["uni"|"home"], minimum
                   avoid: countable, unit
                   builtin?: "wake"|"top3" } }
habitLog   { "YYYY-MM-DD|habitId": { status: "full"|"min"|"miss" | "clean"|"slip", count? } }
weeks      { "YYYY-Www": { uniDays:["Tue","Thu"], priorities[], reviewedAt } }      step 6
```

`schema` is 2. Data saved by step 1 (flat tags, hard-coded habits) is upgraded automatically when it loads (`migrate()` in [js/store.js](js/store.js)).

### Categories
Categories have two levels, for example *Work → Writing / Research*, *Hobby → Cosplay*, *Chore → Home / Errands*. You edit them in **More → Categories**:
- tap a name to rename it
- tap the colour dot to pick a colour
- **×** deletes
- type in "+ subcategory" and press Enter to add one

Tasks store category ids, so renaming a category doesn't affect its tasks.

### Deadlines
- **Hard** deadlines turn red when they're overdue or due today. They show up on Today from 3 days before.
- **Flexible** deadlines turn amber when they slip. They get **Postpone** buttons (tomorrow, weekend, next week, or a chosen day), and the app counts how many times you postponed.

### Routine & habits (Habits tab)
- **Routine items** are things to do. Each has a time of day, an optional time, which weekdays, University and/or Home days, and a bad-day minimum that still counts. Today shows them grouped as Morning / During the day / Evening.
- **Cutting back** habits are marked Clean or Slipped each day, optionally with an amount. The app shows days since the last slip and clean days in the last 30. Untick "Show on Today" to keep a habit private to the Habits tab.
- **Built-in items:** *Wake on time* uses the wake target from Settings. *Top 3 done* is calculated: all three done counts as done, and the must-do done counts as the bad-day minimum.

### Quick-add

Tap **+** (or press **n**), type, then press Enter. You can set the category by typing it into the text, as either a subcategory (`#writing`) or a category and subcategory (`#work/writing`). For example, `Draft intro #writing` files the task under Work · Writing. Unknown `#words` stay in the title. You can also tap the category chips. New tasks go to the inbox unless you pick Today, Weekend or This week. "+ deadline, first step" adds a due date and a hard/flexible setting.

## Deploy

*(Written in step 2: GitHub Pages + the Google Apps Script sync backend.)*

## Regenerate icons

```bash
python tools/make_icons.py
```

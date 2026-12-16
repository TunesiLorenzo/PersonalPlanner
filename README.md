# Planner

A personal routine & task planner. It's an installable web app (PWA) for phone and PC that works offline. It will sync through Google Drive (step 2) and send reminders through ntfy (step 7).

**Build status**

| Step | Feature | Status |
|---|---|---|
| 1 | App shell, offline, Today view, task inbox, week planning | ✅ done |
| 1b | Categories + subcategories with colours, hard/flexible deadlines, "All open" view, editable routine, cut-back habits | ✅ done |
| 2 | Google Drive sync (Apps Script) + GitHub Pages deploy | ✅ done |
| 2b | Progress tab: done log, habit/task charts, streaks, never-miss-twice; livelier UI | ✅ done |
| 3 | Editable day templates + custom day types (Rest day default for weekends) | ✅ done |
| 4 | Recurring needs (chores & bills); routine items done several times a day, partial completion, optional bad-day minimum | ✅ done |
| 5 | Habits & streaks | mostly done in 2b (streaks, never-miss-twice) |
| 6 | Weekly review: look back, clear the inbox, plan the days, weekly priorities | ✅ done |
| 7 | Phone reminders via ntfy, sent by the Apps Script every 5 minutes | ✅ done |

The backlog of parked features is in [BACKLOG.md](BACKLOG.md).

## Run locally

You only need Python. There is no build step and nothing to install.

On Windows, double-click `start-planner.bat` to start the server and open the planner. Use **More → Restart server** to restart it, or **More → Turn off server** to stop it. These controls are available on the local site only; GitHub Pages does not use this server.

```bash
python tools/dev_server.py        # http://localhost:8000
```

The dev server serves the app and also includes a **fake sync backend** that behaves like the Google Apps Script. To try sync on your PC without Google, go to More → Sync and enter the URL `http://localhost:8000/mock-sync` with the key `dev`. The fake backend saves its data to `tools/.mock-sync.json`, which git ignores. (`python -m http.server 8000` also works if you don't need sync.)

Tips:
- Use your browser's device toolbar (F12 → phone icon) to see the mobile layout.
- The service worker serves files from its cache and refreshes them in the background. When you edit code, reload twice, or tick **Application → Service workers → Update on reload** in DevTools.
- Press **n** anywhere to add a task.

### Tests

Start `python tools/dev_server.py 8765`, then open each page in a browser. Results appear on the page.

| Page | What it checks |
|---|---|
| http://127.0.0.1:8765/tests/smoke.html | UI flows: quick-add, categories, deadlines, habits, settings, migration |
| http://127.0.0.1:8765/tests/templates.html | Template editor, weekday defaults, custom day types, fallbacks |
| http://127.0.0.1:8765/tests/routine.html | Counted routine items, Partly, no bad-day minimum, partial in streaks/charts, habit editor |
| http://127.0.0.1:8765/tests/recurring.html | Repeat rules (every N days, weekdays, monthly incl. short months), snooze, Today/Week/Log, editor, sync merge |
| http://127.0.0.1:8765/tests/review.html | Which week is planned, when the review is due, look-back numbers, the 5-step walk-through, priorities on Today/Week |
| http://127.0.0.1:8765/tests/progress.html | Streak maths, Overview charts, Log search/undo, Today ring + celebrations, colour migration |
| http://127.0.0.1:8765/tests/reload.html | Data survives a reload |
| http://127.0.0.1:8765/tests/apps-script.html | The real `apps-script/Code.gs` against fake Google services: sync, backups, and reminders (timing, logical day, de-duplication, retries, privacy, parity with the app's rules) |
| http://127.0.0.1:8765/tests/reminders.html | Reminders page, topic generation, routine-item toggles; default records reaching the server |
| http://127.0.0.1:8765/tests/sync.html | Two simulated devices syncing, conflicts, offline recovery |

The tests wipe the planner data in the browser they run in. That's why they refuse to run anywhere except localhost or 127.0.0.1.

## How it works

- **No build step.** The code is plain ES modules in `js/`. The UI uses [Preact](https://preactjs.com) with `htm` templates, kept as one file in `js/vendor/preact-htm.js` (htm 3.1.1, `preact/standalone`).
- **Local-first.** The whole planner is one JSON document, saved in `localStorage` on each device. Every record has an `updatedAt` timestamp. Deletes are kept as markers (`deleted: true`) so they reach the other device. Merging two copies keeps the newer version of each record ([js/store.js](js/store.js)).
- **Offline.** [sw.js](sw.js) caches the app's files. If you add a new JS file, add it to `SHELL` in `sw.js`.
- **The day starts at 04:00** (configurable), so at 01:30 the app still shows the previous day.

### Data model

```
settings   { wakeTime, dayStartsAt, defaultDayType, reviewDay: "Fri"|"Sat"|"Sun"|"Mon", timeZone,
             reminders: { enabled, server, topic, click, morning, work, evening, bedtime, review },
             categories: [{ id, name, color, subs: [{ id, name }] }] }
templates  { uni|home|rest|<id>: { name, short, order, days:["Sat",…], startWork, stopWork, blocks:[{start,end,label,note}] } }
days       { "YYYY-MM-DD": { type, top3:[taskId], mustDo, startBy, stopAt } }   only fields you changed; the rest comes from the template
tasks      { id: { title, category, sub, firstStep, when: "inbox"|"week"|"YYYY-MM-DD",
                   due, dueKind: "hard"|"flex", postponed, done, doneAt, createdAt } }
recurring  { id: { title, category, sub, note, order, start, lastDone, history:[dates], snoozeUntil,
                   rule: { every:"days", n } | { every:"week", weekdays:["Sat"] } | { every:"month", monthDay } } }
habits     { id: { name, kind: "build"|"avoid", order, archived, showOnToday,
                   build: slot: "morning"|"daytime"|"evening", time, days:["Mon",…], dayTypes:[templateId], minimum,
                          target (times a day), minCount, noMin, partial, remind, remindText
                   avoid: countable, unit
                   builtin?: "wake"|"top3" } }
habitLog   { "YYYY-MM-DD|habitId": { status: "full"|"min"|"partial"|"miss" | "clean"|"slip", count? } }
weeks      { "YYYY-Www": { priorities:[{ id, text, taskId?, done }], good, hard, reviewedAt } }
             (older data may hold uniDays:["Tue",…]; still honoured)
```

`schema` is 3. Older data (step 1 flat tags and hard-coded habits; step 1b pastel colours) is upgraded automatically when it loads (`migrate()` in [js/store.js](js/store.js)).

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
- **Built-in items:** *Wake on time* uses the wake target from Settings. *Top 3 done* is calculated: all three done counts as done, and the must-do done counts as the bad-day minimum (or as *partly done* if you switch its minimum off).
- **Times per day.** Set an item to more than 1× a day (e.g. *Glass of water ×8*) and Today shows a tap counter with dots instead of buttons. Reaching the target = done; reaching the bad-day minimum count (default half, amber ring on its dot) = bad-day minimum; anything less = partly done. **Missed** resets the day to 0.
- **Partly done.** For 1× items you can tick *Allow "Partly"* to get a fourth button. A partly-done day keeps the streak alive but doesn't add a day to it, and counts as half in the "kept" percentages. In charts it is drawn as a half-filled cell (or filled to the share done for counted items).
- **No bad-day minimum.** Untick *Has a bad-day minimum* for items where a smaller version makes no sense: the *Bad-day min* button and text disappear.

### Chores & bills (Week → Chores & bills, or More)
Recurring needs: chores, errands and bills that come back. Each has a rule:
- **Every N days**, counted from when you last did it (laundry every 5 days)
- **Weekdays** (groceries every Sat; several days allowed)
- **Monthly** on a day (rent on the 1st; the 31st means the last day in shorter months)

Due and overdue ones show on **Today** in *Chores & bills*. Tick one and the next date is worked out; it stays on Today ticked, so you can undo a mis-tap. **Tmrw** pushes it to tomorrow without doing it. **Week** lists everything due until Sunday, and the **Log** shows chores done each day (↻) with Undo. In the editor you can set *Last done* to start the schedule from a past date. Three examples (Groceries, Laundry, Rent) are there to edit or delete.

### Day templates (More → Day templates)
Each **day type** is a template with:
- a name and a short label
- a work window (start / stop), which can be empty, meaning no work that day
- the weekdays it applies to by default
- a schedule of blocks: tap a block to edit its time, label and suggestion note; blocks re-sort by time

There are three built-in day types: **University**, **Home**, and **Rest**. Rest is the default for Sat and Sun and has no work window. You can reset the built-in ones. **Duplicate** creates a new day type, for example *Conference day*, which you can delete later.

**Which template a day uses:** the type you picked for that day (on Today or in Week), then the weekly review's university days, then the weekday default, then the default in Settings. If a type is deleted, any days using it fall back to the next rule.

### Weekly review (Week → Week priorities, or the banner on Today)
About ten minutes, five steps:
1. **Look back** at the 7 days before the planned week: tasks done (vs the week before), must-do days, chores, how often each routine item was kept, cut-back clean/slip counts, where the done tasks went. Two optional notes: *what went well*, *what got in the way*.
2. **Clear the inbox:** give each inbox task (and anything that slipped past its day) a place: today / Monday, this week, a day, *Keep* in the inbox for later, or ✕.
3. **Plan the days:** pick Uni / Home / Rest (or your own types) for each day; each row shows the work window, planned tasks, hard deadlines and chores due.
4. **Priorities:** up to three for the week. Type them, or tap a suggestion (hard deadlines first, then this week's tasks). A priority made from a task is ticked when the task is done.
5. **Done:** a summary and *Finish review*.

From Friday on, the review plans **next** week; Monday to Thursday it plans the current one. Today shows a reminder from your review day (More → Settings, default Sunday) until Wednesday of the planned week, or until you finish. The priorities then show on Today and at the top of Week.

### Progress tab
- **Overview:**
  - a range filter (7 / 30 / 90 days) that applies to everything on the page
  - stat tiles: tasks done compared with the previous period, must-do hit rate, best current streak, and routine kept %
  - tasks done per day, with a dashed average line
  - tasks done by category
  - a matrix of every habit over the last 14 days. Tap a habit to see its streaks, a calendar heatmap, and amounts for countable habits.

  Every chart has a **Table** toggle that shows the same numbers as text, plus hover/focus tooltips.
- **Log:** a timeline of your days. Each day shows the tasks you finished, with times, plus all habit entries. Tap a day to fix a forgotten habit entry or undo a task. Search and the category filter look through your whole history. A task finished at 01:30 counts for the previous day.
- **Habits:** the routine and cut-back editor.

**Streaks** count your bad-day minimum. Days a habit isn't scheduled are skipped. If today isn't logged yet, the streak doesn't break. **Never miss twice:** when you missed a routine item yesterday, Today shows a banner with its bad-day minimum.

**Chart colours** come from a palette validated for colour-blind readers against the app's dark card colour. That's why categories now use the stronger colours. Old pastel category colours are remapped automatically when your data loads. Habit cells use a one-hue blue scale (bad-day minimum dimmer, fully done brighter). Missed and slipped days also show a × so they never depend on colour alone.

**Feedback:**
- the progress ring in the Today header
- particle bursts and a phone vibration when you finish a must-do, the top 3, a habit, or the whole day
- encouraging toasts
- page and card entrance animations

All motion switches off if your device asks for reduced motion.

### Quick-add

Tap **+** (or press **n**), type, then press Enter. You can set the category by typing it into the text, as either a subcategory (`#writing`) or a category and subcategory (`#work/writing`). For example, `Draft intro #writing` files the task under Work · Writing. Unknown `#words` stay in the title. You can also tap the category chips. New tasks go to the inbox unless you pick Today, Weekend or This week. "+ deadline, first step" adds a due date and a hard/flexible setting.

## Deploy

The setup has four parts:
1. **The app** is static files served by GitHub Pages.
2. **The sync backend** is a Google Apps Script that keeps your data in one JSON file in your Google Drive.
3. **Each device** connects once, using the script's URL and a secret key.
4. **Phone reminders** (optional): the same script sends notifications through ntfy.

Neither the URL nor the key is ever stored in the repo. Each device keeps them in its own browser storage.

### 1. Publish the app on GitHub Pages

1. Push `main` to GitHub: `git push -u origin main`.
2. On github.com, open the repo and go to **Settings → Pages**. Under **Build and deployment**, set Source to *Deploy from a branch*, Branch to `main`, and folder to `/ (root)`. Click **Save**.
3. Wait about a minute. The app will be live at **https://tunesilorenzo.github.io/PersonalPlanner/**.

On a free GitHub plan, Pages only works for **public** repos. That's fine here, because the repo contains no personal data and no secrets.

Every later `git push` redeploys the app automatically. Already-installed apps pick up the new version the second time they're opened after a push.

### 2. Create the sync backend (Google Apps Script)

1. Go to https://script.google.com and click **New project**. Rename it (top left) to *Planner sync*.
2. Delete the sample code in `Code.gs` and paste in the full contents of [apps-script/Code.gs](apps-script/Code.gs). Save with Ctrl+S.
3. In the toolbar's function dropdown, pick **`setup`** and click **Run**.
   - Google asks for permission. Click **Review permissions** and choose your account.
   - It warns that *"Google hasn't verified this app"*. That's expected, because it's your own script. Click **Advanced → Go to Planner sync (unsafe) → Allow**.
   - The permission it asks for is access to your Drive. The script only touches the `Planner` folder it creates.
4. The **Execution log** at the bottom shows two lines: the link to the data file, and your **sync key**. Copy the key and keep it private, like a password.
5. Click **Deploy → New deployment**. Click the gear next to *Select type* and choose **Web app**. Set:
   - Description: `v1`
   - Execute as: **Me**
   - Who has access: **Anyone**

   "Anyone" is needed because the app calls the script without a Google login. The sync key is what keeps strangers out.
6. Click **Deploy**, then copy the **Web app URL**. It ends in `/exec`.
7. Optional check: open that URL in a browser. You should see `{"ok":true,"app":"planner-sync",...}`.

**If you change `Code.gs` later,** go to **Deploy → Manage deployments**, click ✏️, set Version to **New version**, and click **Deploy**. This keeps the same URL. Don't create a new deployment, because that gives you a new URL.

**If the key leaks,** run `rotateKey` in the editor and reconnect each device with the new key.

### 3. Connect each device

1. Open the app (on your phone, use the GitHub Pages URL).
2. Go to **More → Sync**, paste the web app URL and the sync key, and tap **Connect**.
3. Install it to your home screen:
   - **Android (Chrome):** ⋮ menu → *Install app* (or *Add to Home screen*)
   - **iPhone (Safari):** Share → *Add to Home Screen*. The app must be added from Safari.
   - **Desktop (Chrome/Edge):** the install icon at the right of the address bar

   On iPhone, the installed app has **separate storage** from Safari, so connect sync again from inside the installed app.

The Today header shows the sync state: *Synced just now*, *Offline — changes saved on this device*, or *Sync problem: …*. Tap it to open the settings.

### Encrypt the synced planner

1. Update and redeploy the full `apps-script/Code.gs` using **Manage deployments → Edit → New version → Deploy**. Publish the updated app to GitHub Pages and open the new version on each device. Do not remove your existing Drive data or backups.
2. On a connected device, open **More → Sync**, enter and repeat a strong passphrase of at least 12 characters, then select **Enable encryption**. The app merges the current server and device data before uploading an encrypted snapshot. A revision check prevents concurrent updates from being overwritten.
3. On every other device, open the updated app and enter the same passphrase in **More → Sync**. A new connection also needs the existing web app URL and sync key. An already-connected device may show **Enable encryption** until it has reconnected; use the same passphrase there.
4. The passphrase is kept in session storage for the current browser session. When a new session starts, unlock sync again under **More → Sync**. Changes made while locked stay on the device until it syncs.

The synced snapshot uses AES-256-GCM and a key derived from the passphrase with PBKDF2-SHA-256 (600,000 iterations), with a new random salt and IV for each write. The passphrase is never sent to the server. Keep it safe: there is no recovery if it is lost. The sync key is still required and should remain private.

The local browser data and exported JSON backups are not encrypted by this feature. Existing Drive backups created before migration may still contain plaintext; review them in the Planner folder and remove them only after verifying your encrypted data and retaining any backup you need. Google Apps Script reminders cannot read encrypted data and therefore stop working after migration. The public website's code must remain trustworthy: someone who can change it could read your passphrase when entered.

Encrypted sync requires the updated app and backend. Older clients are rejected by the updated server after migration. While a device is locked, background sync is paused; encrypted changes are sent when it is unlocked and online.

### 4. Phone reminders (ntfy)

These server-generated reminders are unavailable with encrypted sync because the script cannot read the encrypted planner.

The script checks every 5 minutes what is due and sends it to the free [ntfy](https://ntfy.sh) app on your phone. It works even when the planner is closed.

1. **Update the script** if you set it up before step 7: paste the new [apps-script/Code.gs](apps-script/Code.gs) over the old one and save.
2. In the function dropdown pick **`setupReminders`** and click **Run**. Google asks for two new permissions: *connect to an external service* (to send to ntfy) and *run when you're not present* (the 5-minute timer). Allow both.
3. **Deploy → Manage deployments → ✏️ → Version: New version → Deploy** (same URL as before).
4. In the app: **More → Phone reminders**, tick *Send reminders to my phone*. A random topic name appears.
5. On the phone: install **ntfy** (Play Store / F-Droid / App Store), tap **+**, paste the topic name, subscribe. On Android, allow ntfy to run in the background (battery settings) so messages arrive on time.
6. Back in the app press **Send test**. *Today's reminders* shows what the script will send today and what it already sent.

What it sends (all optional, times editable):

| Reminder | When | Example |
|---|---|---|
| Morning summary | wake time | *Home day · 3 tasks planned · 1 hard deadline due · 1 chore/bill due. Pick your must-do.* |
| Work start / stop | the day's work window (not on Rest days) | *Work is over — Stop here and close the laptop.* |
| Routine items you pick | the item's time, if not logged yet | *Routine reminder (19:00)*, or your own neutral text |
| Evening check-in | 21:30, if something is unlogged | *4 items to log for today.* |
| Wind down | 23:00 | *Time to wind down. Screens off soon.* |
| Weekly review | 19:00, from the review day until done | *Ten minutes to look back and plan the week.* |

**Privacy:** on ntfy.sh, anyone who knows a topic name can read it. The app makes a long random name (*Advanced → New random topic* replaces it), and messages never contain habit names or task titles, only counts and neutral text. For more privacy, use a self-hosted ntfy server or a protected topic: set the server under *Advanced*, and put the access token in the script's **Project Settings → Script Properties** as `NTFY_TOKEN`.

Notes: a reminder goes out on the first check after its time (within 15 minutes; if the script was down longer it is skipped rather than sent late), each one at most once a day. Times follow the time zone of the device that last saved the reminder settings. To stop everything run `stopReminders`.

### How sync works

- Every change is saved on the device first, so the app works fully offline.
- About 1.5 seconds after you change something, the device sends just the changed records. The script merges them into the Drive file while holding a lock, then returns the merged file.
- Each device also syncs when the app opens, when it comes back online, and every 5 minutes while it's open. When the app is hidden or closed, it makes a last attempt to send anything unsynced.
- **Conflicts:** if both devices edit the **same** record before syncing, the later edit wins. Edits to different records are always kept.
- Records you never changed (built-in templates, routine items, example chores) are sent once, unchanged, the first time the server doesn't have them, so the script sees the same data as the app. Any real edit still wins over them.
- **Backups:** before the first write of each day, the script saves a dated copy (`planner-backup-YYYY-MM-DD.json`) in the `Planner` Drive folder and keeps the last 14. To restore one, download it, then use **More → Backup → Import JSON**. You can also export your own backups from the same place.

## Regenerate icons

```bash
python tools/make_icons.py
```

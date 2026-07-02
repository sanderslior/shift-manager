# Office Shift Manager

A simple local web app for assigning and tracking office shifts across your team.

## Shifts

- Watching main screen
- Watching side screen
- Manning the barista bar
- Writing things down in meetings

## Workers (pre-loaded)

Dan, Dave, Bob, Linda, Amy, Charles, Christian, David

## Features

- **Live Board** — see who is on each shift right now
- **Schedule** — view, edit, and delete shifts for any day
- **Assign** — pick a worker, shift, date, start time, and duration (2–4 hours)
- **Fairness** — track total hours per person and per shift type
- **Manage** — add, rename, or remove workers and shift types

All data is saved in your browser's local storage.

## Run locally

Open `index.html` in your browser, or start a simple server:

```bash
cd office-shift-manager
python3 -m http.server 8080
```

Then visit http://localhost:8080

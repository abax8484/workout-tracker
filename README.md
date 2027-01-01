# Workout Tracker

A free workout log for iPhone that installs from Safari, works offline, and keeps all your data on your phone. No account, no ads and no tracking.

It's a personal project, designed for one person's training and shared as is.

## Features

- **Fast logging:** sets, reps and weight in pounds, with last time's numbers beside today's. Supersets, drop sets and a rest timer are built in.
- **Programs and routines:** import a multi-week program, or build your own routines from 92 built-in exercises and any you add.
- **Weight suggestions:** a starting weight for most exercises, with an explanation of where it came from.
- **Progress:** charts, personal records, weekly streaks and workout history you can edit.
- **Strength Score:** a 0 to 100 estimate of how strong you are for your body weight, with milestones for each main lift.
- **Made for the gym:** large buttons, light and dark modes, and four accent colors.

## Install it on an iPhone

1. Open the app's GitHub Pages address in Safari. It looks like `https://USERNAME.github.io/workout-tracker/`.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Always open it from the Home Screen icon. Safari keeps a separate set of data.

When a new version is published, the app shows **An update is ready**. Updating keeps your saved workouts.

## Your data

Everything you log is stored on your phone and never sent anywhere. That also means **deleting the app can delete your workouts**, so back up regularly:

- **Back up:** tap **Back up now** after a workout, or go to **Settings → Export backup**.
- **Restore:** go to **Settings → Import backup**.

## Add a program

The app imports programs as JSON files. It doesn't read PDFs itself. Go to **Programs → Add program** and copy the instructions there into an AI assistant such as Claude, along with your PDF. Check the result before you save it.

No programs are included here. Please don't upload programs you've bought to a public repository.

## Run it on a computer

There's nothing to install or build. Download the files, open a terminal in their folder, and run:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## How it's made

Plain HTML, CSS and JavaScript, with no frameworks or outside services.

| File | What it does |
|---|---|
| `index.html`, `style.css` | Page and design |
| `js/app.js` | Screens and buttons |
| `js/logic.js` | Calculations, and checks on imported files |
| `js/score.js` | Strength Score |
| `js/weights.js` | Weight suggestions |
| `js/data.js` | Built-in exercises |
| `js/db.js` | Saving and loading, using the browser's IndexedDB storage |
| `sw.js` | Offline use and updates |

Versions look like `12.8`. The second number goes up with every change, and the first goes up with the first change after an upload to GitHub. To publish a change, set a new `VERSION` in `sw.js`. Otherwise, installed phones won't get it.

## Where the numbers come from

- **Strength Score:** the DOTS powerlifting formula and USA Powerlifting's 2023 age table. The 0 to 100 scale is this app's own.
- **Weight suggestions:** your own logged sets first, then estimates based on averages from [Strength Level](https://strengthlevel.com).

These are estimates, not coaching or medical advice. Start light and use your own judgment.

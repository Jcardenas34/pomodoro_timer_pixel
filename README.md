# Pixel Pomodoro

**An 8-bit pomodoro timer that remembers your tasks, picks the next one, and shows where your time went.**

A split-flap countdown like an old railway board sits over a hand-coded pixel-art city. A little pixel person walks around, and the weather falls around him. Eleven scenes, from Mt Fuji to Mexico City.

![Windows](https://img.shields.io/badge/Windows-desktop%20%2B%20.exe-0078D6?logo=windows&logoColor=white)
![Android](https://img.shields.io/badge/Android-APK-3DDC84?logo=android&logoColor=white)
![Browser](https://img.shields.io/badge/Browser-dev%20mode-FF7139?logo=googlechrome&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Vite-3178C6?logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

![Pixel Pomodoro cycling through Mt Fuji, London, Uppsala and Paris while the flip clock counts down](docs/screenshots/hero.gif)

## 📱 Also on your phone

Pixel Pomodoro runs on **Android** too: the same scenes, clock and sprite in a full-screen app. Your tasks, settings and history stay on the device, and a notification plays the 8-bit chime when a phase ends, even if the phone is locked.

**[⬇ Download the APK](https://github.com/Jcardenas34/pomodoro_timer_pixel/releases/latest)** · [install steps](#android)

<p align="center">
  <img src="docs/screenshots/phone.png" alt="Pixel Pomodoro on an Android phone in landscape, showing the Los Angeles scene with the tap controls" width="720">
</p>

## Features

- **Split-flap clock.** Each digit flips like a railway departure board.
- **Eleven pixel-art scenes**, all generated in code (Python + Pillow), each with its own weather: cherry petals, rain with splashes, snow, fountain mist, fireflies, jacaranda petals, autumn leaves, twinkling Christmas lights.
- **A walking sprite** with four hairstyles, a Santa hat and a mustache toggle, built from a role-coded walk-cycle template.
- **Picture-frame border.** Pick its color and width.
- **Quick capture.** Type a task in one line, such as `Fix resume !high fri 2p #jobs`. Only the name is required. On Android you can also add one from the home screen widget, from a long-press on the app icon, or by sharing text from another app.
- **One suggested task.** The app picks what to do now and says why, such as "Due tomorrow, fits your 30 minutes". It uses fixed rules on your device, with no AI service.
- **Time per project.** See your focus time by day, week and month, correct a session, or add one you forgot to time.
- **Yours alone.** No account and no cloud. Back up to a file you choose, or export your history as CSV.
- **Android home screen widget.** See the suggested task, and start, pause and skip without opening the app.
- **Preset timers.** Click the box between Start and Reset to switch from Focus to Work (30 min), Coffee (7 min) or a timer you add yourself.
- **Configurable cycle.** Work, short and long break lengths, long-break interval, auto-start, chime on/off.
- **Built for a second monitor too.** Full screen on the screen you choose, Start/Pause and Reset stay on screen, and the rest of the controls hide after 3 seconds.

## Gallery

| | |
|:-:|:-:|
| ![Mt Fuji](docs/screenshots/scene-fuji.png) **Mt Fuji** · sunset · cherry petals | ![London](docs/screenshots/scene-london.png) **London** · rainy blue hour · rain |
| ![Los Angeles](docs/screenshots/scene-la.png) **Los Angeles** · golden hour · jacaranda | ![Bologna](docs/screenshots/scene-bologna.png) **Bologna** · warm evening · autumn leaves |
| ![Paris](docs/screenshots/scene-paris.png) **Paris** · dusk · autumn leaves | ![Geneva](docs/screenshots/scene-geneva.png) **Geneva** · bright morning · fountain mist |
| ![Uppsala](docs/screenshots/scene-uppsala.png) **Uppsala** · winter twilight · snow | ![Stockholm](docs/screenshots/scene-stockholm.png) **Stockholm** · pink twilight · snow |
| ![Arlington](docs/screenshots/scene-arlington.png) **Arlington** · Texas sunset · fireflies | ![Mexico City](docs/screenshots/scene-cdmx.png) **Mexico City** · hazy afternoon · jacaranda |
| ![Los Angeles at Christmas](docs/screenshots/scene-la-christmas.png) **Los Angeles · Christmas** · golden hour · twinkling lights | |
| ![Settings panel with background and sprite pickers](docs/screenshots/settings.png) **Settings**: scene, sprite, frame, durations | ![Control bar shown after a click](docs/screenshots/controls.png) **Controls** appear on a click or tap |

<p align="center">
  <img src="docs/screenshots/do-now.png" alt="Do now suggesting one task with the reason it was picked" width="300">
  <img src="docs/screenshots/history.png" alt="History showing focus time per project for the week" width="300">
</p>

## Quick start

| Platform | How |
|---|---|
| **Android** | Download the APK from [Releases](https://github.com/Jcardenas34/pomodoro_timer_pixel/releases/latest) and open it on the phone. Allow "install unknown apps" for your browser or file manager when asked. The APK is debug-signed, so Play Protect may warn you once. |
| **Windows** | [Build the `.exe`](#build-a-clickable-windows-app-exe) once, then double-click it. Or [run from source](#run-it-natively-on-windows-powershell). |
| **Linux / WSL** | [Run with conda](#run-it-with-conda-wsl-bash). |
| **Any browser** | [Browser-only dev mode](#browser-only-development-works-from-wsl). |

## How it works

- **Backend (Python):** a pywebview window, SQLite for settings, tasks and sessions, and Pillow for drawing every scene and sprite sheet procedurally. Nothing is hand-drawn in an image editor.
- **Frontend (TypeScript + Vite):** a canvas scene with wandering sprites and particle effects, the split-flap clock, and a deadline-based timer state machine.
- **Android:** the same frontend in a Capacitor shell. There is no Python on the phone: the art is pre-rendered to PNGs, and native Java keeps tasks and sessions in SQLite, so the widget and quick capture work while the page is closed.
- **One contract:** the page talks to every host through the `Backend` interface in `src/bridge.ts`. The capture and suggestion rules exist in TypeScript and Java, and both are tested against the same `fixtures/*.json`.

---

## Running and building

### Run it with conda (WSL bash)

This runs Linux Python inside WSL. The window appears on your Windows desktop through WSLg, using Qt WebEngine from conda-forge, so no `sudo apt` is needed.

```bash
git clone https://github.com/Jcardenas34/pomodoro_timer_pixel.git
cd pomodoro_timer_pixel
conda env create -f environment.yml       # one time
conda activate pixel-pomodoro
(cd frontend && npm install && npm run build)
python -m pomodoro --windowed             # drag to monitor 2, then press F
```

Full screen from WSLg may open on your primary monitor. Starting with `--windowed`, dragging the window to the second monitor and pressing `F` is the reliable way.

Under WSL the app renders with SwiftShader (`--use-gl=swiftshader`), Chromium's built-in software GL, because the GPU path breaks under WSLg. It reaches about 46 fps at 1080p. Override this with `QTWEBENGINE_CHROMIUM_FLAGS` if needed. Data lives in `~/.local/share/PixelPomodoro`.

After changing `environment.yml`, update the env with `conda env update -f environment.yml --prune`.

### Run it natively on Windows (PowerShell)

Use **Windows** Python, not WSL, so the app gets a native WebView2 window that can go full screen on your second monitor.

```powershell
cd frontend
npm install
npm run build
cd ..
py -m pip install -e backend
py -m pomodoro --screen 1      # 0 = primary monitor, 1 = second monitor
```

Options:
- `--windowed` starts windowed instead of full screen.
- `--dev` loads the Vite dev server (`npm run dev`) with devtools.

Data (settings, session history, generated art) lives in `%APPDATA%\PixelPomodoro`.

### Build a clickable Windows app (.exe)

This bundles Python, the backend and the built frontend into one `dist\PixelPomodoro.exe`, so you can start the app without opening a terminal. Run it in **Windows PowerShell**, not WSL, because PyInstaller can't cross-compile.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-exe.ps1
```

The script:
1. Builds the frontend.
2. Installs the backend and PyInstaller.
3. Writes the Fuji icon to `build\PixelPomodoro.ico`.
4. Runs `PixelPomodoro.spec`.

To use the exe:
- Double-click it, or right-click it to pin it to Start or the taskbar.
- To open full screen on your second monitor, make a shortcut and add `--screen 1` to the end of its *Target* field.
- The exe keeps its data in `%APPDATA%\PixelPomodoro` like any other run, so your settings and history carry over.
- Rebuild after you change the code.

<a id="android"></a>
### Android

**Install the prebuilt APK:** grab `PixelPomodoro-*.apk` from [Releases](https://github.com/Jcardenas34/pomodoro_timer_pixel/releases/latest), open it on the phone, and allow "install unknown apps" when asked. Installing a newer APK over the old one keeps your settings and history.

**Or install over USB from Windows:** turn on USB debugging (see [below](#build-the-apk-yourself-wsl-no-sudo)), plug the phone in, and run these in PowerShell from the project folder, one at a time. Use the path of the APK you downloaded or built:

```powershell
$adb = "$env:LOCALAPPDATA\Android\platform-tools\adb.exe"   # installed by scripts/setup-android-sdk.sh
& $adb devices                                              # the phone should be listed as "device"
& $adb install -r "release\PixelPomodoro-v2.0.apk"          # -r keeps your settings and history
```

**On the phone:**
- The app is immersive full screen and works in portrait and landscape.
- Start/Pause and Reset are always under the clock. Tap anywhere else to show the rest of the controls.
- Back closes a panel. When no panel is open, Back minimizes the app.
- The screen stays on while the timer runs.
- If you lock the phone or switch apps mid-phase, a notification plays the same 8-bit chime at the deadline. Allow notifications when asked on first launch. If the phone is on silent, the chime stays silent.
- The timer keeps going if you close the app or restart the phone.
- Photo upload is not included on Android.

**Home screen widget:** long-press the home screen, choose Widgets, and drag out *Pixel Pomodoro* (4×2, resizable down to one row).
- It shows your scene and sprite as a still picture, with the countdown, phase and task. At one row tall it leaves out the task.
- It also shows the suggested task and lets you add a new one.
- **Start/Pause** and **Skip** work with the app closed. Tapping anywhere else opens the app.
- Android may show an alarm icon while the timer runs, because phase ends use an alarm-clock alarm to be on time.
- Open the app once first and allow notifications, or phase ends will be silent.
- With auto-start on, the next phase starts by itself even with the app closed. If both auto-start options are on, it keeps cycling until you pause it.

#### Build the APK yourself (WSL, no sudo)

One-time setup:

```bash
conda env update -f environment.yml --prune   # adds JDK 21
conda activate pixel-pomodoro
bash scripts/setup-android-sdk.sh             # Android SDK -> ~/Android/Sdk, Windows adb.exe
# then add the two exports it prints (ANDROID_HOME, WIN_ADB) to ~/.bashrc
```

On the phone (once): open Settings → About phone and tap *Build number* 7 times, then turn on *USB debugging* under Developer options, plug the phone in and accept the "Allow USB debugging" prompt.

Build and install:

```bash
cd frontend
npm run android:build     # exports art + chimes, builds web app, syncs, gradle assembleDebug
npm run android:install   # adb install -r (via Windows adb.exe from WSL)
```

The APK is at `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Without USB, copy that file to the phone and tap it.

**Keep a copy of `~/.android/debug.keystore`.** Every APK is signed with that key, and Android only updates an installed app if the new APK has the same one. Without it you would have to uninstall the app, which deletes its data, so make a backup first. For the same reason, the APK that GitHub Actions builds can't update your installed app: it is signed with a throwaway key.

### Browser-only development (works from WSL)

```bash
cd backend && python3 -m pomodoro --export-demo ../frontend/public/demo
cd ../frontend && npm run dev        # http://localhost:5173
```

Without pywebview, the frontend falls back to an in-page backend (`src/local.ts`). It stores everything in localStorage and uses the exported demo art.

## Adding tasks quickly

Write the task in one line. Everything except the name is optional.

| Write | Meaning |
|---|---|
| `#jobs` | project |
| `!high`, `!low` | priority |
| `today`, `tomorrow`, `fri`, `friday`, `2027-02-28` | due day; a weekday means the next one, today included |
| `2p` | estimate: 2 focus sessions (1 to 20) |

`#project` and the priority work anywhere in the line. Days and `2p` only count at the end, so "Read the Sun article" stays a name.

**How the suggestion is chosen:** overdue and due-today tasks come first, then those due tomorrow and high priority. Tasks you have already started or that have waited a long time move up. Tasks too long for the time you have move down.

## Your data

Tasks, sessions and settings are stored only on the device:

| Where | Tasks and sessions | Error log |
|---|---|---|
| Windows | `%APPDATA%\PixelPomodoro\pomodoro.db` | `pomodoro.log` in the same folder |
| Linux / WSL | `~/.local/share/PixelPomodoro/pomodoro.db` | `pomodoro.log` in the same folder |
| Android | a SQLite database in the app's private storage | also in private storage |

- **Backup:** saves settings, tasks and sessions to one JSON file. Restoring **replaces** everything on that device. A damaged file is refused and changes nothing.
- **Moving between PC and phone:** the two don't sync. Back up on one and restore on the other to copy everything across.
- **Upgrading from version 1:** your sessions are kept. Old task labels become finished tasks, so they appear in the history but aren't suggested. On the PC, the old database is copied to `pomodoro.db.v1.bak` first.

## Keys

| Key | Action |
|---|---|
| Space | start / pause |
| P | choose a preset timer |
| R | reset the current phase |
| N | skip to the next phase |
| D | suggest what to do now |
| A | add a task |
| T | tasks |
| H | history |
| S | settings (scene, sprite, border, durations, auto-start, chime) |
| F | toggle full screen |
| Esc | close a panel |

Start/Pause and Reset are always under the clock. Click anywhere else to show the control bar (skip, tasks, history, settings, full screen). It hides again after 3 seconds.

## Scenes and sprites

Open Settings (`S`, or tap Settings on the phone) and tap a thumbnail to switch scenes. The choice is saved.

| Scene | Landmarks | Mood | Effect |
|---|---|---|---|
| Mt Fuji | Fuji, cherry tree, lake | sunset | cherry petals |
| London | Elizabeth Tower (Big Ben), Parliament, Westminster Bridge, the Eye, the Shard, a Routemaster bus, a black cab, phone boxes | rainy blue hour | rain with splashes |
| Los Angeles | Hollywood sign, Griffith Observatory, palms, the 101, Walk of Fame stars | golden hour | jacaranda petals |
| Los Angeles · Christmas | the LA scene with a big lit tree, lights on the palms and lamps, wreaths, a sleigh crossing the sun | golden hour | twinkling lights |
| Bologna | Due Torri, San Luca on its hill, green shutters, porticoes, café parasols, a Vespa | warm evening | autumn leaves |
| Paris | lattice Eiffel Tower, Sacré-Cœur, Haussmann balconies, the Seine, a bateau-mouche, bouquinistes, a café, a Morris column | dusk | autumn leaves |
| Geneva | Jet d'Eau, Mont Blanc, Vieille Ville and St-Pierre, Swiss flags on a quay flagpole and on the paddle steamer, the Horloge fleurie | bright morning | fountain mist |
| Uppsala | cathedral spires with clocks, castle, falu-red houses with Advent stars, a bike rack | winter twilight | snow |
| Stockholm | Stadshuset, Gamla stan stepped gables, Riddarholmen, an archipelago steamer, drift ice | pink twilight | snow |
| Arlington | AT&T Stadium arches, Globe Life Field, game-day parking, the Texas flag | Texas sunset | fireflies |
| Mexico City | Ángel de la Independencia, Popocatépetl, Bellas Artes, papel picado, Metrobús, pink taxis | hazy afternoon | jacaranda petals |

The walking sprite is **Juan**. Pick his look under Settings → Sprite:
- **Original**: the first Juan, with wavy tufts and no mustache
- **Crew cut** (short)
- **Side part** (short-medium, the default)
- **Wavy** (medium)
- **Santa hat** (over the side part)

The **Mustache** checkbox under the picker turns the mustache on or off for every look except the original; the thumbnails follow it. Both choices are saved, and switching swaps him in place on the path.

**To add a scene:**
1. Write a generator in `backend/pomodoro/imaging/cities.py` using the `paint.py` helpers.
2. Add it to `CITIES`.
3. Bump `BUILTIN_VERSION` in `assets.py`.
4. Rebuild.

Keep the landmark on a side third, because the clock covers the middle of the screen. Keep important detail below y≈40, because phones crop the top of the sky.

**To add a hairstyle:** add 16×16 head grids for `down`, `up` and `right` to `HAIRSTYLES` in `sprite_template.py`, give it a name in `HAIRSTYLE_NAMES`, and bump `BUILTIN_VERSION`. Role `U` is facial hair; a palette can map it to the skin color for a clean-shaven sprite.

**To add a hat:** add `down`, `up` and `right` grids to `HATS` in `sprite_template.py` and a look to `juan_sprites()` in `assets.py`, then bump `BUILTIN_VERSION`.

## Tests

```bash
python3 -m pytest tests                     # storage, migration, backups, art generators, chimes
cd frontend && npm test                     # timer, capture and suggestion rules, backends
npm run build && node scripts/e2e.mjs       # the built page in headless Chromium; needs the exported demo art
cd android && bash gradlew testDebugUnitTest   # native timer, capture, suggestion and storage
```

GitHub Actions runs all of them on every push and pull request (`.github/workflows/ci.yml`).

## Regenerating the screenshots

The images in `docs/screenshots/` are captured from the browser-only build with headless Chromium (Playwright):

```bash
cd backend && python -m pomodoro --export-demo ../frontend/public/demo
cd ../frontend && npm run build && npm run screenshots
```

`frontend/scripts/capture-screenshots.mjs` takes the stills and GIF frames; `scripts/make-hero-gif.py` assembles `hero.gif`.

## Project layout

- `backend/pomodoro/imaging/builtin.py`: procedural Mt Fuji scene (320×180)
- `backend/pomodoro/imaging/cities.py`, `paint.py`: the city scenes and their shared pixel helpers
- `backend/pomodoro/imaging/sprite_template.py`: role-coded walk-cycle template (hair/skin/shirt/pants/shoes)
- `backend/pomodoro/imaging/sprite.py`: recolors the template into a sprite sheet
- `backend/pomodoro/audio.py`, `android_art.py`: chime WAVs, launcher icons, splash, widget preview (`--export-android`), Windows icon
- `frontend/src/flipclock.ts`: split-flap digits
- `frontend/src/scene.ts`: canvas scene, wandering sprites, weather effects
- `frontend/src/timer.ts`: deadline-based pomodoro state machine
- `backend/pomodoro/storage.py`, `backup.py`: SQLite storage and migrations, checks on tasks, sessions and backups
- `frontend/src/bridge.ts`, `core/types.ts`: the `Backend` interface and the data every host stores
- `frontend/src/core/`: quick-add, suggestion, history and backup rules, with no DOM or storage
- `frontend/src/local.ts`: browser backend on localStorage, mirrors `storage.py`
- `frontend/src/native.ts`: Android backend, passes calls to the native database
- `fixtures/`: cases that both the TypeScript and Java rules must pass
- `frontend/src/android.ts`: keep-awake, handing the timer to native code and back, back button
- `frontend/android/`: Capacitor Android project (immersive `MainActivity`)
  - `TimerState.java`: the rules of `timer.ts` for when the app is closed; keep the two in step
  - `TimerController.java`, `TimerStore.java`, `TimerReceiver.java`: shared timer state, alarms, widget buttons
  - `PomodoroWidget.java`, `PhaseNotifier.java`: home screen widget, phase-end chime
- `PixelPomodoro.spec`, `scripts/build-exe.ps1`: Windows exe build

## Roadmap

- [x] Fuji scene, walking sprite, flip clock, configurable frame
- [x] Android app
- [x] Nine more city scenes with weather effects
- [x] Sprite hairstyles
- [x] Android home screen widget
- [x] Christmas LA and a Santa hat
- [x] Single-file Windows `.exe`
- [x] Tasks, quick capture and one suggested task
- [x] Time per project
- [x] Backup and restore
- [ ] Photo bank: upload photos → 8-bit backgrounds and likeness sprites

## License

[MIT](LICENSE) © 2026 Juan Cardenas

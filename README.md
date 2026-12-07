# WhatsApp Desktop for Linux

Unofficial, security-hardened Electron desktop wrapper for [WhatsApp Web](https://web.whatsapp.com/) on Linux (Wayland & X11).

> **Disclaimer:** This project is an independent open-source wrapper around WhatsApp Web and is not affiliated with, endorsed by, or sponsored by WhatsApp LLC or Meta Platforms, Inc.

---

## Features

- **Hardened Electron Shell:** Enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, strict HTTPS allowlists (`*.whatsapp.com`, `*.whatsapp.net`), external browser routing (`shell.openExternal`), and IPC sender-frame origin checks.
- **Persistent Session & Window State:** Stores WhatsApp Web cookies, `IndexedDB`, and service workers in `persist:whatsapp`, and remembers window bounds, maximize state, and zoom level (`Ctrl+=` / `Ctrl+-` / `Ctrl+0`).
- **System Tray & Close-to-Tray:** Renders a StatusNotifierItem / AppIndicator tray icon with unread badge indicator, tooltip counts, and quick toggles (**Show/Hide**, **Mute Notifications**, **Hide Message Preview**, **Close to Tray**, **Launch on Login**, **Check for Updates**, **Quit**).
- **Unread Badges & Native Notifications:** Observes `<title>` `(N) WhatsApp` updates to sync `app.setBadgeCount(n)` and tray icon state; bridges `window.Notification` to D-Bus / `libnotify` with click-to-focus and optional `"New message"` preview masking.
- **Deep-Link Handler (`whatsapp://`):** Registers `x-scheme-handler/whatsapp` and safely parses `whatsapp://send` and `whatsapp://chat` URIs on cold start and single-instance reactivation.
- **Wayland, X11 & PipeWire Support:** Auto-selects Wayland or X11 (`--ozone-platform-hint=auto`) and enables `WebRTCPipeWireCapturer` with XDG Desktop Portal screen sharing.
- **Autostart & Updates:** Writes/removes `~/.config/autostart/whatsapp-linux.desktop` natively (or calls `org.freedesktop.portal.Background` inside Flatpak) and uses `electron-updater` for AppImage releases.

---

## Prerequisites & System Requirements

### Runtime Prerequisites (End Users)
- **OS:** 64-bit Linux (`x86_64`) on X11 or Wayland (GNOME, KDE Plasma, XFCE, Sway/Hyprland)
- **System Libraries:** GTK 3 (`libgtk-3-0` / `gtk3`), NSS (`libnss3` / `nss`), `libnotify`, `libsecret`, `xdg-utils`, `libxss1` / `libXScrnSaver`, `libxtst6` / `libXtst`, AT-SPI (`libatspi2.0-0` / `at-spi2-core`)
- **Wayland Screen Sharing & Notifications:** `xdg-desktop-portal` + compositor backend (`xdg-desktop-portal-gtk`, `xdg-desktop-portal-gnome`, `xdg-desktop-portal-kde`, or `xdg-desktop-portal-wlr`) and `pipewire`
- **GNOME System Tray:** GNOME Shell requires the **[AppIndicator and KStatusNotifierItem Support](https://extensions.gnome.org/extension/615/appindicator-support/)** extension to display tray icons

### Development Prerequisites (Contributors)
- **Node.js:** `v20.x` or `v22.x` LTS recommended *(see the [Node.js 26 Electron binary note](#troubleshooting) if running Node `>= 26`)*
- **npm:** `v10+`
- **Packaging / Validation Tools (Optional, for local packaging):**
  - `unzip` (if manually extracting cached Electron binaries)
  - `desktop-file-utils` (`desktop-file-validate`) & `appstream` (`appstreamcli`) for `.desktop` and `.metainfo.xml` validation
  - `flatpak`, `flatpak-builder`, and `flatpak-node-generator` (with Freedesktop `26.08` SDK + `org.electronjs.Electron2.BaseApp`) for local Flatpak builds
  - `dpkg` / `fakeroot` (for `.deb`) and `rpm-build` (`rpmbuild`) + `libxcrypt-compat` on Fedora (for `electron-builder`'s `fpm` helper when building `.deb` / `.rpm` locally)

---

## Third-Party Libraries & Tools

| Category | Package / Tool | Purpose |
| :--- | :--- | :--- |
| **Runtime** | [`electron`](https://www.electronjs.org/) (`^35.7.5`) | Chromium + Node desktop shell runtime |
| **Runtime** | [`electron-store`](https://github.com/sindresorhus/electron-store) (`^10.0.0`) | Atomic JSON persistence for bounds, zoom, and preferences |
| **Runtime** | [`electron-updater`](https://www.electron.build/auto-update) (`^6.8.11`) | Differential AppImage auto-updates (disabled inside Flatpak) |
| **Dev / Build** | [`typescript`](https://www.typescriptlang.org/) (`^5.7.0`) | Strict TypeScript compilation (`src/` -> `dist/`, `test/` -> `dist-test/`) |
| **Dev / Build** | [`@types/node`](https://www.npmjs.com/package/@types/node) (`^22.10.0`) | Node.js type definitions |
| **Packaging** | [`electron-builder`](https://www.electron.build/) (`^26.18.0`) | Builds `AppImage` (with `.blockmap`), `.deb`, and `.rpm` artifacts |
| **Flatpak** | [`zypak`](https://github.com/refi64/zypak) (via `Electron2.BaseApp`) | Chromium sandbox adapter inside Flatpak |
| **Testing** | Node.js built-in `node:test` + `node:assert/strict` | Zero-dependency unit test runner |

---

## Local Setup & Configuration

### 1. Clone & Install
```bash
git clone https://github.com/chandanv89/whatsapp-linux.git
cd whatsapp-linux
npm install
```

### 2. Local Scripts
| Command | Description |
| :--- | :--- |
| `npm run build` | Compiles `src/` (`tsconfig.json`) into `dist/` |
| `npm run typecheck` | Typechecks both `src/` and `test/` (`tsconfig.json` & `tsconfig.test.json`) |
| `npm test` | Builds, compiles tests into `dist-test/`, and runs `node --test dist-test/test/*.test.js` |
| `npm start` | Runs `npm run build` and launches `electron .` |
| `npm run dev` | Runs TypeScript compiler in watch mode (`tsc -w -p tsconfig.json`) |

### 3. Local Runtime Files & XDG Config Locations
When running locally on Linux, the app creates and uses standard XDG paths (respecting `$XDG_CONFIG_HOME` when set):
- **Session & Settings (`userData`):** `~/.config/WhatsApp Desktop/`
  - `config.json` — persisted `windowBounds`, `zoomLevel`, and `preferences` (`closeToTray`, `muteNotifications`, `hideMessagePreview`, `launchOnLogin`)
  - `Partitions/whatsapp/` — isolated `persist:whatsapp` cookies, `IndexedDB`, and service workers
- **Flatpak Sandbox Data:** `~/.var/app/io.github.whatsapp-linux/config/WhatsApp Desktop/`
- **Autostart Entry:** `~/.config/autostart/whatsapp-linux.desktop` (created/removed when toggling **Launch on Login** outside Flatpak)
- **Protocol Handler Registration:** `app.setAsDefaultProtocolClient("whatsapp")` registers `whatsapp://`; packaged `.deb`/`.rpm`/Flatpak installs also ship `MimeType=x-scheme-handler/whatsapp;` in their `.desktop` entry.

---

## Packaging & Releases

### Local Package Builds
```bash
# Portable AppImage (x86_64, zstd + blockmap)
npm run dist:appimage

# Debian / Ubuntu package (.deb)
npm run dist:deb

# Fedora / RHEL package (.rpm)
npm run dist:rpm

# Build all Linux electron-builder targets (AppImage, deb, rpm)
npm run dist:linux
```
Output artifacts are written to `release/`.

### Flatpak Build & Validation
```bash
# Validate desktop entry & AppStream metadata
desktop-file-validate build/flatpak/io.github.whatsapp-linux.desktop
appstreamcli validate --no-net build/flatpak/io.github.whatsapp-linux.metainfo.xml
```
For full Flatpak bundling (requires `flatpak`, `flatpak-builder`, `flatpak-node-generator`, and Freedesktop `26.08` runtimes), see [.github/workflows/release.yml](file:///home/chandanv89/Documents/Github/whatsapp-linux/.github/workflows/release.yml).

### CI / Release Automation
- **CI (`.github/workflows/ci.yml`):** Runs `npm run typecheck`, `npm run build`, `npm test`, `desktop-file-validate`, and `appstreamcli validate` on every PR and push to `main`.
- **Release (`.github/workflows/release.yml`):** On `v*` tags, builds `AppImage` (`.blockmap`), `Flatpak` (`.flatpak`), `.deb`, and `.rpm`, runs containerized Ubuntu & Fedora installation smoke tests on `.deb` / `.rpm`, generates `SHA256SUMS.txt`, and publishes a GitHub Release.

---

## Project Structure

```text
whatsapp-linux/
├── .github/workflows/
│   ├── ci.yml                 # Typecheck, build, unit tests, metadata lint
│   └── release.yml            # Tagged builds + container smoke tests + GitHub Release
├── build/
│   ├── flatpak/               # Flatpak manifest, desktop entry, metainfo, launcher
│   ├── icons/                 # Multi-resolution PNG icons (16x16 .. 512x512)
│   └── linux/                 # .deb / .rpm post-install & post-remove scripts
├── docs/                      # PRD, Architecture, Epics/Stories, status.yaml
├── src/
│   ├── main/
│   │   ├── index.ts           # Lifecycle, single-instance lock, IPC, UA setup
│   │   ├── window.ts          # Sandboxed BrowserWindow, bounds & zoom persistence
│   │   ├── security.ts        # URL allowlists, navigation/permission/media guards
│   │   ├── store.ts           # Lazy electron-store wrapper
│   │   ├── tray.ts            # System tray icon, unread badge & context menu
│   │   ├── protocol.ts        # whatsapp:// deep-link parser
│   │   ├── autostart.ts       # XDG autostart & Flatpak Background Portal helper
│   │   └── updater.ts         # electron-updater (guarded outside Flatpak)
│   ├── preload/
│   │   └── index.ts           # Sandboxed contextBridge, title observer & notification bridge
│   └── shared/
│       └── constants.ts       # Shared allowlists, IPC channels & pure helpers
├── test/                      # Unit tests (node:test)
├── electron-builder.yml       # AppImage, .deb, and .rpm packaging config
├── package.json
├── tsconfig.json
└── tsconfig.test.json
```

---

## Troubleshooting

- **`Error: Electron failed to install correctly` on Node.js v26+:**
  `electron`'s `install.js` relies on `extract-zip@2.0.1` (`yauzl`/`fd-slicer`), which can exit prematurely under Node `v26.x`. If `node_modules/electron/dist/electron` is missing after `npm install`, either use Node `20`/`22` LTS or extract the cached zip directly:
  ```bash
  unzip -q -o ~/.cache/electron/*/electron-v35.7.5-linux-x64.zip -d node_modules/electron/dist
  printf 'electron' > node_modules/electron/path.txt
  ```
- **`ruby: error while loading shared libraries: libcrypt.so.1` when building `.deb` / `.rpm` on Fedora:**
  `electron-builder`'s cached `fpm` helper bundles Ruby 3.4 linked against `libcrypt.so.1`, whereas modern Fedora ships `libcrypt.so.2`. Install `libxcrypt-compat` (and `rpm-build` for `.rpm` packaging):
  ```bash
  sudo dnf install libxcrypt-compat rpm-build
  ```
- **Missing tray icon on GNOME:** Ensure the GNOME *AppIndicator and KStatusNotifierItem Support* extension is installed and enabled.
- **Screen sharing on Wayland:** Ensure `pipewire` and your desktop's `xdg-desktop-portal` backend are running.

---

## Contributing

1. Read [docs/system_architecture_engineering_plan.md](docs/system_architecture_engineering_plan.md) and [docs/epics_development_stories.md](docs/epics_development_stories.md) before making architectural changes.
2. Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true` intact; validate all IPC callers with `isTrustedSenderUrl`.
3. Ensure `src/preload/index.ts` remains free of runtime relative `require(...)` calls so it runs cleanly inside Electron's renderer sandbox.
4. Run `npm run typecheck && npm test` before opening a pull request.

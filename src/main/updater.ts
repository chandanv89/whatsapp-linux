import { app, BrowserWindow, dialog } from "electron";

export interface UpdaterEnvironment {
  FLATPAK_ID?: string;
  APPIMAGE?: string;
}

export interface UpdaterController {
  checkForUpdates: (interactive?: boolean) => Promise<void>;
}

/**
 * Auto-updates via electron-updater are enabled only for packaged builds
 * running outside the Flatpak sandbox (e.g. AppImage).
 */
export function shouldEnableAutoUpdater(
  env: UpdaterEnvironment = process.env,
  isPackaged = app.isPackaged
): boolean {
  if (Boolean(env.FLATPAK_ID)) {
    return false;
  }
  return Boolean(isPackaged);
}

function getDialogParent(
  getMainWindow: () => BrowserWindow | null
): BrowserWindow | undefined {
  const win = getMainWindow();
  if (win && !win.isDestroyed()) {
    return win;
  }
  return undefined;
}

function showMessage(
  getMainWindow: () => BrowserWindow | null,
  options: Electron.MessageBoxOptions
): Promise<Electron.MessageBoxReturnValue> {
  const parent = getDialogParent(getMainWindow);
  return parent
    ? dialog.showMessageBox(parent, options)
    : dialog.showMessageBox(options);
}

export function initAutoUpdater(
  getMainWindow: () => BrowserWindow | null
): UpdaterController {
  const enabled = shouldEnableAutoUpdater(process.env, app.isPackaged);
  let initialized = false;
  let manualCheckInFlight = false;

  const loadUpdater = () => {
    try {
      // Lazy require so Flatpak or minimal builds without electron-updater still start
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require("electron-updater") as typeof import("electron-updater");
      return mod.autoUpdater;
    } catch {
      return null;
    }
  };

  const ensureInitialized = () => {
    if (!enabled) {
      return null;
    }
    const autoUpdater = loadUpdater();
    if (!autoUpdater) {
      return null;
    }

    if (!initialized) {
      initialized = true;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;

      autoUpdater.on("update-available", (info) => {
        if (manualCheckInFlight) {
          manualCheckInFlight = false;
          void showMessage(getMainWindow, {
            type: "info",
            title: "Update Available",
            message: `Downloading WhatsApp Desktop ${info.version}...`,
            detail: "The update will be ready to install once downloaded.",
            buttons: ["OK"],
          });
        }
      });

      autoUpdater.on("update-not-available", () => {
        if (manualCheckInFlight) {
          manualCheckInFlight = false;
          void showMessage(getMainWindow, {
            type: "info",
            title: "No Updates Available",
            message: "You are running the latest version.",
            detail: `Current version: ${app.getVersion()}`,
            buttons: ["OK"],
          });
        }
      });

      autoUpdater.on("update-downloaded", (info) => {
        manualCheckInFlight = false;
        void showMessage(getMainWindow, {
          type: "info",
          title: "Update Ready",
          message: `WhatsApp Desktop ${info.version} has been downloaded.`,
          detail: "Restart the application to apply the update.",
          buttons: ["Restart & Install", "Later"],
          defaultId: 0,
          cancelId: 1,
        }).then(({ response }) => {
          if (response === 0) {
            autoUpdater.quitAndInstall();
          }
        });
      });

      autoUpdater.on("error", (err) => {
        if (manualCheckInFlight) {
          manualCheckInFlight = false;
          void showMessage(getMainWindow, {
            type: "error",
            title: "Update Check Failed",
            message: "Unable to check for updates right now.",
            detail: err instanceof Error ? err.message : String(err),
            buttons: ["OK"],
          });
        }
      });
    }

    return autoUpdater;
  };

  const checkForUpdates = async (interactive = false): Promise<void> => {
    if (process.env.FLATPAK_ID) {
      if (interactive) {
        await showMessage(getMainWindow, {
          type: "info",
          title: "Check for Updates",
          message: "Updates are managed by Flatpak.",
          detail: "Run 'flatpak update' or use your desktop software center.",
          buttons: ["OK"],
        });
      }
      return;
    }

    if (!app.isPackaged) {
      if (interactive) {
        await showMessage(getMainWindow, {
          type: "info",
          title: "Check for Updates",
          message: "Automatic updates are disabled in development builds.",
          detail: `Current version: ${app.getVersion()}`,
          buttons: ["OK"],
        });
      }
      return;
    }

    const autoUpdater = ensureInitialized();
    if (!autoUpdater) {
      return;
    }

    manualCheckInFlight = interactive;
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      if (interactive && manualCheckInFlight) {
        manualCheckInFlight = false;
        await showMessage(getMainWindow, {
          type: "error",
          title: "Update Check Failed",
          message: "Unable to check for updates right now.",
          detail: err instanceof Error ? err.message : String(err),
          buttons: ["OK"],
        });
      }
    }
  };

  if (enabled) {
    // Background startup check without interrupting user on transient network errors
    const startupTimer = setTimeout(() => {
      void checkForUpdates(false);
    }, 5000);
    startupTimer.unref();
  }

  return { checkForUpdates };
}

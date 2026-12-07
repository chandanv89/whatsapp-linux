import {
  app,
  BrowserWindow,
  ipcMain,
  Notification,
  session,
  shell,
} from "electron";
import {
  AppPreferences,
  buildChromeSecChUa,
  buildDesktopChromeUserAgent,
  IPC_CHANNELS,
  isSafeExternalUrl,
  PreferenceKey,
  PROTOCOL_SCHEME,
  SESSION_PARTITION,
  WHATSAPP_WEB_URL,
} from "../shared/constants";
import { syncAutostartEntry } from "./autostart";
import {
  extractProtocolUrlFromArgv,
  parseWhatsAppProtocolUrl,
} from "./protocol";
import {
  applySessionSecurity,
  isTrustedSenderUrl,
  sanitizeNotificationPayload,
} from "./security";
import { getPreferences, isPreferenceKey, setPreference } from "./store";
import { createTrayService, TrayController } from "./tray";
import { initAutoUpdater, UpdaterController } from "./updater";
import { createMainWindow } from "./window";

let mainWindow: BrowserWindow | null = null;
let trayController: TrayController | null = null;
let updaterController: UpdaterController | null = null;
let isQuitting = false;

// Improve Wayland/X11 detection and PipeWire screen-sharing support on Linux
if (process.platform === "linux") {
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");
}

function quitApp(): void {
  isQuitting = true;
  app.quit();
}

function getOrCreateMainWindow(initialUrl?: string): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow({
      initialUrl,
      isQuitting: () => isQuitting,
      shouldCloseToTray: () => getPreferences().closeToTray,
      onVisibilityChange: () => trayController?.refreshMenu(),
      onQuitRequested: () => quitApp(),
    });
    mainWindow.on("closed", () => {
      mainWindow = null;
      trayController?.refreshMenu();
    });
  }
  return mainWindow;
}

function focusMainWindow(): void {
  const win = getOrCreateMainWindow();

  if (win.isMinimized()) {
    win.restore();
  }
  if (!win.isVisible()) {
    win.show();
  }
  win.focus();
  trayController?.refreshMenu();
}

function toggleMainWindowVisibility(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    focusMainWindow();
    return;
  }

  if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
    mainWindow.hide();
    trayController?.refreshMenu();
    return;
  }

  focusMainWindow();
}

function handleDeepLinkUrl(rawProtocolUrl: string | null): void {
  if (!rawProtocolUrl) return;
  const targetUrl = parseWhatsAppProtocolUrl(rawProtocolUrl);
  if (!targetUrl) return;

  const win = getOrCreateMainWindow(targetUrl);
  focusMainWindow();
  void win.loadURL(targetUrl);
}

function updatePreferenceAndBroadcast(
  key: PreferenceKey,
  value: boolean
): AppPreferences {
  const next = setPreference(key, value);

  if (key === "launchOnLogin") {
    syncAutostartEntry(value, {
      appImagePath: process.env.APPIMAGE,
      execPath: process.execPath,
      appPath: app.getAppPath(),
      isPackaged: app.isPackaged,
    });
  }

  trayController?.refreshMenu();

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.PREFERENCES_CHANGED, next);
  }

  return next;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  const coldStartProtocolArg = extractProtocolUrlFromArgv(process.argv);
  const coldStartTargetUrl = coldStartProtocolArg
    ? parseWhatsAppProtocolUrl(coldStartProtocolArg)
    : null;

  app.on("before-quit", () => {
    isQuitting = true;
  });

  app.on("will-quit", () => {
    trayController?.destroy();
    trayController = null;
  });

  app.on("second-instance", (_event, argv) => {
    focusMainWindow();
    const protocolArg = extractProtocolUrlFromArgv(argv);
    handleDeepLinkUrl(protocolArg);
  });

  app.whenReady().then(() => {
    if (!app.isDefaultProtocolClient(PROTOCOL_SCHEME)) {
      app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
    }

    const persistentSession = session.fromPartition(SESSION_PARTITION);
    const chromeUa = buildDesktopChromeUserAgent(
      persistentSession.getUserAgent()
    );
    const secChUa = buildChromeSecChUa(chromeUa);
    persistentSession.setUserAgent(chromeUa);
    app.userAgentFallback = chromeUa;

    persistentSession.webRequest.onBeforeSendHeaders(
      { urls: ["https://*.whatsapp.com/*", "https://*.whatsapp.net/*"] },
      (details, callback) => {
        const requestHeaders = { ...details.requestHeaders };
        requestHeaders["User-Agent"] = chromeUa;
        requestHeaders["Sec-CH-UA"] = secChUa;
        requestHeaders["Sec-CH-UA-Mobile"] = "?0";
        requestHeaders["Sec-CH-UA-Platform"] = '"Linux"';
        callback({ requestHeaders });
      }
    );

    applySessionSecurity(persistentSession);
    applySessionSecurity(session.defaultSession);

    updaterController = initAutoUpdater(() => mainWindow);

    trayController = createTrayService({
      getPreferences,
      isWindowVisible: () =>
        Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()),
      onToggleWindow: toggleMainWindowVisibility,
      onTogglePreference: (key, value) => {
        updatePreferenceAndBroadcast(key, value);
      },
      onCheckForUpdates: () => {
        void updaterController?.checkForUpdates(true);
      },
      onQuit: quitApp,
    });

    ipcMain.handle(
      IPC_CHANNELS.OPEN_EXTERNAL,
      async (event, targetUrl: unknown) => {
        const senderUrl = event.senderFrame?.url ?? "";
        if (!isTrustedSenderUrl(senderUrl)) {
          return false;
        }
        if (typeof targetUrl !== "string" || !isSafeExternalUrl(targetUrl)) {
          return false;
        }
        await shell.openExternal(targetUrl);
        return true;
      }
    );

    ipcMain.handle(IPC_CHANNELS.GET_APP_INFO, (event) => {
      const senderUrl = event.senderFrame?.url ?? "";
      if (!isTrustedSenderUrl(senderUrl)) {
        return null;
      }
      return {
        name: app.getName(),
        version: app.getVersion(),
        platform: process.platform,
      };
    });

    ipcMain.on(IPC_CHANNELS.UNREAD_COUNT, (event, count: unknown) => {
      const senderUrl = event.senderFrame?.url ?? "";
      if (!isTrustedSenderUrl(senderUrl)) {
        return;
      }
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        return;
      }
      app.setBadgeCount(count);
      trayController?.updateUnreadCount(count);
    });

    ipcMain.handle(
      IPC_CHANNELS.SHOW_NOTIFICATION,
      (event, rawPayload: unknown) => {
        const senderUrl = event.senderFrame?.url ?? "";
        if (!isTrustedSenderUrl(senderUrl)) {
          return false;
        }
        if (!rawPayload || typeof rawPayload !== "object") {
          return false;
        }

        const payload = rawPayload as Record<string, unknown>;
        const sanitized = sanitizeNotificationPayload(
          payload.title,
          payload.body,
          payload.silent,
          getPreferences()
        );

        // Return true when muted so the renderer does not fall back to web Notification
        if (!sanitized) {
          return true;
        }

        if (!Notification.isSupported()) {
          return false;
        }

        const notification = new Notification({
          title: sanitized.title,
          body: sanitized.body,
          silent: sanitized.silent,
        });
        notification.on("click", () => {
          focusMainWindow();
        });
        notification.show();
        return true;
      }
    );

    ipcMain.on(IPC_CHANNELS.FOCUS_WINDOW, (event) => {
      const senderUrl = event.senderFrame?.url ?? "";
      if (!isTrustedSenderUrl(senderUrl)) {
        return;
      }
      focusMainWindow();
    });

    ipcMain.handle(IPC_CHANNELS.GET_PREFERENCES, (event) => {
      const senderUrl = event.senderFrame?.url ?? "";
      if (!isTrustedSenderUrl(senderUrl)) {
        return null;
      }
      return getPreferences();
    });

    ipcMain.handle(
      IPC_CHANNELS.SET_PREFERENCE,
      (event, rawKey: unknown, rawValue: unknown) => {
        const senderUrl = event.senderFrame?.url ?? "";
        if (!isTrustedSenderUrl(senderUrl)) {
          return null;
        }
        if (!isPreferenceKey(rawKey) || typeof rawValue !== "boolean") {
          return null;
        }
        return updatePreferenceAndBroadcast(rawKey, rawValue);
      }
    );

    mainWindow = getOrCreateMainWindow(
      coldStartTargetUrl ?? WHATSAPP_WEB_URL
    );

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = getOrCreateMainWindow();
      } else {
        focusMainWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}

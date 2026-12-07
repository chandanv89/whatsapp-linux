import { contextBridge, ipcRenderer, webFrame } from "electron";
import type {
  AppPreferences,
  IPC_CHANNELS as SharedIpcChannels,
  NotificationPayload,
  PreferenceKey,
} from "../shared/constants";

// Sandboxed preload scripts cannot require relative modules at runtime without a bundler.
const IPC_CHANNELS = {
  OPEN_EXTERNAL: "app:open-external",
  GET_APP_INFO: "app:get-info",
  UNREAD_COUNT: "app:unread-count",
  SHOW_NOTIFICATION: "app:show-notification",
  FOCUS_WINDOW: "app:focus-window",
  GET_PREFERENCES: "app:get-preferences",
  SET_PREFERENCE: "app:set-preference",
  PREFERENCES_CHANGED: "app:preferences-changed",
} as const satisfies typeof SharedIpcChannels;

export interface AppInfo {
  name: string;
  version: string;
  platform: NodeJS.Platform;
}

export interface LinuxDesktopBridge {
  openExternal: (url: string) => Promise<boolean>;
  getAppInfo: () => Promise<AppInfo | null>;
  notifyUnreadCount: (count: number) => void;
  focusWindow: () => void;
  getPreferences: () => Promise<AppPreferences | null>;
  setPreference: (
    key: PreferenceKey,
    value: boolean
  ) => Promise<AppPreferences | null>;
  showNotification: (payload: NotificationPayload) => Promise<boolean>;
}

function parseUnreadCount(title: string): number {
  const match = /^\((\d+)\)\s+/.exec(title.trim());
  if (!match) {
    return 0;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

const bridge: LinuxDesktopBridge = {
  openExternal: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_EXTERNAL, url),
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.GET_APP_INFO),
  notifyUnreadCount: (count: number) => {
    if (typeof count === "number" && Number.isInteger(count) && count >= 0) {
      ipcRenderer.send(IPC_CHANNELS.UNREAD_COUNT, count);
    }
  },
  focusWindow: () => ipcRenderer.send(IPC_CHANNELS.FOCUS_WINDOW),
  getPreferences: () => ipcRenderer.invoke(IPC_CHANNELS.GET_PREFERENCES),
  setPreference: (key: PreferenceKey, value: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PREFERENCE, key, value),
  showNotification: (payload: NotificationPayload) =>
    ipcRenderer.invoke(IPC_CHANNELS.SHOW_NOTIFICATION, payload),
};

contextBridge.exposeInMainWorld("linuxDesktop", bridge);

// Route web Notification API calls through the main process and align
// navigator.userAgentData so WhatsApp Web sees desktop Google Chrome.
const NOTIFICATION_BRIDGE_SCRIPT = `
(() => {
  if (window.__linuxDesktopNotificationPatched) return;
  if (!window.linuxDesktop || window.location.protocol !== "https:") return;
  window.__linuxDesktopNotificationPatched = true;

  const chromeMatch = /Chrome\\/([0-9.]+)/.exec(navigator.userAgent);
  const fullVersion = chromeMatch ? chromeMatch[1] : "134.0.0.0";
  const majorVersion = fullVersion.split(".")[0] || "134";
  const chromeBrands = [
    { brand: "Chromium", version: majorVersion },
    { brand: "Google Chrome", version: majorVersion },
    { brand: "Not:A-Brand", version: "24" },
  ];
  try {
    const origUaData = navigator.userAgentData;
    const uaDataProxy = {
      brands: chromeBrands,
      mobile: false,
      platform: "Linux",
      toJSON() {
        return { brands: chromeBrands, mobile: false, platform: "Linux" };
      },
      async getHighEntropyValues(hints) {
        const base =
          origUaData && typeof origUaData.getHighEntropyValues === "function"
            ? await origUaData.getHighEntropyValues(hints)
            : {};
        return {
          ...base,
          brands: chromeBrands,
          fullVersionList: chromeBrands.map((b) => ({
            brand: b.brand,
            version: b.brand === "Not:A-Brand" ? "24.0.0.0" : fullVersion,
          })),
          mobile: false,
          platform: "Linux",
          uaFullVersion: fullVersion,
        };
      },
    };
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      get: () => uaDataProxy,
    });
  } catch {
    // Ignore if navigator.userAgentData is non-configurable
  }

  const NativeNotification = window.Notification;

  class DesktopNotification extends EventTarget {
    static permission = "granted";
    static maxActions = 2;

    static requestPermission(callback) {
      const result = Promise.resolve("granted");
      if (typeof callback === "function") {
        result.then(callback);
      }
      return result;
    }

    constructor(title, options = {}) {
      super();
      this.title = String(title ?? "");
      this.body = options && options.body ? String(options.body) : "";
      this.tag = options && options.tag ? String(options.tag) : undefined;
      this.silent = Boolean(options && options.silent);
      this.data = options ? options.data : undefined;
      this.onclick = null;
      this.onclose = null;
      this.onshow = null;
      this.onerror = null;

      window.linuxDesktop
        .showNotification({
          title: this.title,
          body: this.body,
          silent: this.silent,
          tag: this.tag,
        })
        .then((handled) => {
          if (!handled && typeof NativeNotification === "function") {
            const fallback = new NativeNotification(this.title, options);
            fallback.onclick = (event) => {
              window.linuxDesktop.focusWindow();
              if (typeof this.onclick === "function") this.onclick(event);
            };
            return;
          }
          const showEvent = new Event("show");
          this.dispatchEvent(showEvent);
          if (typeof this.onshow === "function") this.onshow(showEvent);
        })
        .catch(() => {
          const errEvent = new Event("error");
          this.dispatchEvent(errEvent);
          if (typeof this.onerror === "function") this.onerror(errEvent);
        });
    }

    close() {
      const closeEvent = new Event("close");
      this.dispatchEvent(closeEvent);
      if (typeof this.onclose === "function") this.onclose(closeEvent);
    }
  }

  Object.defineProperty(window, "Notification", {
    configurable: true,
    writable: true,
    value: DesktopNotification,
  });
})();
`;

let lastReportedUnread = -1;

function syncTitleUnreadCount(): void {
  const count = parseUnreadCount(document.title);
  if (count !== lastReportedUnread) {
    lastReportedUnread = count;
    bridge.notifyUnreadCount(count);
  }
}

function observeDocumentTitle(): void {
  syncTitleUnreadCount();

  let titleObserver: MutationObserver | null = null;
  const attachTitleObserver = (): void => {
    titleObserver?.disconnect();
    const titleEl = document.querySelector("title");
    if (titleEl) {
      titleObserver = new MutationObserver(() => syncTitleUnreadCount());
      titleObserver.observe(titleEl, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  };

  attachTitleObserver();

  if (document.head) {
    const headObserver = new MutationObserver(() => {
      attachTitleObserver();
      syncTitleUnreadCount();
    });
    headObserver.observe(document.head, { childList: true });
  }
}

if (typeof window !== "undefined") {
  void webFrame.executeJavaScript(NOTIFICATION_BRIDGE_SCRIPT).catch(() => {
    // Ignore execution failures on non-HTML or restricted frames
  });

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", observeDocumentTitle, {
      once: true,
    });
  } else {
    observeDocumentTitle();
  }
}

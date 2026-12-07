export const WHATSAPP_WEB_URL = "https://web.whatsapp.com/";

// Session partition persists cookies, IndexedDB, and service workers across restarts
export const SESSION_PARTITION = "persist:whatsapp";
export const PROTOCOL_SCHEME = "whatsapp";
export const DESKTOP_APP_ID = "whatsapp-linux";

export interface AppPreferences {
  closeToTray: boolean;
  muteNotifications: boolean;
  hideMessagePreview: boolean;
  launchOnLogin: boolean;
}

export type PreferenceKey = keyof AppPreferences;

export const DEFAULT_PREFERENCES: AppPreferences = {
  closeToTray: true,
  muteNotifications: false,
  hideMessagePreview: false,
  launchOnLogin: false,
};

export interface NotificationPayload {
  title: string;
  body?: string;
  silent?: boolean;
  tag?: string;
}

// Allowed hostnames for in-app navigation
const ALLOWED_WHATSAPP_HOSTS = new Set([
  "web.whatsapp.com",
  "whatsapp.com",
  "www.whatsapp.com",
  "api.whatsapp.com",
]);

const ALLOWED_WHATSAPP_SUFFIXES = [".whatsapp.com", ".whatsapp.net"];

export function isAllowedWhatsAppUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      return false;
    }

    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_WHATSAPP_HOSTS.has(host)) {
      return true;
    }

    return ALLOWED_WHATSAPP_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Extracts the numeric unread message count from WhatsApp Web's `<title>`,
 * e.g. `"(3) WhatsApp"` -> `3`. Returns `0` when absent or invalid.
 */
export function parseUnreadCountFromTitle(title: string): number {
  const match = /^\((\d+)\)\s+/.exec(title.trim());
  if (!match) {
    return 0;
  }
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return 0;
  }
  return parsed;
}

/**
 * Builds a clean Linux desktop Chrome User-Agent using the embedded Chromium
 * version while stripping Electron and app-specific tokens (e.g. `WhatsAppDesktop/0.1.0`).
 */
export function buildDesktopChromeUserAgent(defaultUserAgent: string): string {
  const chromeMatch = /Chrome\/([0-9.]+)/.exec(defaultUserAgent);
  const chromeVersion = chromeMatch?.[1] ?? "134.0.0.0";
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

/**
 * Builds a `Sec-CH-UA` header matching desktop Google Chrome for the active Chromium major version.
 */
export function buildChromeSecChUa(userAgent: string): string {
  const major = /Chrome\/(\d+)/.exec(userAgent)?.[1] ?? "134";
  return `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not:A-Brand";v="24"`;
}

export const MIN_ZOOM_LEVEL = -5;
export const MAX_ZOOM_LEVEL = 5;

/**
 * Clamps Chromium webContents zoom level into a safe, readable range.
 */
export function clampZoomLevel(level: unknown): number {
  if (typeof level !== "number" || !Number.isFinite(level)) {
    return 0;
  }
  const clamped = Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, level));
  return Math.round(clamped * 100) / 100;
}

export const CHROME_LINUX_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

export const IPC_CHANNELS = {
  OPEN_EXTERNAL: "app:open-external",
  GET_APP_INFO: "app:get-info",
  UNREAD_COUNT: "app:unread-count",
  SHOW_NOTIFICATION: "app:show-notification",
  FOCUS_WINDOW: "app:focus-window",
  GET_PREFERENCES: "app:get-preferences",
  SET_PREFERENCE: "app:set-preference",
  PREFERENCES_CHANGED: "app:preferences-changed",
} as const;

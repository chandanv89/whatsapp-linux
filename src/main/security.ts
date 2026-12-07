import {
  BrowserWindow,
  desktopCapturer,
  Session,
  shell,
} from "electron";
import {
  AppPreferences,
  isAllowedWhatsAppUrl,
  isSafeExternalUrl,
} from "../shared/constants";

type PermissionCallback = Parameters<Session["setPermissionRequestHandler"]>[0];

const ALLOWED_PERMISSIONS = new Set<string>([
  "media", // microphone & camera
  "display-capture", // screen sharing via PipeWire / XDG Desktop Portal
  "notifications",
  "clipboard-sanitized-write",
]);

export interface SanitizedNotification {
  title: string;
  body: string;
  silent: boolean;
}

export function applyNavigationGuards(win: BrowserWindow): void {
  // Block in-app navigation away from WhatsApp domains
  win.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isAllowedWhatsAppUrl(targetUrl)) {
      event.preventDefault();
      if (isSafeExternalUrl(targetUrl)) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  // Block new Electron child windows; route external URLs to OS default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedWhatsAppUrl(url)) {
      void win.loadURL(url);
    } else if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
}

export function applySessionSecurity(session: Session): void {
  const permissionHandler: NonNullable<PermissionCallback> = (
    webContents,
    permission,
    callback,
    details
  ) => {
    const requestingUrl = details.requestingUrl || webContents.getURL();
    if (!isAllowedWhatsAppUrl(requestingUrl)) {
      callback(false);
      return;
    }

    callback(ALLOWED_PERMISSIONS.has(permission));
  };

  session.setPermissionRequestHandler(permissionHandler);

  if (typeof session.setPermissionCheckHandler === "function") {
    session.setPermissionCheckHandler(
      (webContents, permission, requestingOrigin, details) => {
        const targetUrl =
          details.requestingUrl ||
          requestingOrigin ||
          webContents?.getURL() ||
          "";
        if (!isAllowedWhatsAppUrl(targetUrl)) {
          return false;
        }
        return ALLOWED_PERMISSIONS.has(permission);
      }
    );
  }

  if (
    typeof session.setDisplayMediaRequestHandler === "function" &&
    desktopCapturer &&
    typeof desktopCapturer.getSources === "function"
  ) {
    session.setDisplayMediaRequestHandler((request, callback) => {
      const requestingUrl = request.frame?.url || "";
      if (!isAllowedWhatsAppUrl(requestingUrl)) {
        callback({});
        return;
      }

      desktopCapturer
        .getSources({ types: ["screen", "window"] })
        .then((sources) => {
          if (sources.length === 0) {
            callback({});
            return;
          }
          callback({ video: sources[0] });
        })
        .catch(() => {
          callback({});
        });
    });
  }
}

export function isTrustedSenderUrl(senderUrl: string): boolean {
  return isAllowedWhatsAppUrl(senderUrl);
}

/**
 * Applies mute and privacy-mask rules to an incoming notification payload.
 * Returns `null` when desktop notifications are muted.
 */
export function sanitizeNotificationPayload(
  rawTitle: unknown,
  rawBody: unknown,
  rawSilent: unknown,
  preferences: Pick<AppPreferences, "muteNotifications" | "hideMessagePreview">
): SanitizedNotification | null {
  if (preferences.muteNotifications) {
    return null;
  }

  const title =
    typeof rawTitle === "string" && rawTitle.trim().length > 0
      ? rawTitle.trim().slice(0, 200)
      : "WhatsApp";

  const body = preferences.hideMessagePreview
    ? "New message"
    : typeof rawBody === "string"
      ? rawBody.slice(0, 1000)
      : "";

  return {
    title,
    body,
    silent: rawSilent === true,
  };
}

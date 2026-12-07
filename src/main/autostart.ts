import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DESKTOP_APP_ID, PROTOCOL_SCHEME } from "../shared/constants";

export type PortalCommandRunner = (
  command: string,
  args: readonly string[]
) => void;

export interface AutostartOptions {
  configHome?: string;
  execPath?: string;
  appImagePath?: string;
  appPath?: string;
  isPackaged?: boolean;
  flatpakId?: string;
  portalRunner?: PortalCommandRunner;
}

export interface AutostartSyncResult {
  supported: boolean;
  method: "xdg-file" | "flatpak-portal";
  path: string;
}

function escapeDesktopExecArg(arg: string): string {
  if (/^[A-Za-z0-9_./:=+-]+$/.test(arg)) {
    return arg;
  }
  return `"${arg.replace(/([\\"`$])/g, "\\$1")}"`;
}

function defaultPortalRunner(command: string, args: readonly string[]): void {
  const child = execFile(command, [...args], () => {
    // Best-effort portal call; ignore when portal daemon is unavailable
  });
  child.unref();
}

/**
 * Resolves the XDG autostart `.desktop` file path for WhatsApp Desktop.
 */
export function getAutostartFilePath(
  configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
): string {
  return path.join(configHome, "autostart", `${DESKTOP_APP_ID}.desktop`);
}

/**
 * Builds the XDG autostart `.desktop` entry contents.
 */
export function buildAutostartDesktopEntry(options: AutostartOptions = {}): string {
  const execBinary =
    options.appImagePath || options.execPath || process.execPath;
  const execParts = [escapeDesktopExecArg(execBinary)];

  if (!options.appImagePath && options.isPackaged === false && options.appPath) {
    execParts.push(escapeDesktopExecArg(options.appPath));
  }

  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    "Name=WhatsApp Desktop",
    "Comment=Unofficial WhatsApp Web desktop client for Linux",
    `Exec=${execParts.join(" ")}`,
    "Terminal=false",
    "Categories=Network;InstantMessaging;Chat;",
    `MimeType=x-scheme-handler/${PROTOCOL_SCHEME};`,
    "StartupNotify=true",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/**
 * Requests background/autostart permission via XDG Desktop Portal inside Flatpak.
 */
export function requestFlatpakBackgroundPortal(
  autostart: boolean,
  runner: PortalCommandRunner = defaultPortalRunner
): void {
  const args = [
    "call",
    "--session",
    "--dest",
    "org.freedesktop.portal.Desktop",
    "--object-path",
    "/org/freedesktop/portal/desktop",
    "--method",
    "org.freedesktop.portal.Background.RequestBackground",
    "",
    `{'autostart': <${autostart ? "true" : "false"}>, 'background': <true>}`,
  ];
  runner("gdbus", args);
}

/**
 * Creates or removes the XDG autostart `.desktop` entry when running natively,
 * or delegates to the XDG Background Portal inside a Flatpak sandbox.
 */
export function syncAutostartEntry(
  enabled: boolean,
  options: AutostartOptions = {}
): AutostartSyncResult {
  const desktopFile = getAutostartFilePath(options.configHome);
  const flatpakId = options.flatpakId ?? process.env.FLATPAK_ID;

  if (flatpakId) {
    requestFlatpakBackgroundPortal(enabled, options.portalRunner);
    return { supported: true, method: "flatpak-portal", path: desktopFile };
  }

  if (enabled) {
    fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
    fs.writeFileSync(desktopFile, buildAutostartDesktopEntry(options), {
      encoding: "utf8",
      mode: 0o644,
    });
  } else {
    fs.rmSync(desktopFile, { force: true });
  }

  return { supported: true, method: "xdg-file", path: desktopFile };
}

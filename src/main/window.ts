import { BrowserWindow } from "electron";
import path from "node:path";
import {
  clampZoomLevel,
  SESSION_PARTITION,
  WHATSAPP_WEB_URL,
} from "../shared/constants";
import { applyNavigationGuards } from "./security";
import {
  getWindowBounds,
  getZoomLevel,
  setWindowBounds,
  setZoomLevel,
} from "./store";
import { createAppIcon } from "./tray";

export interface MainWindowOptions {
  initialUrl?: string;
  isQuitting: () => boolean;
  shouldCloseToTray: () => boolean;
  onVisibilityChange?: () => void;
  onQuitRequested?: () => void;
}

const ZOOM_STEP = 0.5;

export function createMainWindow(options: MainWindowOptions): BrowserWindow {
  const saved = getWindowBounds();
  const initialZoom = getZoomLevel();

  const mainWindow = new BrowserWindow({
    title: "WhatsApp Desktop",
    icon: createAppIcon(128, false),
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      partition: SESSION_PARTITION,
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });

  if (saved.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.webContents.setZoomLevel(initialZoom);
  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow.webContents.setZoomLevel(getZoomLevel());
  });
  mainWindow.webContents.on("zoom-changed", (_event, zoomDirection) => {
    const delta = zoomDirection === "in" ? ZOOM_STEP : -ZOOM_STEP;
    const nextZoom = setZoomLevel(mainWindow.webContents.getZoomLevel() + delta);
    mainWindow.webContents.setZoomLevel(nextZoom);
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    options.onVisibilityChange?.();
  });

  const persistBounds = (): void => {
    if (mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const bounds = mainWindow.getNormalBounds();
    setWindowBounds({
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized,
    });
  };

  mainWindow.on("resize", persistBounds);
  mainWindow.on("move", persistBounds);
  mainWindow.on("maximize", persistBounds);
  mainWindow.on("unmaximize", persistBounds);
  mainWindow.on("show", () => options.onVisibilityChange?.());
  mainWindow.on("hide", () => options.onVisibilityChange?.());

  mainWindow.on("close", (event) => {
    persistBounds();
    if (!options.isQuitting() && options.shouldCloseToTray()) {
      event.preventDefault();
      mainWindow.hide();
      options.onVisibilityChange?.();
    }
  });

  // Support Ctrl+Q (quit) and Ctrl+/-/0 (zoom persistence) with autoHideMenuBar
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) {
      return;
    }

    const key = input.key.toLowerCase();
    if (!input.shift && key === "q") {
      event.preventDefault();
      options.onQuitRequested?.();
      return;
    }

    if (key === "=" || key === "+") {
      event.preventDefault();
      const next = setZoomLevel(
        clampZoomLevel(mainWindow.webContents.getZoomLevel() + ZOOM_STEP)
      );
      mainWindow.webContents.setZoomLevel(next);
    } else if (!input.shift && key === "-") {
      event.preventDefault();
      const next = setZoomLevel(
        clampZoomLevel(mainWindow.webContents.getZoomLevel() - ZOOM_STEP)
      );
      mainWindow.webContents.setZoomLevel(next);
    } else if (!input.shift && key === "0") {
      event.preventDefault();
      const next = setZoomLevel(0);
      mainWindow.webContents.setZoomLevel(next);
    }
  });

  applyNavigationGuards(mainWindow);
  void mainWindow.loadURL(options.initialUrl ?? WHATSAPP_WEB_URL);

  return mainWindow;
}

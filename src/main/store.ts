import Store from "electron-store";
import {
  AppPreferences,
  clampZoomLevel,
  DEFAULT_PREFERENCES,
  PreferenceKey,
} from "../shared/constants";

export interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

interface AppSettings {
  windowBounds: WindowBounds;
  preferences: AppPreferences;
  zoomLevel: number;
}

interface TypedStore<T> {
  get<K extends keyof T>(key: K): T[K];
  set<K extends keyof T>(key: K, value: T[K]): void;
}

const DEFAULT_WINDOW_BOUNDS: WindowBounds = {
  width: 1280,
  height: 820,
  isMaximized: false,
};

const VALID_PREFERENCE_KEYS = new Set<string>(Object.keys(DEFAULT_PREFERENCES));

let store: TypedStore<AppSettings> | null = null;

function getStore(): TypedStore<AppSettings> {
  if (!store) {
    // Lazily initialize after app.whenReady() and single-instance lock check.
    store = new Store<AppSettings>({
      defaults: {
        windowBounds: DEFAULT_WINDOW_BOUNDS,
        preferences: { ...DEFAULT_PREFERENCES },
        zoomLevel: 0,
      },
    }) as unknown as TypedStore<AppSettings>;
  }
  return store;
}

export function getWindowBounds(): WindowBounds {
  return { ...DEFAULT_WINDOW_BOUNDS, ...getStore().get("windowBounds") };
}

export function setWindowBounds(bounds: WindowBounds): void {
  getStore().set("windowBounds", bounds);
}

export function getZoomLevel(): number {
  return clampZoomLevel(getStore().get("zoomLevel"));
}

export function setZoomLevel(level: number): number {
  const next = clampZoomLevel(level);
  getStore().set("zoomLevel", next);
  return next;
}

export function getPreferences(): AppPreferences {
  return { ...DEFAULT_PREFERENCES, ...getStore().get("preferences") };
}

export function isPreferenceKey(key: unknown): key is PreferenceKey {
  return typeof key === "string" && VALID_PREFERENCE_KEYS.has(key);
}

export function setPreference<K extends PreferenceKey>(
  key: K,
  value: AppPreferences[K]
): AppPreferences {
  const next: AppPreferences = {
    ...getPreferences(),
    [key]: value,
  };
  getStore().set("preferences", next);
  return next;
}

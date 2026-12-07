import { Menu, NativeImage, nativeImage, Tray } from "electron";
import zlib from "node:zlib";
import { AppPreferences, PreferenceKey } from "../shared/constants";

export interface TrayServiceOptions {
  getPreferences: () => AppPreferences;
  isWindowVisible: () => boolean;
  onToggleWindow: () => void;
  onTogglePreference: (key: PreferenceKey, value: boolean) => void;
  onCheckForUpdates: () => void;
  onQuit: () => void;
}

export interface TrayController {
  updateUnreadCount: (count: number) => void;
  refreshMenu: () => void;
  destroy: () => void;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaToPng(width: number, height: number, rgba: Buffer): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function sdCircle(px: number, py: number, cx: number, cy: number, r: number): number {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdEllipse(
  px: number,
  py: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): number {
  const nx = (px - cx) / rx;
  const ny = (py - cy) / ry;
  return (Math.hypot(nx, ny) - 1) * Math.min(rx, ry);
}

function sdRotatedEllipse(
  px: number,
  py: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number
): number {
  const dx = px - cx;
  const dy = py - cy;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return sdEllipse(dx * cos + dy * sin, -dx * sin + dy * cos, 0, 0, rx, ry);
}

function sdTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): number {
  const e0x = bx - ax;
  const e0y = by - ay;
  const e1x = cx - bx;
  const e1y = cy - by;
  const e2x = ax - cx;
  const e2y = ay - cy;

  const v0x = px - ax;
  const v0y = py - ay;
  const v1x = px - bx;
  const v1y = py - by;
  const v2x = px - cx;
  const v2y = py - cy;

  const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
  const t0 = clamp01((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y));
  const t1 = clamp01((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y));
  const t2 = clamp01((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y));

  const pq0x = v0x - e0x * t0;
  const pq0y = v0y - e0y * t0;
  const pq1x = v1x - e1x * t1;
  const pq1y = v1y - e1y * t1;
  const pq2x = v2x - e2x * t2;
  const pq2y = v2y - e2y * t2;

  const s = Math.sign(e0x * e2y - e0y * e2x);
  const d0 = pq0x * pq0x + pq0y * pq0y;
  const d1 = pq1x * pq1x + pq1y * pq1y;
  const d2 = pq2x * pq2x + pq2y * pq2y;

  const s0 = s * (v0x * e0y - v0y * e0x);
  const s1 = s * (v1x * e1y - v1y * e1x);
  const s2 = s * (v2x * e2y - v2y * e2x);

  return -Math.sqrt(Math.min(d0, d1, d2)) * Math.sign(Math.min(s0, s1, s2));
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sampleIconColor(
  nx: number,
  ny: number,
  hasUnread: boolean
): [number, number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;

  const over = (sr: number, sg: number, sb: number, sa: number): void => {
    if (sa <= 0) return;
    const outA = sa + a * (1 - sa);
    if (outA <= 0) return;
    r = (sr * sa + r * a * (1 - sa)) / outA;
    g = (sg * sa + g * a * (1 - sa)) / outA;
    b = (sb * sa + b * a * (1 - sa)) / outA;
    a = outA;
  };

  // Classic WhatsApp green circular badge
  if (sdCircle(nx, ny, 0.0, 0.0, 0.90) <= 0) {
    const t = Math.max(0, Math.min(1, (ny + 0.9) / 1.8));
    over(
      0x2d * (1 - t) + 0x15 * t,
      0xe6 * (1 - t) + 0xb8 * t,
      0x71 * (1 - t) + 0x52 * t,
      1
    );
  }

  // White chat bubble outline (ring + bottom-left tail)
  const outerBubble = Math.min(
    sdCircle(nx, ny, 0.03, -0.02, 0.68),
    sdTriangle(nx, ny, -0.59, 0.59, -0.54, 0.22, -0.21, 0.53)
  );
  const innerBubble = Math.min(
    sdCircle(nx, ny, 0.03, -0.02, 0.57),
    sdTriangle(nx, ny, -0.45, 0.45, -0.42, 0.21, -0.20, 0.43)
  );
  if (Math.max(outerBubble, -innerBubble) <= 0) {
    over(255, 255, 255, 1);
  }

  // Simplified Tux centered inside the chat bubble
  const tx = nx - 0.03;
  const ty = ny + 0.02;

  const tuxHead = sdCircle(tx, ty, 0, -0.17, 0.20);
  const tuxTorso = sdEllipse(tx, ty, 0, 0.11, 0.245, 0.265);
  const leftFlipper = sdRotatedEllipse(tx, ty, -0.245, 0.07, 0.075, 0.17, -0.42);
  const rightFlipper = sdRotatedEllipse(tx, ty, 0.245, 0.07, 0.075, 0.17, 0.42);
  const tuxBody = smin(
    smin(tuxHead, tuxTorso, 0.08),
    Math.min(leftFlipper, rightFlipper),
    0.03
  );
  if (tuxBody <= 0) {
    over(0x1b, 0x1f, 0x26, 1);
  }

  if (sdEllipse(tx, ty, 0, 0.135, 0.16, 0.20) <= 0) {
    over(255, 255, 255, 1);
  }

  if (
    sdEllipse(tx, ty, -0.072, -0.195, 0.052, 0.068) <= 0 ||
    sdEllipse(tx, ty, 0.072, -0.195, 0.052, 0.068) <= 0
  ) {
    over(255, 255, 255, 1);
  }

  if (
    sdCircle(tx, ty, -0.064, -0.19, 0.025) <= 0 ||
    sdCircle(tx, ty, 0.064, -0.19, 0.025) <= 0
  ) {
    over(0x14, 0x16, 0x1c, 1);
  }

  if (
    sdEllipse(tx, ty, -0.11, 0.365, 0.092, 0.048) <= 0 ||
    sdEllipse(tx, ty, 0.11, 0.365, 0.092, 0.048) <= 0
  ) {
    over(0xff, 0xa7, 0x26, 1);
  }

  const beak = Math.min(
    sdEllipse(tx, ty, 0, -0.11, 0.072, 0.038),
    sdTriangle(tx, ty, -0.07, -0.11, 0.07, -0.11, 0, -0.035)
  );
  if (beak <= 0) {
    over(0xff, 0xb3, 0x00, 1);
  }

  // Unread red dot badge in top-right corner
  if (hasUnread) {
    if (sdCircle(nx, ny, 0.62, -0.62, 0.28) <= 0) {
      over(255, 255, 255, 1);
    }
    if (sdCircle(nx, ny, 0.62, -0.62, 0.205) <= 0) {
      over(0xff, 0x3b, 0x30, 1);
    }
  }

  return [r, g, b, a];
}

/**
 * Renders an anti-aliased WhatsApp-Tux app/tray icon at the requested pixel size.
 */
export function createAppIcon(size = 64, hasUnread = false): NativeImage {
  const ss = size <= 64 ? 4 : 2;
  const invSamples = 1 / (ss * ss);
  const rgba = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = x + (sx + 0.5) / ss;
          const py = y + (sy + 0.5) / ss;
          const [r, g, b, a] = sampleIconColor(
            (px / size) * 2 - 1,
            (py / size) * 2 - 1,
            hasUnread
          );
          sr += r * a;
          sg += g * a;
          sb += b * a;
          sa += a;
        }
      }

      const outA = sa * invSamples;
      const idx = (y * size + x) * 4;
      if (outA > 0.001) {
        rgba[idx] = Math.round(sr / sa);
        rgba[idx + 1] = Math.round(sg / sa);
        rgba[idx + 2] = Math.round(sb / sa);
        rgba[idx + 3] = Math.round(outA * 255);
      }
    }
  }

  return nativeImage.createFromBuffer(encodeRgbaToPng(size, size, rgba));
}

export function createTrayService(options: TrayServiceOptions): TrayController {
  const normalIcon = createAppIcon(32, false);
  const unreadIcon = createAppIcon(32, true);
  const tray = new Tray(normalIcon);
  let unreadCount = 0;

  const buildMenu = (): Menu => {
    const prefs = options.getPreferences();
    const visible = options.isWindowVisible();

    return Menu.buildFromTemplate([
      {
        label: visible ? "Hide WhatsApp" : "Show WhatsApp",
        click: () => options.onToggleWindow(),
      },
      { type: "separator" },
      {
        label: "Mute Notifications",
        type: "checkbox",
        checked: prefs.muteNotifications,
        click: (item) =>
          options.onTogglePreference("muteNotifications", item.checked),
      },
      {
        label: "Hide Message Preview",
        type: "checkbox",
        checked: prefs.hideMessagePreview,
        click: (item) =>
          options.onTogglePreference("hideMessagePreview", item.checked),
      },
      {
        label: "Close to Tray",
        type: "checkbox",
        checked: prefs.closeToTray,
        click: (item) => options.onTogglePreference("closeToTray", item.checked),
      },
      {
        label: "Launch on Login",
        type: "checkbox",
        checked: prefs.launchOnLogin,
        click: (item) =>
          options.onTogglePreference("launchOnLogin", item.checked),
      },
      { type: "separator" },
      {
        label: "Check for Updates",
        click: () => options.onCheckForUpdates(),
      },
      {
        label: "Quit",
        click: () => options.onQuit(),
      },
    ]);
  };

  const refreshMenu = (): void => {
    tray.setContextMenu(buildMenu());
  };

  const updateUnreadCount = (count: number): void => {
    unreadCount = Math.max(0, count);
    tray.setImage(unreadCount > 0 ? unreadIcon : normalIcon);
    tray.setToolTip(
      unreadCount > 0
        ? `WhatsApp Desktop (${unreadCount} unread)`
        : "WhatsApp Desktop"
    );
  };

  tray.setToolTip("WhatsApp Desktop");
  refreshMenu();

  tray.on("click", () => {
    options.onToggleWindow();
  });

  return {
    updateUnreadCount,
    refreshMenu,
    destroy: () => {
      if (!tray.isDestroyed()) {
        tray.destroy();
      }
    },
  };
}

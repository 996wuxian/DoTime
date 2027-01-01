import { loadWindowOpacity, setWindowOpacity } from "./windowOpacity";

export const DEFAULT_WINDOW_WIDTH = 1280;
export const DEFAULT_WINDOW_HEIGHT = 720;
export const DEFAULT_MIN_WIDTH = 1280;
export const DEFAULT_MIN_HEIGHT = 560;
export const MINIMAL_WINDOW_WIDTH = 420;
export const MINIMAL_WINDOW_HEIGHT = 680;
export const MINIMAL_MIN_WIDTH = 360;
export const MINIMAL_MIN_HEIGHT = 440;
export const MINIMAL_EDGE_MARGIN = 24;
export const MINI_WINDOW_WIDTH = 500;
export const MINI_WINDOW_HEIGHT = 80;
export const MINI_COLLAPSED_VISIBLE_HEIGHT = 12;

export const MINIMAL_MODE_STORAGE_KEY = "dotime.minimalMode";
export const MINIMAL_ALWAYS_ON_TOP_STORAGE_KEY = "dotime.minimalAlwaysOnTop";
export const MINIMAL_WINDOW_BOUNDS_STORAGE_KEY = "dotime.minimalWindowBounds";

export type WindowModeReturnTarget = "normal" | "minimal";

export interface WindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

interface WorkAreaBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

let miniMoveToken = 0;
let lastNormalWindowBounds: WindowBounds | null = null;

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value);
    }
  } catch {
    /* ignore storage errors */
  }
}

export function loadMinimalModePreference(): boolean {
  return readStorage(MINIMAL_MODE_STORAGE_KEY) === "1";
}

export function saveMinimalModePreference(enabled: boolean): void {
  writeStorage(MINIMAL_MODE_STORAGE_KEY, enabled ? "1" : "0");
}

export function loadMinimalAlwaysOnTop(): boolean {
  return readStorage(MINIMAL_ALWAYS_ON_TOP_STORAGE_KEY) === "1";
}

export function saveMinimalAlwaysOnTop(enabled: boolean): void {
  writeStorage(MINIMAL_ALWAYS_ON_TOP_STORAGE_KEY, enabled ? "1" : "0");
}

function isValidNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function loadMinimalWindowBounds(): WindowBounds | null {
  const raw = readStorage(MINIMAL_WINDOW_BOUNDS_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WindowBounds>;
    if (!isValidNumber(parsed.width) || !isValidNumber(parsed.height)) {
      return null;
    }
    if (parsed.width < MINIMAL_MIN_WIDTH || parsed.height < MINIMAL_MIN_HEIGHT) {
      return null;
    }
    return {
      width: Math.round(parsed.width),
      height: Math.round(parsed.height),
      ...(isValidNumber(parsed.x) && isValidNumber(parsed.y)
        ? { x: Math.round(parsed.x), y: Math.round(parsed.y) }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveMinimalWindowBounds(bounds: WindowBounds): void {
  const normalized: WindowBounds = {
    width: Math.max(MINIMAL_MIN_WIDTH, Math.round(bounds.width)),
    height: Math.max(MINIMAL_MIN_HEIGHT, Math.round(bounds.height)),
    ...(isValidNumber(bounds.x) && isValidNumber(bounds.y)
      ? { x: Math.round(bounds.x), y: Math.round(bounds.y) }
      : {}),
  };
  writeStorage(MINIMAL_WINDOW_BOUNDS_STORAGE_KEY, JSON.stringify(normalized));
}

export function clampMinimalWindowBounds(
  saved: WindowBounds | null,
  workArea: WorkAreaBounds,
): Required<WindowBounds> {
  const maxWidth = Math.max(MINIMAL_MIN_WIDTH, Math.floor(workArea.width));
  const maxHeight = Math.max(MINIMAL_MIN_HEIGHT, Math.floor(workArea.height));
  const width = Math.min(
    maxWidth,
    Math.max(MINIMAL_MIN_WIDTH, Math.round(saved?.width ?? MINIMAL_WINDOW_WIDTH)),
  );
  const height = Math.min(
    maxHeight,
    Math.max(MINIMAL_MIN_HEIGHT, Math.round(saved?.height ?? MINIMAL_WINDOW_HEIGHT)),
  );

  const defaultX = Math.max(
    workArea.x,
    workArea.x + workArea.width - width - MINIMAL_EDGE_MARGIN,
  );
  const defaultY = Math.max(
    workArea.y,
    workArea.y + Math.round((workArea.height - height) / 2),
  );

  const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);

  const rawX = isValidNumber(saved?.x) ? saved.x : defaultX;
  const rawY = isValidNumber(saved?.y) ? saved.y : defaultY;

  return {
    width,
    height,
    x: Math.min(maxX, Math.max(workArea.x, Math.round(rawX))),
    y: Math.min(maxY, Math.max(workArea.y, Math.round(rawY))),
  };
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function captureCurrentMinimalWindowBounds(): Promise<void> {
  try {
    const { currentMonitor, getCurrentWindow } = await import("@tauri-apps/api/window");
    const appWindow = getCurrentWindow();
    if (await appWindow.isMaximized()) return;
    const monitor = await currentMonitor();
    const scaleFactor = monitor?.scaleFactor ?? (await appWindow.scaleFactor());
    const [size, position] = await Promise.all([
      appWindow.innerSize(),
      appWindow.outerPosition(),
    ]);
    const logicalSize = size.toLogical(scaleFactor);
    const logicalPosition = position.toLogical(scaleFactor);
    if (
      logicalSize.width >= MINIMAL_MIN_WIDTH &&
      logicalSize.height >= MINIMAL_MIN_HEIGHT
    ) {
      saveMinimalWindowBounds({
        width: logicalSize.width,
        height: logicalSize.height,
        x: logicalPosition.x,
        y: logicalPosition.y,
      });
    }
  } catch {
    /* browser */
  }
}

export async function captureCurrentNormalWindowBounds(): Promise<void> {
  try {
    const { currentMonitor, getCurrentWindow } = await import("@tauri-apps/api/window");
    const appWindow = getCurrentWindow();
    if (await appWindow.isMaximized()) return;
    const monitor = await currentMonitor();
    const scaleFactor = monitor?.scaleFactor ?? (await appWindow.scaleFactor());
    const [size, position] = await Promise.all([
      appWindow.innerSize(),
      appWindow.outerPosition(),
    ]);
    const logicalSize = size.toLogical(scaleFactor);
    const logicalPosition = position.toLogical(scaleFactor);
    if (
      logicalSize.width >= DEFAULT_MIN_WIDTH &&
      logicalSize.height >= DEFAULT_MIN_HEIGHT
    ) {
      lastNormalWindowBounds = {
        width: Math.round(logicalSize.width),
        height: Math.round(logicalSize.height),
        x: Math.round(logicalPosition.x),
        y: Math.round(logicalPosition.y),
      };
    }
  } catch {
    /* browser */
  }
}

export async function enterMinimalWindowMode(options?: {
  alwaysOnTop?: boolean;
  captureNormalBounds?: boolean;
}): Promise<void> {
  miniMoveToken += 1;

  try {
    const {
      currentMonitor,
      getCurrentWindow,
      LogicalPosition,
      LogicalSize,
    } = await import("@tauri-apps/api/window");

    const appWindow = getCurrentWindow();
    if (options?.captureNormalBounds) {
      await captureCurrentNormalWindowBounds();
    }
    try {
      if (await appWindow.isMaximized()) {
        await appWindow.unmaximize();
      }
    } catch {
      /* ignore unmaximize in mocks/browser */
    }

    const monitor = await currentMonitor();
    await appWindow.setMinSize(
      new LogicalSize(MINIMAL_MIN_WIDTH, MINIMAL_MIN_HEIGHT),
    );

    const savedBounds = loadMinimalWindowBounds();
    if (monitor) {
      const workPosition = monitor.workArea.position.toLogical(
        monitor.scaleFactor,
      );
      const workSize = monitor.workArea.size.toLogical(monitor.scaleFactor);
      const target = clampMinimalWindowBounds(savedBounds, {
        x: workPosition.x,
        y: workPosition.y,
        width: workSize.width,
        height: workSize.height,
      });
      await appWindow.setSize(new LogicalSize(target.width, target.height));
      await appWindow.setPosition(new LogicalPosition(target.x, target.y));
    } else {
      await appWindow.setSize(
        new LogicalSize(
          savedBounds?.width ?? MINIMAL_WINDOW_WIDTH,
          savedBounds?.height ?? MINIMAL_WINDOW_HEIGHT,
        ),
      );
    }

    await appWindow.setAlwaysOnTop(
      options?.alwaysOnTop ?? loadMinimalAlwaysOnTop(),
    );
    await setWindowOpacity(1);
  } catch {
    /* browser */
  }
}

export async function setMinimalWindowAlwaysOnTop(
  alwaysOnTop: boolean,
): Promise<void> {
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const appWindow = getCurrentWindow();
    await appWindow.setAlwaysOnTop(alwaysOnTop);
    await setWindowOpacity(1);
  } catch {
    /* browser */
  }
}

export async function exitMinimalWindowMode(): Promise<void> {
  miniMoveToken += 1;

  try {
    const {
      currentMonitor,
      getCurrentWindow,
      LogicalPosition,
      LogicalSize,
    } = await import("@tauri-apps/api/window");

    await captureCurrentMinimalWindowBounds();

    const appWindow = getCurrentWindow();
    try {
      if (await appWindow.isMaximized()) {
        await appWindow.unmaximize();
      }
    } catch {
      /* ignore unmaximize in mocks/browser */
    }

    await appWindow.setAlwaysOnTop(false);
    await appWindow.setMinSize(
      new LogicalSize(DEFAULT_MIN_WIDTH, DEFAULT_MIN_HEIGHT),
    );

    const monitor = await currentMonitor();
    if (lastNormalWindowBounds && monitor) {
      const workPosition = monitor.workArea.position.toLogical(
        monitor.scaleFactor,
      );
      const workSize = monitor.workArea.size.toLogical(monitor.scaleFactor);
      const width = Math.max(
        DEFAULT_MIN_WIDTH,
        Math.min(Math.floor(workSize.width), lastNormalWindowBounds.width),
      );
      const height = Math.max(
        DEFAULT_MIN_HEIGHT,
        Math.min(Math.floor(workSize.height), lastNormalWindowBounds.height),
      );
      const maxX = Math.max(workPosition.x, workPosition.x + workSize.width - width);
      const maxY = Math.max(workPosition.y, workPosition.y + workSize.height - height);
      await appWindow.setSize(new LogicalSize(width, height));
      if (
        isValidNumber(lastNormalWindowBounds.x) &&
        isValidNumber(lastNormalWindowBounds.y)
      ) {
        await appWindow.setPosition(
          new LogicalPosition(
            Math.min(maxX, Math.max(workPosition.x, lastNormalWindowBounds.x)),
            Math.min(maxY, Math.max(workPosition.y, lastNormalWindowBounds.y)),
          ),
        );
      } else {
        await appWindow.center();
      }
    } else {
      await appWindow.setSize(
        new LogicalSize(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT),
      );
      await appWindow.center();
    }

    await setWindowOpacity(1);
  } catch {
    /* browser */
  }
}

export async function enterMiniWindowMode() {
  try {
    const {
      currentMonitor,
      getCurrentWindow,
      LogicalPosition,
      LogicalSize,
    } = await import("@tauri-apps/api/window");

    const window = getCurrentWindow();
    const monitor = await currentMonitor();
    await window.setMinSize(
      new LogicalSize(MINI_WINDOW_WIDTH, MINI_WINDOW_HEIGHT),
    );
    await window.setSize(new LogicalSize(MINI_WINDOW_WIDTH, MINI_WINDOW_HEIGHT));
    await window.setAlwaysOnTop(true);

    if (monitor) {
      const workPosition = monitor.workArea.position.toLogical(
        monitor.scaleFactor,
      );
      const workSize = monitor.workArea.size.toLogical(monitor.scaleFactor);
      await window.setPosition(
        new LogicalPosition(
          workPosition.x + (workSize.width - MINI_WINDOW_WIDTH) / 2,
          workPosition.y,
        ),
      );
    }
    // 置顶和调整窗口样式会重置 Windows 的原生透明效果，最后重新应用偏好。
    await setWindowOpacity(loadWindowOpacity());
  } catch {
    /* browser */
  }
}

async function setMiniWindowCollapsed(collapsed: boolean) {
  const token = ++miniMoveToken;

  try {
    const { currentMonitor, getCurrentWindow, LogicalPosition } = await import(
      "@tauri-apps/api/window"
    );

    const window = getCurrentWindow();
    const monitor = await currentMonitor();
    if (!monitor) return;

    const workPosition = monitor.workArea.position.toLogical(
      monitor.scaleFactor,
    );
    const currentPosition = (await window.outerPosition()).toLogical(
      monitor.scaleFactor,
    );
    const targetY = collapsed
      ? workPosition.y - MINI_WINDOW_HEIGHT + MINI_COLLAPSED_VISIBLE_HEIGHT
      : workPosition.y;
    const startY = currentPosition.y;
    if (Math.abs(startY - targetY) < 1) return;

    for (let step = 1; step <= 8; step += 1) {
      if (token !== miniMoveToken) return;
      const progress = step / 8;
      const eased = 1 - (1 - progress) * (1 - progress);
      await window.setPosition(
        new LogicalPosition(
          currentPosition.x,
          startY + (targetY - startY) * eased,
        ),
      );
      await delay(12);
    }
  } catch {
    /* browser */
  }
}

export function collapseMiniWindowMode() {
  return setMiniWindowCollapsed(true);
}

export function revealMiniWindowMode() {
  return setMiniWindowCollapsed(false);
}

export async function ensureDefaultWindowMode() {
  try {
    const { getCurrentWindow, LogicalSize } = await import(
      "@tauri-apps/api/window"
    );

    const window = getCurrentWindow();
    await window.setAlwaysOnTop(false);
    await window.setMinSize(new LogicalSize(DEFAULT_MIN_WIDTH, DEFAULT_MIN_HEIGHT));
  } catch {
    /* browser */
  }
}

export async function exitMiniWindowMode(
  returnTo: WindowModeReturnTarget = "normal",
  options?: { minimalAlwaysOnTop?: boolean },
) {
  miniMoveToken += 1;

  if (returnTo === "minimal") {
    await enterMinimalWindowMode({
      alwaysOnTop: options?.minimalAlwaysOnTop,
    });
    return;
  }

  try {
    const { getCurrentWindow, LogicalSize } = await import(
      "@tauri-apps/api/window"
    );

    const window = getCurrentWindow();
    await window.setAlwaysOnTop(false);
    await window.setMinSize(new LogicalSize(DEFAULT_MIN_WIDTH, DEFAULT_MIN_HEIGHT));
    await window.setSize(new LogicalSize(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT));
    await window.center();
    // 主窗口恢复不透明，但保留用户对悬浮窗口的设置。
    await setWindowOpacity(1);
  } catch {
    /* browser */
  }
}

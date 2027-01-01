import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import {
  DEFAULT_MIN_HEIGHT,
  DEFAULT_MIN_WIDTH,
  MINIMAL_EDGE_MARGIN,
  MINIMAL_MIN_HEIGHT,
  MINIMAL_MIN_WIDTH,
  MINIMAL_WINDOW_HEIGHT,
  MINIMAL_WINDOW_WIDTH,
  clampMinimalWindowBounds,
  enterMinimalWindowMode,
  enterMiniWindowMode,
  exitMinimalWindowMode,
  exitMiniWindowMode,
  loadMinimalAlwaysOnTop,
  loadMinimalModePreference,
  loadMinimalWindowBounds,
  saveMinimalAlwaysOnTop,
  saveMinimalModePreference,
  saveMinimalWindowBounds,
} from "./windowMode";
import { loadWindowOpacity, saveWindowOpacity } from "./windowOpacity";

describe("floating window opacity across mode changes", () => {
  let nativeOpacity: number;
  let commands: string[];
  let payloads: Array<{ command: string; payload: unknown }>;

  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    vi.stubGlobal("window", new EventTarget());
    nativeOpacity = 1;
    commands = [];
    payloads = [];
    mockWindows("main");
    // Keep the real window-mode and preference code; replace only native IPC.
    mockIPC((command, payload) => {
      commands.push(command);
      payloads.push({ command, payload });
      if (command === "plugin:window|current_monitor") {
        return {
          name: "test-monitor", scaleFactor: 1,
          position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 },
          workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } },
        };
      }
      if (command === "plugin:window|is_maximized") {
        return false;
      }
      if (command === "plugin:window|scale_factor") {
        return 1;
      }
      if (command === "plugin:window|inner_size") {
        return { width: 1280, height: 720 };
      }
      if (command === "plugin:window|outer_position") {
        return { x: 320, y: 160 };
      }
      // Windows style changes clear the native layered-window opacity.
      if (command.startsWith("plugin:window|")) nativeOpacity = 1;
      if (command === "set_window_opacity") {
        nativeOpacity = (payload as { opacity: number }).opacity;
      }
    });
  });

  afterEach(() => {
    clearMocks();
    vi.unstubAllGlobals();
  });

  it.each([0.35, 0.6, 1])("restores %s opacity after exiting and re-entering top mode", async (opacity) => {
    saveWindowOpacity(opacity);

    await enterMiniWindowMode();
    expect(nativeOpacity).toEqual(opacity);
    expect(commands[commands.length - 1]).toEqual("set_window_opacity");

    await exitMiniWindowMode();
    expect(nativeOpacity).toEqual(1);
    expect(loadWindowOpacity()).toEqual(opacity);

    await enterMiniWindowMode();
    expect(nativeOpacity).toEqual(opacity);
    expect(loadWindowOpacity()).toEqual(opacity);
  });

  it("reads the latest saved preference when pinning again", async () => {
    saveWindowOpacity(0.6);
    await enterMiniWindowMode();
    await exitMiniWindowMode();
    saveWindowOpacity(0.8);

    await enterMiniWindowMode();

    expect(nativeOpacity).toEqual(0.8);
    expect(commands[commands.length - 1]).toEqual("set_window_opacity");
  });

  it("persists minimal mode preferences and clamps saved bounds into monitor workArea", () => {
    expect(loadMinimalModePreference()).toBe(false);
    expect(loadMinimalAlwaysOnTop()).toBe(false);

    saveMinimalModePreference(true);
    saveMinimalAlwaysOnTop(true);
    expect(loadMinimalModePreference()).toBe(true);
    expect(loadMinimalAlwaysOnTop()).toBe(true);

    saveMinimalWindowBounds({ width: 460, height: 700, x: 3200, y: 1800 });
    expect(loadMinimalWindowBounds()).toEqual({ width: 460, height: 700, x: 3200, y: 1800 });

    const defaultPlaced = clampMinimalWindowBounds(null, {
      x: 0,
      y: 0,
      width: 1920,
      height: 1040,
    });
    expect(defaultPlaced).toEqual({
      width: MINIMAL_WINDOW_WIDTH,
      height: MINIMAL_WINDOW_HEIGHT,
      x: 1920 - MINIMAL_WINDOW_WIDTH - MINIMAL_EDGE_MARGIN,
      y: Math.round((1040 - MINIMAL_WINDOW_HEIGHT) / 2),
    });

    const clamped = clampMinimalWindowBounds(
      { width: 460, height: 700, x: 3200, y: 1800 },
      { x: 0, y: 0, width: 1920, height: 1040 },
    );
    expect(clamped).toEqual({
      width: 460,
      height: 700,
      x: 1920 - 460,
      y: 1040 - 700,
    });
  });

  it("enters and exits minimal window mode cleanly and supports returning from mini mode", async () => {
    saveWindowOpacity(0.5);
    await enterMinimalWindowMode({ alwaysOnTop: true, captureNormalBounds: true });

    const minSizeCalls = payloads.filter((entry) => entry.command === "plugin:window|set_min_size");
    expect(JSON.parse(JSON.stringify(minSizeCalls[minSizeCalls.length - 1]?.payload))).toMatchObject({
      value: { Logical: { width: MINIMAL_MIN_WIDTH, height: MINIMAL_MIN_HEIGHT } },
    });
    const alwaysOnTopCalls = payloads.filter((entry) => entry.command === "plugin:window|set_always_on_top");
    expect(alwaysOnTopCalls[alwaysOnTopCalls.length - 1]?.payload).toMatchObject({
      value: true,
    });
    expect(nativeOpacity).toBe(1);

    await enterMiniWindowMode();
    expect(nativeOpacity).toBe(0.5);

    await exitMiniWindowMode("minimal", { minimalAlwaysOnTop: true });
    const latestMinSize = payloads
      .filter((entry) => entry.command === "plugin:window|set_min_size")
      .pop();
    expect(JSON.parse(JSON.stringify(latestMinSize?.payload))).toMatchObject({
      value: { Logical: { width: MINIMAL_MIN_WIDTH, height: MINIMAL_MIN_HEIGHT } },
    });
    expect(nativeOpacity).toBe(1);

    await exitMinimalWindowMode();
    const restoredMinSize = payloads
      .filter((entry) => entry.command === "plugin:window|set_min_size")
      .pop();
    expect(JSON.parse(JSON.stringify(restoredMinSize?.payload))).toMatchObject({
      value: { Logical: { width: DEFAULT_MIN_WIDTH, height: DEFAULT_MIN_HEIGHT } },
    });
    const restoredTopmost = payloads
      .filter((entry) => entry.command === "plugin:window|set_always_on_top")
      .pop();
    expect(restoredTopmost?.payload).toMatchObject({ value: false });
  });
});

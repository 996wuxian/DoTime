import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AppUpdateSettings } from "./AppUpdateSettings";
import { SettingsDialogContent } from "./SettingsButton";
import { THEME_ACCENT_PRESETS } from "../utils/theme";
import type { useAppUpdates } from "../hooks/useAppUpdates";

const mockUpdates: ReturnType<typeof useAppUpdates> = {
  status: "idle",
  info: null,
  progress: null,
  error: null,
  check: vi.fn(),
  applyUpdate: vi.fn(),
  openReleasePage: vi.fn(),
};

describe("SettingsDialogContent 主题色配置", () => {
  it("渲染预设主题色网格、自定义取色器与 Hex 输入框", () => {
    const html = renderToStaticMarkup(
      <SettingsDialogContent
        onClose={vi.fn()}
        updates={mockUpdates}
        titleId="settings-title"
      />,
    );

    expect(html).toContain("主题色");
    expect(html).toContain('aria-label="预设主题色"');
    expect(html).toContain('aria-label="自定义主题色取色器"');
    expect(html).toContain('aria-label="自定义主题色色值"');
    for (const preset of THEME_ACCENT_PRESETS) {
      expect(html).toContain(preset.label);
    }
    expect(html).toContain("恢复默认");
  });
});

describe("应用内更新", () => {
  const updates = {
    ...mockUpdates,
    info: {
      currentVersion: "1.8.5",
      latestVersion: "1.8.6",
      hasUpdate: true,
      releaseUrl: "https://github.com/996wuxian/DoTime/releases/tag/v1.8.6",
    },
  };

  it("有新版本时提供直接安装和 GitHub 下载入口", () => {
    const html = renderToStaticMarkup(<AppUpdateSettings updates={{ ...updates, status: "available" }} />);
    expect(html).toContain("发现新版本 v1.8.6");
    expect(html).toContain("下载并安装");
    expect(html).toContain("前往 GitHub 下载");
  });

  it("安装失败后保留重试入口并显示错误", () => {
    const html = renderToStaticMarkup(<AppUpdateSettings updates={{
      ...updates, status: "error", error: "更新包签名校验失败，已阻止安装。",
    }} />);
    expect(html).toContain("重试更新");
    expect(html).toContain("更新包签名校验失败");
  });
});

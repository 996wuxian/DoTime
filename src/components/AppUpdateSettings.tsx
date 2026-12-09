import { useEffect, useRef } from "react";
import type { useAppUpdates } from "../hooks/useAppUpdates";
import { IconCircleCheck, IconDownload } from "./icons";

export function AppUpdateSettings({ updates }: { updates: ReturnType<typeof useAppUpdates> }) {
  const { status, info, progress, error } = updates;
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (status !== "idle") sectionRef.current?.scrollIntoView({ block: "nearest" });
  }, [status]);

  const busy = status === "checking" || status === "downloading" || status === "installing";
  const percent = progress && progress.totalBytes > 0
    ? Math.min(100, Math.floor(progress.downloadedBytes / progress.totalBytes * 100))
    : undefined;
  const message = status === "checking"
    ? "正在检查 GitHub 最新版本…"
    : status === "current"
      ? "当前已是最新版本"
      : status === "installing"
        ? "正在启动安装程序…"
        : info?.hasUpdate
          ? `发现新版本 v${info.latestVersion}`
          : "检查 GitHub 上的最新正式版本";

  return (
    <section ref={sectionRef} className="settings-update" aria-labelledby="settings-update-title">
      <div className="settings-update__heading">
        <div>
          <h3 id="settings-update-title">版本更新</h3>
          <p>当前版本 v{__APP_VERSION__}</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void updates.check()}>
          {status === "checking" ? "检查中…" : "检查更新"}
        </button>
      </div>

      <div className={`settings-update__status ${status === "current" ? "is-current" : ""}`} role="status" aria-live="polite">
        {status === "current" && <IconCircleCheck size={16} />}
        <span>{message}</span>
      </div>

      {info?.hasUpdate && (
        <p className="settings-update__hint">更新包校验通过后会开始安装。安装期间 doTime 会关闭，完成后自动重开。</p>
      )}

      {status === "downloading" && (
        <div className="settings-update__progress">
          <div><span>正在下载并校验更新包…</span>{percent != null && <span>{percent}%</span>}</div>
          <progress aria-label="安装包下载进度" max={100} value={percent} />
        </div>
      )}

      {error && <p className="settings-update__error" role="alert">{error}</p>}

      <div className="settings-update__actions">
        {info?.hasUpdate && (
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void updates.applyUpdate()}>
            <IconDownload size={15} />
            {status === "downloading" ? "正在下载…" : status === "installing" ? "正在安装…" : status === "error" ? "重试更新" : "下载并安装"}
          </button>
        )}
        <button type="button" className="settings-update__link" onClick={() => void updates.openReleasePage()}>
          前往 GitHub 下载
        </button>
      </div>
    </section>
  );
}

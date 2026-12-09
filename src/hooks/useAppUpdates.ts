import { useCallback, useEffect, useRef, useState } from "react";
import { isBackupRestoreInProgress } from "../data/backupRestore";
import { mirrorAllDataFiles } from "../data/fileStorage";
import {
  UPDATE_PROGRESS_EVENT,
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  isDesktopApp,
  openUpdateReleasePage,
  type UpdateDownloadProgress,
  type UpdateInfo,
} from "../utils/appUpdates";

type UpdateStatus = "idle" | "checking" | "current" | "available" | "downloading" | "installing" | "error";

function errorMessage(error: unknown, fallback: string) {
  return typeof error === "string" ? error : error instanceof Error ? error.message : fallback;
}

export function useAppUpdates() {
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (isDesktopApp()) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const stop = await listen<UpdateDownloadProgress>(UPDATE_PROGRESS_EVENT, (event) => {
          if (!disposed) setProgress(event.payload);
        });
        if (disposed) stop();
        else unlisten = stop;
      }).catch(() => {
        // The download still works when progress events are unavailable.
      });
    }
    return () => {
      disposed = true;
      mounted.current = false;
      unlisten?.();
    };
  }, []);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setStatus("checking");
    setInfo(null);
    setProgress(null);
    setError(null);
    try {
      const result = await checkForUpdates();
      if (!mounted.current) return;
      setInfo(result);
      setStatus(result.hasUpdate ? "available" : "current");
    } catch (error) {
      if (!mounted.current) return;
      setError(errorMessage(error, "无法检查更新，请前往 GitHub 发布页查看。"));
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (isDesktopApp()) void check();
  }, [check]);

  const applyUpdate = useCallback(async () => {
    if (busy.current || !info?.hasUpdate) return;
    const version = info.latestVersion;
    busy.current = true;
    setStatus("downloading");
    setProgress(null);
    setError(null);
    try {
      await downloadUpdate(version);
      if (!mounted.current) return;
      if (isBackupRestoreInProgress()) {
        throw new Error("正在恢复备份，请在恢复完成后重试更新。");
      }
      setStatus("installing");
      try {
        await mirrorAllDataFiles();
      } catch {
        throw new Error("保存待办和模板文件失败，请确认数据目录可写后重试更新。");
      }
      if (!mounted.current) return;
      if (isBackupRestoreInProgress()) {
        throw new Error("正在恢复备份，请在恢复完成后重试更新。");
      }
      await installUpdate(version);
    } catch (error) {
      if (!mounted.current) return;
      setError(errorMessage(error, "更新未能完成，请前往 GitHub 下载。"));
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, [info]);

  const openReleasePage = useCallback(async () => {
    try {
      await openUpdateReleasePage(info?.releaseUrl);
    } catch {
      if (mounted.current) setError("无法打开浏览器，请访问 github.com/996wuxian/DoTime/releases 下载。");
    }
  }, [info]);

  return { status, info, progress, error, check, applyUpdate, openReleasePage };
}

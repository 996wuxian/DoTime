use semver::Version;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::async_runtime::Mutex;
use tauri::{Emitter, Manager};
use tauri_plugin_updater::{Error as UpdaterError, Update, UpdaterExt};

const RELEASES_URL: &str = "https://github.com/996wuxian/DoTime/releases";
const ASSET_URL_PREFIX: &str = "https://github.com/996wuxian/DoTime/releases/download/";
const API_ASSET_PREFIX: &str = "https://api.github.com/repos/996wuxian/DoTime/releases/assets/";
const DOWNLOAD_PROGRESS_EVENT: &str = "dotime-update-download-progress";
const BUSY_MESSAGE: &str = "正在处理应用更新，请稍候。";

#[derive(Default)]
pub struct UpdateState(Mutex<Option<PendingUpdate>>);

struct PendingUpdate {
    update: Update,
    verified_bytes: Option<Arc<Vec<u8>>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current_version: String,
    latest_version: String,
    has_update: bool,
    release_url: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgress {
    downloaded_bytes: u64,
    total_bytes: u64,
}

fn is_new_stable_release(current: &Version, latest: &Version) -> bool {
    latest.pre.is_empty() && latest.cmp_precedence(current).is_gt()
}

fn is_release_asset(url: &str, version: &str) -> bool {
    if let Some(asset_id) = url.strip_prefix(API_ASSET_PREFIX) {
        return !asset_id.is_empty() && asset_id.bytes().all(|byte| byte.is_ascii_digit());
    }
    let prefix = format!("{ASSET_URL_PREFIX}v{version}/");
    url.strip_prefix(&prefix)
        .is_some_and(|name| !name.is_empty())
}

fn format_updater_error(error: UpdaterError) -> String {
    match error {
        UpdaterError::ReleaseNotFound => "暂未发布支持应用内安装的版本，请前往 GitHub 发布页查看。",
        UpdaterError::TargetNotFound(_) | UpdaterError::TargetsNotFound(_) => {
            "此版本没有适合当前系统的自动更新包，请前往 GitHub 下载。"
        }
        UpdaterError::Minisign(_)
        | UpdaterError::Base64(_)
        | UpdaterError::SignatureUtf8(_)
        | UpdaterError::SignedVersionMismatch { .. }
        | UpdaterError::MissingSignedVersion => "更新包签名校验失败，已阻止安装。",
        UpdaterError::Reqwest(ref request) => {
            match request.status().map(|status| status.as_u16()) {
                Some(403 | 429) => "GitHub 暂时限制了更新请求，请稍后重试。",
                Some(_) => "GitHub 暂时无法提供更新，请稍后重试或前往发布页。",
                None => "无法连接 GitHub，请检查网络或前往发布页。",
            }
        }
        UpdaterError::Network(_) => "下载更新包失败，请重试或前往 GitHub 下载。",
        _ => "更新未能完成，请重试或前往 GitHub 下载安装包。",
    }
    .into()
}

#[tauri::command]
pub async fn check_for_updates(app: tauri::AppHandle) -> Result<UpdateInfo, String> {
    let state = app.state::<UpdateState>();
    let mut pending = state.0.try_lock().map_err(|_| BUSY_MESSAGE.to_owned())?;
    *pending = None;

    let current_version = app.package_info().version.to_string();
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(25))
        .configure_client(|client| {
            client
                .https_only(true)
                .connect_timeout(Duration::from_secs(15))
        })
        .version_comparator(|current, release| is_new_stable_release(&current, &release.version))
        .build()
        .map_err(format_updater_error)?;

    let Some(mut update) = updater.check().await.map_err(format_updater_error)? else {
        return Ok(UpdateInfo {
            latest_version: current_version.clone(),
            current_version,
            has_update: false,
            release_url: RELEASES_URL.into(),
        });
    };

    if !is_release_asset(update.download_url.as_str(), &update.version) {
        return Err("更新包地址与 DoTime 的 GitHub 发布仓库不匹配。".into());
    }
    update.timeout = Some(Duration::from_secs(30 * 60));

    let info = UpdateInfo {
        current_version,
        latest_version: update.version.clone(),
        has_update: true,
        release_url: format!("{RELEASES_URL}/tag/v{}", update.version),
    };
    *pending = Some(PendingUpdate {
        update,
        verified_bytes: None,
    });
    Ok(info)
}

impl PendingUpdate {
    fn for_version<'a>(
        pending: &'a mut Option<Self>,
        version: &str,
    ) -> Result<&'a mut Self, String> {
        pending
            .as_mut()
            .filter(|pending| pending.update.version == version)
            .ok_or_else(|| "版本信息已变更，请重新检查更新。".into())
    }
}

#[tauri::command]
pub async fn download_update(
    app: tauri::AppHandle,
    window: tauri::Window,
    version: String,
) -> Result<(), String> {
    let state = app.state::<UpdateState>();
    let mut guard = state.0.try_lock().map_err(|_| BUSY_MESSAGE.to_owned())?;
    let pending = PendingUpdate::for_version(&mut guard, &version)?;
    if pending.verified_bytes.is_some() {
        return Ok(());
    }
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut downloaded = 0;
    let bytes = pending
        .update
        .download(
            |chunk_len, content_length| {
                downloaded += chunk_len as u64;
                if last_emit.elapsed() >= Duration::from_millis(200) {
                    let _ = window.emit(
                        DOWNLOAD_PROGRESS_EVENT,
                        DownloadProgress {
                            downloaded_bytes: downloaded,
                            total_bytes: content_length.unwrap_or(0),
                        },
                    );
                    last_emit = Instant::now();
                }
            },
            || {},
        )
        .await
        .map_err(format_updater_error)?;
    let size = bytes.len() as u64;
    let _ = window.emit(
        DOWNLOAD_PROGRESS_EVENT,
        DownloadProgress {
            downloaded_bytes: size,
            total_bytes: size,
        },
    );
    pending.verified_bytes = Some(Arc::new(bytes));
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    window: tauri::Window,
    version: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请在 doTime 主窗口安装更新。".into());
    }
    let state = app.state::<UpdateState>();
    let mut guard = state.0.try_lock().map_err(|_| BUSY_MESSAGE.to_owned())?;
    let pending = PendingUpdate::for_version(&mut guard, &version)?;
    let bytes = pending
        .verified_bytes
        .clone()
        .ok_or("请先下载并校验更新包。")?;
    let update = pending.update.clone();

    tauri::async_runtime::spawn_blocking(move || update.install(bytes.as_slice()))
        .await
        .map_err(|_| "无法启动安装程序，请重试或前往 GitHub 下载。".to_owned())?
        .map_err(|_| "自动安装未能启动，请重试或前往 GitHub 下载安装包。".to_owned())?;

    #[cfg(not(windows))]
    app.restart();

    #[cfg(windows)]
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_offers_newer_stable_versions() {
        for (current, latest, expected) in [
            ("1.9.0", "1.10.0", true),
            ("1.8.5", "1.8.5", false),
            ("1.8.5", "1.8.4", false),
            ("1.8.5", "1.8.6-beta.1", false),
            ("1.8.5-beta.1", "1.8.5", true),
            ("1.8.5+local", "1.8.5+github", false),
        ] {
            assert_eq!(
                is_new_stable_release(
                    &Version::parse(current).unwrap(),
                    &Version::parse(latest).unwrap()
                ),
                expected,
                "{current} -> {latest}"
            );
        }
    }

    #[test]
    fn accepts_tauri_action_asset_urls_and_same_version_browser_urls() {
        let version = "1.8.6";
        for url in [
            "https://api.github.com/repos/996wuxian/DoTime/releases/assets/12345",
            "https://github.com/996wuxian/DoTime/releases/download/v1.8.6/doTime_1.8.6_x64-setup.exe",
        ] {
            assert!(is_release_asset(url, version), "{url}");
        }
        for url in [
            "https://api.github.com/repos/996wuxian/DoTime/releases/assets/",
            "https://api.github.com/repos/996wuxian/DoTime/releases/assets/12345/extra",
            "https://api.github.com/repos/996wuxian/easygit/releases/assets/12345",
            "https://github.com/996wuxian/DoTime/releases/download/v1.8.5/doTime_1.8.5_x64-setup.exe",
        ] {
            assert!(!is_release_asset(url, version), "{url}");
        }
    }

    #[test]
    fn distinguishes_missing_manifest_and_failed_signature() {
        assert!(format_updater_error(UpdaterError::ReleaseNotFound).contains("暂未发布"));
        assert!(format_updater_error(UpdaterError::MissingSignedVersion).contains("签名校验失败"));
    }
}

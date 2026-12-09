use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{
    mpsc::{self, Receiver, RecvTimeoutError, Sender},
    Mutex,
};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

mod auto_backup;
mod pinned_layout;
mod pinned_surface;
mod reminder_window;
mod sticky_notes;
mod updates;

const MINI_OPACITY_MIN: f64 = 0.35;
const MINI_OPACITY_MAX: f64 = 1.0;
const MINI_SUBTASKS_WINDOW_WIDTH: f64 = 460.0;
const MINI_SUBTASKS_WINDOW_HEIGHT: f64 = 96.0;
const MINI_SUBTASKS_WINDOW_MAX_HEIGHT: f64 = 320.0;
const MINI_SUBTASKS_WINDOW_ROW_HEIGHT: f64 = 56.0;
const MINI_SUBTASKS_WINDOW_VERTICAL_CHROME: f64 = 22.0;
const MINI_SUBTASKS_WINDOW_MARGIN: f64 = 4.0;
const MINI_SUBTASKS_WINDOW_STACK_GAP: f64 = 4.0;
const MINI_SUBTASKS_PARENT_INSET: f64 = 18.0;
const PINNED_TODO_WINDOW_COLLAPSED_WIDTH: f64 = 210.0;
const PINNED_TODO_WINDOW_COLLAPSED_HEIGHT: f64 = 46.0;
const PINNED_TODO_WINDOW_COUNT: usize = 10;
const PINNED_SUBTASKS_WINDOW_COLLAPSED_WIDTH: f64 = PINNED_TODO_WINDOW_COLLAPSED_WIDTH - 30.0;
const PINNED_SUBTASKS_ITEM_COLLAPSED_HEIGHT: f64 = 46.0;
const PINNED_SUBTASKS_LIST_GAP: f64 = 8.0;
const PINNED_SUBTASKS_LIST_PADDING: f64 = 8.0;
const PINNED_SUBTASKS_MAX_COLLAPSED_ITEMS: usize = 3;
const PINNED_TODOS_UPDATED_EVENT: &str = "dotime-pinned-todos-updated";
const PINNED_LAYOUT_UPDATED_EVENT: &str = "dotime-pinned-layout-updated";
const CLIPBOARD_POLL_INTERVAL_MS: u64 = 800;
#[cfg(windows)]
const CLIPBOARD_MAX_IMAGE_BYTES: usize = 12 * 1024 * 1024;
const CLIPBOARD_HISTORY_LIMIT: usize = 100;
const CLIPBOARD_HISTORY_FILE: &str = "clipboard-history.json";
const TODO_IMAGES_DIR: &str = "todo-images";
const DATA_DIRECTORY_CONFIG_FILE: &str = "data-directory.json";
const DATA_DIRECTORY_MARKER_FILE: &str = "data-directory.txt";
const DEFAULT_DATA_DIRECTORY_NAME: &str = "data";
const DATA_FILE_NAMES: &[&str] = &[
    "app-data.json",
    "app-data-backup-1.json",
    "app-data-backup-2.json",
    "app-data-backup-3.json",
    "task-templates.json",
    "task-templates-backup.json",
    CLIPBOARD_HISTORY_FILE,
    sticky_notes::FILE_NAME,
];

// 固定待办窗口在异步命令里创建时会派发到主线程等待；多个调用方（点击固定 +
// “固定待办已更新”事件回调）可能同时创建同一个标签的窗口，这里串行化创建，
// 避免并发 build 导致同标签窗口重复创建（重复窗口会白屏并拖垮主线程）。
static PINNED_WINDOW_BUILD_LOCK: Mutex<()> = Mutex::new(());

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    utils::config::Color,
    Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindowBuilder,
};

struct ReminderState(Mutex<Option<String>>);
struct ReminderScheduleState(Sender<Vec<ScheduledReminder>>);
struct MiniSubtasksState(Mutex<Option<String>>);
struct PinnedTodoState(Mutex<HashMap<String, String>>);
struct PinnedSubtasksState(Mutex<HashMap<String, String>>);
struct PinnedStackTopmostState(Mutex<HashMap<String, bool>>);
#[derive(Default, Clone)]
struct PinnedDockOptions {
    expanded: bool,
    detached: bool,
    children_hidden: bool,
}
#[derive(Default)]
struct PinnedDockState(Mutex<HashMap<String, PinnedDockOptions>>);
#[derive(Default)]
struct WindowOpacityState(Mutex<HashMap<String, f64>>);
struct ClipboardMonitorState(Mutex<Option<mpsc::Sender<()>>>);
struct ClipboardHistoryState {
    items: Mutex<Vec<ClipboardSnapshot>>,
    loaded: Mutex<bool>,
    suppressed_fingerprint: Mutex<Option<String>>,
    storage_path: Mutex<Option<PathBuf>>,
}

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct TodoImageInput {
    id: String,
    name: String,
    mime_type: Option<String>,
    file_name: Option<String>,
    data_url: Option<String>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredTodoImage {
    id: String,
    name: String,
    mime_type: Option<String>,
    file_name: String,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DroppedTodoImage {
    name: String,
    mime_type: String,
    data_url: String,
}

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct TodoImageReference {
    todo_id: String,
    file_names: Vec<String>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TodoImageCleanupResult {
    removed_dirs: usize,
    removed_files: usize,
    failed_dirs: usize,
    failed_files: usize,
}

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScheduledReminder {
    id: String,
    title: String,
    reminder_time: String,
    due_at: i64,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ClipboardSnapshot {
    id: String,
    kind: String,
    captured_at: i64,
    text: Option<String>,
    image_data_url: Option<String>,
    image_width: Option<usize>,
    image_height: Option<usize>,
    byte_size: Option<usize>,
    pinned: bool,
    copy_count: u32,
    #[serde(skip_serializing)]
    image_dib: Option<Vec<u8>>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ClipboardHistoryListItem {
    id: String,
    kind: String,
    captured_at: i64,
    text: Option<String>,
    image_width: Option<usize>,
    image_height: Option<usize>,
    byte_size: Option<usize>,
    pinned: bool,
    copy_count: u32,
}

impl From<&ClipboardSnapshot> for ClipboardHistoryListItem {
    fn from(item: &ClipboardSnapshot) -> Self {
        Self {
            id: item.id.clone(),
            kind: item.kind.clone(),
            captured_at: item.captured_at,
            text: item.text.clone(),
            image_width: item.image_width,
            image_height: item.image_height,
            byte_size: item.byte_size,
            pinned: item.pinned,
            copy_count: item.copy_count,
        }
    }
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredClipboardSnapshot {
    id: String,
    kind: String,
    captured_at: i64,
    text: Option<String>,
    image_data_url: Option<String>,
    image_width: Option<usize>,
    image_height: Option<usize>,
    byte_size: Option<usize>,
    pinned: bool,
    copy_count: u32,
    image_dib_base64: Option<String>,
}

#[tauri::command]
async fn get_clipboard_history(
    state: State<'_, ClipboardHistoryState>,
) -> Result<Vec<ClipboardHistoryListItem>, String> {
    ensure_clipboard_history_loaded(state.inner());
    let items = state.items.lock().map_err(|error| error.to_string())?;
    Ok(sorted_clipboard_history(items.clone())
        .iter()
        .map(ClipboardHistoryListItem::from)
        .collect())
}

#[tauri::command]
async fn get_clipboard_history_image(
    state: State<'_, ClipboardHistoryState>,
    id: String,
) -> Result<Option<ClipboardSnapshot>, String> {
    ensure_clipboard_history_loaded(state.inner());
    let items = state.items.lock().map_err(|error| error.to_string())?;
    Ok(items.iter().find(|item| item.id == id).cloned())
}

#[tauri::command]
fn get_clipboard_history_size(state: State<'_, ClipboardHistoryState>) -> Result<u64, String> {
    let path = clipboard_storage_path(&state)?;
    let Some(path) = path else {
        return Ok(0);
    };
    Ok(fs::metadata(path)
        .map(|metadata| metadata.len())
        .unwrap_or(0))
}

#[tauri::command]
fn clear_clipboard_history(state: State<'_, ClipboardHistoryState>) -> Result<(), String> {
    state
        .items
        .lock()
        .map_err(|error| error.to_string())?
        .clear();
    save_clipboard_history_async(&state);
    Ok(())
}

#[tauri::command]
fn remove_clipboard_history_item(
    state: State<'_, ClipboardHistoryState>,
    id: String,
) -> Result<(), String> {
    state
        .items
        .lock()
        .map_err(|error| error.to_string())?
        .retain(|item| item.id != id);
    save_clipboard_history_async(&state);
    Ok(())
}

#[tauri::command]
fn copy_clipboard_history_item(
    state: State<'_, ClipboardHistoryState>,
    id: String,
) -> Result<ClipboardHistoryListItem, String> {
    let mut items = state.items.lock().map_err(|error| error.to_string())?;
    let Some(index) = items.iter().position(|item| item.id == id) else {
        return Err("clipboard item not found".into());
    };

    let item = items[index].clone();
    write_clipboard_snapshot(&item)?;
    *state
        .suppressed_fingerprint
        .lock()
        .map_err(|error| error.to_string())? = Some(clipboard_fingerprint(&item));

    items[index].copy_count = items[index].copy_count.saturating_add(1);
    let updated = items[index].clone();
    drop(items);
    save_clipboard_history_async(&state);
    Ok(ClipboardHistoryListItem::from(&updated))
}

#[tauri::command]
fn toggle_clipboard_history_pin(
    state: State<'_, ClipboardHistoryState>,
    id: String,
) -> Result<Vec<ClipboardHistoryListItem>, String> {
    let mut items = state.items.lock().map_err(|error| error.to_string())?;
    let Some(item) = items.iter_mut().find(|item| item.id == id) else {
        return Err("clipboard item not found".into());
    };
    item.pinned = !item.pinned;
    let sorted = sorted_clipboard_history(items.clone());
    drop(items);
    save_clipboard_history_async(&state);
    Ok(sorted.iter().map(ClipboardHistoryListItem::from).collect())
}

#[tauri::command]
fn persist_todo_images(
    app: tauri::AppHandle,
    todo_id: String,
    images: Vec<TodoImageInput>,
    preserve_existing: Option<bool>,
) -> Result<Vec<StoredTodoImage>, String> {
    let dir = todo_image_dir(&app, &todo_id)?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;

    let mut stored = Vec::with_capacity(images.len());
    let mut keep_files = std::collections::HashSet::new();

    for image in images {
        let mime_type = image
            .mime_type
            .clone()
            .or_else(|| data_url_mime_type(image.data_url.as_deref()));
        let file_name = if let Some(data_url) = image.data_url.as_deref() {
            let bytes = decode_data_url(data_url)?;
            let ext = mime_type_to_extension(mime_type.as_deref());
            let file_name = format!("{}.{}", sanitize_path_segment(&image.id, "image"), ext);
            fs::write(dir.join(&file_name), bytes).map_err(|error| error.to_string())?;
            file_name
        } else if let Some(file_name) = image.file_name.clone() {
            let file_name = sanitize_path_segment(&file_name, "image");
            let file_path = dir.join(&file_name);
            if !file_path.exists() {
                return Err(format!("todo image file missing: {}", file_name));
            }
            file_name
        } else {
            continue;
        };

        keep_files.insert(file_name.clone());
        stored.push(StoredTodoImage {
            id: image.id,
            name: image.name,
            mime_type,
            file_name,
        });
    }

    // Restores stage new files without removing resources referenced by the previous data.
    if preserve_existing.unwrap_or(false) {
        return Ok(stored);
    }
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
                continue;
            };
            if !keep_files.contains(name) {
                let _ = fs::remove_file(path);
            }
        }
    }

    Ok(stored)
}

#[tauri::command]
fn get_data_directory(app: tauri::AppHandle) -> Result<String, String> {
    Ok(data_directory(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_data_file(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    let path = data_file_path(&app, &file_name)?;
    match fs::read_to_string(path) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn write_data_file(
    app: tauri::AppHandle,
    file_name: String,
    content: String,
) -> Result<(), String> {
    let path = data_file_path(&app, &file_name)?;
    fs::write(path, content).map_err(|error| error.to_string())
}

#[tauri::command]
fn remove_data_file(app: tauri::AppHandle, file_name: String) -> Result<(), String> {
    let path = data_file_path(&app, &file_name)?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
fn migrate_data_directory(
    app: tauri::AppHandle,
    state: State<'_, ClipboardHistoryState>,
    new_directory: String,
) -> Result<String, String> {
    let _notes_guard = sticky_notes::NOTES_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    let source = data_directory(&app)?;
    let target = PathBuf::from(new_directory.trim());
    if target.as_os_str().is_empty() {
        return Err("数据目录不能为空".into());
    }
    if !target.is_absolute() {
        return Err("数据目录必须使用绝对路径".into());
    }
    if target.parent().is_none() {
        return Err("数据目录不能是磁盘根目录".into());
    }

    fs::create_dir_all(&target).map_err(|error| error.to_string())?;
    let source_absolute = fs::canonicalize(&source).map_err(|error| error.to_string())?;
    let target_absolute = fs::canonicalize(&target).map_err(|error| error.to_string())?;
    if source_absolute == target_absolute {
        return Ok(source.to_string_lossy().into_owned());
    }
    if target_absolute.starts_with(&source_absolute)
        || source_absolute.starts_with(&target_absolute)
    {
        return Err("新数据目录不能位于当前数据目录内部，也不能包含当前数据目录".into());
    }

    for file_name in DATA_FILE_NAMES {
        let source_file = source.join(file_name);
        let target_file = target.join(file_name);
        if source_file.is_file() && !target_file.exists() {
            fs::copy(&source_file, target_file).map_err(|error| error.to_string())?;
        }
    }
    let source_images = source.join(TODO_IMAGES_DIR);
    if source_images.is_dir() {
        copy_directory_recursive(&source_images, &target.join(TODO_IMAGES_DIR))?;
    }

    let source_notes = source.join(sticky_notes::DIRECTORY_NAME);
    if source_notes.is_dir() {
        copy_directory_recursive(&source_notes, &target.join(sticky_notes::DIRECTORY_NAME))?;
    }

    write_data_directory_config(&app, &target)?;
    if let Ok(mut storage_path) = state.storage_path.lock() {
        *storage_path = Some(target.join(CLIPBOARD_HISTORY_FILE));
    }
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
fn open_data_directory(app: tauri::AppHandle) -> Result<(), String> {
    let directory = data_directory(&app)?;

    #[cfg(windows)]
    let result = Command::new("explorer").arg(&directory).spawn();

    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(&directory).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(&directory).spawn();

    result.map(|_| ()).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_todo_image(
    app: tauri::AppHandle,
    todo_id: String,
    file_name: String,
) -> Result<String, String> {
    let dir = todo_image_dir(&app, &todo_id)?;
    let safe_file_name = sanitize_path_segment(&file_name, "image");
    let path = dir.join(safe_file_name);
    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    let mime_type = image_mime_type(&path, &bytes).unwrap_or("image/png");
    Ok(format!(
        "data:{};base64,{}",
        mime_type,
        encode_base64(&bytes)
    ))
}

#[tauri::command]
fn read_todo_image_file(path: String) -> Result<DroppedTodoImage, String> {
    let path = PathBuf::from(&path);
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("拖入的路径不是文件".into());
    }
    if metadata.len() > 32 * 1024 * 1024 {
        return Err("图片文件不能超过 32 MB".into());
    }

    let bytes = fs::read(&path).map_err(|error| error.to_string())?;
    let Some(mime_type) = image_mime_type(&path, &bytes) else {
        return Err("拖入的文件不是受支持的图片".into());
    };
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("图片")
        .to_string();

    Ok(DroppedTodoImage {
        name,
        mime_type: mime_type.to_string(),
        data_url: format!("data:{};base64,{}", mime_type, encode_base64(&bytes)),
    })
}

#[tauri::command]
fn remove_todo_images(app: tauri::AppHandle, todo_id: String) -> Result<(), String> {
    let dir = todo_image_dir(&app, &todo_id)?;
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn cleanup_todo_images(
    app: tauri::AppHandle,
    references: Vec<TodoImageReference>,
) -> Result<TodoImageCleanupResult, String> {
    let base_dir = todo_images_base_dir(&app)?;
    let mut keep_by_todo_id = std::collections::HashMap::new();
    for reference in references {
        let todo_id = sanitize_path_segment(&reference.todo_id, "todo");
        let file_names = reference
            .file_names
            .into_iter()
            .map(|file_name| sanitize_path_segment(&file_name, "image"))
            .collect::<std::collections::HashSet<_>>();
        keep_by_todo_id.insert(todo_id, file_names);
    }

    let mut removed_dirs = 0;
    let mut removed_files = 0;
    let mut failed_dirs = 0;
    let mut failed_files = 0;
    let entries = fs::read_dir(&base_dir).map_err(|error| error.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(todo_id) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        let Some(keep_files) = keep_by_todo_id.get(todo_id) else {
            match fs::remove_dir_all(path) {
                Ok(()) => removed_dirs += 1,
                Err(_) => failed_dirs += 1,
            }
            continue;
        };

        if let Ok(files) = fs::read_dir(&path) {
            for file in files.flatten() {
                let file_path = file.path();
                if !file_path.is_file() {
                    continue;
                }
                let Some(file_name) = file_path.file_name().and_then(|value| value.to_str()) else {
                    continue;
                };
                if !keep_files.contains(file_name) {
                    match fs::remove_file(file_path) {
                        Ok(()) => removed_files += 1,
                        Err(_) => failed_files += 1,
                    }
                }
            }
        }
    }

    Ok(TodoImageCleanupResult {
        removed_dirs,
        removed_files,
        failed_dirs,
        failed_files,
    })
}

#[tauri::command]
fn set_window_opacity(
    window: tauri::Window,
    state: State<'_, WindowOpacityState>,
    opacity: f64,
) -> Result<(), String> {
    if !opacity.is_finite() {
        return Err("invalid window opacity".into());
    }
    let opacity = opacity.clamp(MINI_OPACITY_MIN, MINI_OPACITY_MAX);
    set_native_window_opacity(&window, opacity)?;
    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(window.label().to_string(), opacity);
    Ok(())
}

fn restore_window_opacity(window: &tauri::WebviewWindow) -> Result<(), String> {
    let target = window.clone();
    // Tao 在 show / 置顶操作中会重写扩展样式，移除手动设置的 WS_EX_LAYERED。
    // 排在这些主线程操作之后恢复，即使设置值没变也重新应用。
    window
        .run_on_main_thread(move || {
            let opacity = target
                .state::<WindowOpacityState>()
                .0
                .lock()
                .ok()
                .and_then(|values| values.get(target.label()).copied());
            if let Some(opacity) = opacity {
                if let Err(error) = set_native_window_opacity(&target.as_ref().window(), opacity) {
                    eprintln!("failed to restore window opacity: {error}");
                }
            }
        })
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn debug_log(message: String) -> Result<(), String> {
    eprintln!("[diag] {message}");
    Ok(())
}

#[tauri::command]
fn set_pinned_window_frame(
    window: tauri::Window,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    set_native_window_frame(&window, x, y, width, height)
}

#[tauri::command]
fn set_pinned_window_clip(
    window: tauri::Window,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    if ![x, y, width, height].iter().all(|n| n.is_finite()) || width <= 0.0 || height <= 0.0 {
        return Err("invalid pinned window clip".into());
    }
    pinned_surface::set_clip(
        &window,
        pinned_layout::Frame {
            x,
            y,
            width,
            height,
        },
    )
}

#[tauri::command]
fn get_pinned_subtasks_visible_frame(
    app: tauri::AppHandle,
    slot: String,
) -> Result<Option<pinned_layout::Frame>, String> {
    app.get_webview_window(&format!("pinned-subtasks-{slot}"))
        .map(|w| pinned_surface::visible_frame(&w.as_ref().window()))
        .transpose()
}

#[tauri::command]
fn bring_pinned_stack_to_front(app: tauri::AppHandle, slot: String) -> Result<(), String> {
    let index = slot.parse::<usize>().unwrap_or(0);
    if let Some(window) = app.get_webview_window(&pinned_todo_window_label(index)) {
        bring_native_window_to_front(&window)?;
    }
    if let Some(window) = app.get_webview_window(&pinned_subtasks_window_label(index)) {
        bring_native_window_to_front(&window)?;
    }
    Ok(())
}

#[tauri::command]
fn hide_main_window(window: tauri::Window) -> Result<(), String> {
    window.hide().map_err(|error| error.to_string())
}

#[tauri::command]
fn close_reminder_window(window: tauri::Window) -> Result<(), String> {
    window.hide().map_err(|error| error.to_string())
}

#[tauri::command]
fn close_clipboard_window(app: tauri::AppHandle, window: tauri::Window) -> Result<(), String> {
    stop_clipboard_monitor(&app);
    window.hide().map_err(|error| error.to_string())?;
    let _ = app.emit("dotime-clipboard-closed", ());
    Ok(())
}

#[tauri::command]
fn close_mini_subtasks_window(
    app: tauri::AppHandle,
    state: State<'_, MiniSubtasksState>,
) -> Result<(), String> {
    *state.0.lock().map_err(|error| error.to_string())? = None;
    hide_mini_subtasks_windows(&app);
    let _ = app.emit("dotime-mini-subtasks-closed", serde_json::json!({}));
    Ok(())
}

#[tauri::command]
async fn show_clipboard_window(app: tauri::AppHandle) -> Result<(), String> {
    let window = match app.get_webview_window("clipboard") {
        Some(window) => window,
        None => WebviewWindowBuilder::new(
            &app,
            "clipboard",
            WebviewUrl::App("index.html?view=clipboard".into()),
        )
        .title("doTime 剪贴板")
        .visible(false)
        .decorations(false)
        .transparent(false)
        .resizable(true)
        .inner_size(508.0, 620.0)
        .min_inner_size(508.0, 420.0)
        .build()
        .map_err(|error| error.to_string())?,
    };

    let _ = window.unminimize();
    let _ = window.center();
    window.show().map_err(|error| error.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
async fn show_mini_subtasks_window(
    app: tauri::AppHandle,
    state: State<'_, MiniSubtasksState>,
    subtasks_group: String,
) -> Result<(), String> {
    *state.0.lock().map_err(|error| error.to_string())? = Some(subtasks_group.clone());
    show_mini_subtasks_window_inner(&app, subtasks_group)
}

#[tauri::command]
async fn show_pinned_todo_window(
    app: tauri::AppHandle,
    state: State<'_, PinnedTodoState>,
    topmost_state: State<'_, PinnedStackTopmostState>,
    pinned_todo: String,
) -> Result<String, String> {
    let todo: serde_json::Value =
        serde_json::from_str(&pinned_todo).map_err(|error| error.to_string())?;
    let todo_id = todo
        .get("id")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "missing pinned todo id".to_string())?;
    let slot = {
        let pinned = state.0.lock().map_err(|error| error.to_string())?;
        find_pinned_todo_slot(&pinned, todo_id)
            .or_else(|| first_available_pinned_todo_slot(&pinned))
            .ok_or_else(|| "固定待办窗口已达到上限".to_string())?
    };
    let window_label = pinned_todo_window_label(slot);
    let always_on_top = topmost_state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(&slot.to_string())
        .copied()
        .unwrap_or(true);

    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(slot.to_string(), pinned_todo.clone());

    let existing_window = app.get_webview_window(&window_label);
    let window = match existing_window {
        Some(window) => window,
        None => {
            let _guard = PINNED_WINDOW_BUILD_LOCK
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            match app.get_webview_window(&window_label) {
                Some(window) => window,
                None => {
                    eprintln!(
                        "pinned todo window {window_label} was not pre-registered; building it"
                    );
                    WebviewWindowBuilder::new(
                        &app,
                        &window_label,
                        WebviewUrl::App(format!("index.html?view=pinned-todo&slot={slot}").into()),
                    )
                    .visible(false)
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .background_color(Color(0, 0, 0, 0))
                    .always_on_top(always_on_top)
                    .skip_taskbar(true)
                    .resizable(false)
                    .inner_size(
                        PINNED_TODO_WINDOW_COLLAPSED_WIDTH,
                        PINNED_TODO_WINDOW_COLLAPSED_HEIGHT,
                    )
                    .build()
                    .map_err(|error| error.to_string())?
                }
            }
        }
    };

    let _ = window.unminimize();
    let _ = window.set_always_on_top(always_on_top);
    let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
    app.state::<PinnedDockState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .insert(slot.to_string(), PinnedDockOptions::default());
    position_pinned_todo_window(&window, slot)?;
    let _ = app.emit(PINNED_LAYOUT_UPDATED_EVENT, ());
    let _ = window.emit(format!("dotime-pinned-todo-{slot}").as_str(), pinned_todo);
    let _ = app.emit(PINNED_TODOS_UPDATED_EVENT, ());
    Ok(slot.to_string())
}

#[tauri::command]
fn pinned_todo_window_ready(
    app: tauri::AppHandle,
    state: State<'_, PinnedTodoState>,
    slot: String,
    todo_id: String,
) -> Result<(), String> {
    let active = state.0.lock().map_err(|error| error.to_string())?;
    let matches = active
        .get(&slot)
        .and_then(|payload| serde_json::from_str::<serde_json::Value>(payload).ok())
        .is_some_and(|todo| todo["id"].as_str() == Some(todo_id.as_str()));
    drop(active);
    if matches {
        if let Some(window) = app.get_webview_window(&format!("pinned-todo-{slot}")) {
            restore_window_opacity(&window)?;
            window.show().map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn get_active_pinned_todo(
    state: State<'_, PinnedTodoState>,
    slot: String,
) -> Result<Option<String>, String> {
    state
        .0
        .lock()
        .map(|todos| todos.get(&slot).cloned())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn get_pinned_stack_always_on_top(
    state: State<'_, PinnedStackTopmostState>,
    slot: String,
) -> Result<bool, String> {
    let slot = slot
        .parse::<usize>()
        .map_err(|error| format!("invalid pinned todo slot: {error}"))?
        .to_string();
    Ok(state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(&slot)
        .copied()
        .unwrap_or(true))
}

#[tauri::command]
fn set_pinned_stack_always_on_top(
    app: tauri::AppHandle,
    state: State<'_, PinnedStackTopmostState>,
    slot: String,
    always_on_top: bool,
) -> Result<(), String> {
    let slot = slot
        .parse::<usize>()
        .map_err(|error| format!("invalid pinned todo slot: {error}"))?;
    let slot_key = slot.to_string();
    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(slot_key, always_on_top);

    if let Some(window) = app.get_webview_window(&pinned_todo_window_label(slot)) {
        window
            .set_always_on_top(always_on_top)
            .map_err(|error| error.to_string())?;
        restore_window_opacity(&window)?;
    }
    if let Some(window) = app.get_webview_window(&pinned_subtasks_window_label(slot)) {
        window
            .set_always_on_top(always_on_top)
            .map_err(|error| error.to_string())?;
        restore_window_opacity(&window)?;
    }
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ActivePinnedTodo {
    slot: String,
    todo_id: String,
}

#[tauri::command]
fn get_active_pinned_todos(
    state: State<'_, PinnedTodoState>,
) -> Result<Vec<ActivePinnedTodo>, String> {
    let pinned = state.0.lock().map_err(|error| error.to_string())?;
    let mut active = Vec::with_capacity(pinned.len());

    for (slot, todo) in pinned.iter() {
        let parsed =
            serde_json::from_str::<serde_json::Value>(todo).map_err(|error| error.to_string())?;
        let Some(todo_id) = parsed.get("id").and_then(|value| value.as_str()) else {
            continue;
        };
        active.push(ActivePinnedTodo {
            slot: slot.clone(),
            todo_id: todo_id.to_string(),
        });
    }

    Ok(active)
}

#[tauri::command]
fn remove_pinned_todo(
    app: tauri::AppHandle,
    state: State<'_, PinnedTodoState>,
    subtasks_state: State<'_, PinnedSubtasksState>,
    topmost_state: State<'_, PinnedStackTopmostState>,
    slot: String,
) -> Result<(), String> {
    let window_label = pinned_todo_window_label(slot.parse::<usize>().unwrap_or(0));
    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&slot);
    topmost_state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&slot);
    if let Some(window) = app.get_webview_window(&window_label) {
        window.hide().map_err(|error| error.to_string())?;
        let _ = window.emit(format!("dotime-pinned-todo-{slot}").as_str(), "");
    }
    app.state::<PinnedDockState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&slot);
    close_pinned_subtasks_window(app.clone(), subtasks_state, slot)?;
    let _ = app.emit(PINNED_TODOS_UPDATED_EVENT, ());
    Ok(())
}

#[tauri::command]
fn get_active_pinned_subtasks_group(
    state: State<'_, PinnedSubtasksState>,
    slot: String,
) -> Result<Option<String>, String> {
    state
        .0
        .lock()
        .map(|groups| groups.get(&slot).cloned())
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn show_pinned_subtasks_window(
    app: tauri::AppHandle,
    state: State<'_, PinnedSubtasksState>,
    topmost_state: State<'_, PinnedStackTopmostState>,
    slot: String,
    subtasks_group: String,
) -> Result<(), String> {
    let item_count = mini_subtasks_item_count(&subtasks_group);
    if item_count == 0 {
        return close_pinned_subtasks_window(app, state, slot);
    }

    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .insert(slot.clone(), subtasks_group.clone());

    let always_on_top = topmost_state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .get(&slot)
        .copied()
        .unwrap_or(true);

    let window_label = pinned_subtasks_window_label(slot.parse::<usize>().unwrap_or(0));
    let existing_window = app.get_webview_window(&window_label);
    let window = match existing_window {
        Some(window) => window,
        None => {
            let _guard = PINNED_WINDOW_BUILD_LOCK
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            match app.get_webview_window(&window_label) {
                Some(window) => window,
                None => {
                    eprintln!(
                        "pinned subtasks window {window_label} was not pre-registered; building it"
                    );
                    WebviewWindowBuilder::new(
                        &app,
                        &window_label,
                        WebviewUrl::App(
                            format!("index.html?view=pinned-subtasks&slot={slot}").into(),
                        ),
                    )
                    .visible(false)
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .background_color(Color(0, 0, 0, 0))
                    .always_on_top(always_on_top)
                    .skip_taskbar(true)
                    .resizable(false)
                    .inner_size(
                        PINNED_SUBTASKS_WINDOW_COLLAPSED_WIDTH,
                        pinned_subtasks_collapsed_height(item_count),
                    )
                    .build()
                    .map_err(|error| error.to_string())?
                }
            }
        }
    };

    app.state::<PinnedDockState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .entry(slot.clone())
        .or_default()
        .children_hidden = false;
    position_pinned_subtasks_window(&window, &slot)?;
    let _ = app.emit(PINNED_LAYOUT_UPDATED_EVENT, ());
    let _ = window.unminimize();
    let _ = window.set_always_on_top(always_on_top);
    let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
    let _ = window.emit(
        format!("dotime-pinned-subtasks-{slot}").as_str(),
        subtasks_group,
    );
    Ok(())
}

#[tauri::command]
fn pinned_subtasks_window_ready(
    app: tauri::AppHandle,
    state: State<'_, PinnedSubtasksState>,
    slot: String,
    todo_id: String,
) -> Result<(), String> {
    let active = state.0.lock().map_err(|error| error.to_string())?;
    let matches = active
        .get(&slot)
        .and_then(|payload| serde_json::from_str::<serde_json::Value>(payload).ok())
        .is_some_and(|group| group["todoId"].as_str() == Some(todo_id.as_str()));
    if !matches {
        return Ok(());
    }
    drop(active);
    let window_label = pinned_subtasks_window_label(slot.parse::<usize>().unwrap_or(0));
    if let Some(window) = app.get_webview_window(&window_label) {
        let _ = window.unminimize();
        restore_window_opacity(&window)?;
        window.show().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn mini_subtasks_window_ready(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("mini-subtasks") {
        let _ = window.unminimize();
        window.show().map_err(|error| error.to_string())?;
        let _ = window.set_focus();
        restore_window_opacity(&window)?;
    }
    Ok(())
}

#[tauri::command]
fn close_pinned_subtasks_window(
    app: tauri::AppHandle,
    state: State<'_, PinnedSubtasksState>,
    slot: String,
) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&slot);
    let window_label = pinned_subtasks_window_label(slot.parse::<usize>().unwrap_or(0));
    if let Some(window) = app.get_webview_window(&window_label) {
        window.hide().map_err(|error| error.to_string())?;
        let _ = window.emit(format!("dotime-pinned-subtasks-{slot}").as_str(), "");
    }
    if let Some(option) = app
        .state::<PinnedDockState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .get_mut(&slot)
    {
        option.children_hidden = true;
    }
    let _ = app.emit(PINNED_LAYOUT_UPDATED_EVENT, ());
    Ok(())
}

#[tauri::command]
fn sync_pinned_subtasks_window_with_parent(
    app: tauri::AppHandle,
    slot: String,
    moving: bool,
) -> Result<(), String> {
    let label = pinned_subtasks_window_label(slot.parse::<usize>().unwrap_or(0));
    if let Some(window) = app.get_webview_window(&label) {
        window
            .emit(
                format!("dotime-pinned-subtasks-moving-{slot}").as_str(),
                serde_json::json!({ "moving": moving }),
            )
            .map_err(|error| error.to_string())?;
    }
    app.state::<PinnedDockState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .entry(slot)
        .or_default()
        .detached = true;
    if !moving {
        let _ = app.emit(PINNED_LAYOUT_UPDATED_EVENT, ());
    }
    Ok(())
}

#[tauri::command]
fn move_pinned_subtasks_window_with_parent(
    app: tauri::AppHandle,
    slot: String,
    x: f64,
    y: f64,
) -> Result<(), String> {
    let label = pinned_subtasks_window_label(slot.parse::<usize>().unwrap_or(0));
    if let Some(window) = app.get_webview_window(&label) {
        let visible = pinned_surface::visible_frame(&window.as_ref().window())?;
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let position = window.outer_position().map_err(|e| e.to_string())?;
        let offset_x = visible.x * scale - position.x as f64;
        let offset_y = visible.y * scale - position.y as f64;
        window
            .set_position(PhysicalPosition::new(
                (x - offset_x).round() as i32,
                (y - offset_y).round() as i32,
            ))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn sync_pinned_subtasks_window(
    app: tauri::AppHandle,
    state: State<'_, PinnedSubtasksState>,
    slot: String,
    subtasks_group: Option<String>,
) -> Result<(), String> {
    if let Some(subtasks_group) = subtasks_group {
        if mini_subtasks_item_count(&subtasks_group) == 0 {
            return close_pinned_subtasks_window(app, state, slot);
        }
        let count = mini_subtasks_item_count(&subtasks_group);
        let changed = {
            let mut groups = state.0.lock().map_err(|e| e.to_string())?;
            if let Some(current) = groups.get_mut(&slot) {
                let same_todo = |raw: &str| {
                    serde_json::from_str::<serde_json::Value>(raw)
                        .ok()
                        .and_then(|p| p["todoId"].as_str().map(str::to_owned))
                };
                if same_todo(current) != same_todo(&subtasks_group) {
                    return Ok(());
                }
                let changed = mini_subtasks_item_count(current) != count;
                *current = subtasks_group;
                changed
            } else {
                false
            }
        };
        if changed {
            let _ = app.emit(PINNED_LAYOUT_UPDATED_EVENT, ());
        }
    }
    Ok(())
}

fn pinned_todo_window_label(slot: usize) -> String {
    format!("pinned-todo-{slot}")
}

fn pinned_subtasks_window_label(slot: usize) -> String {
    format!("pinned-subtasks-{slot}")
}

fn find_pinned_todo_slot(pinned: &HashMap<String, String>, todo_id: &str) -> Option<usize> {
    pinned.iter().find_map(|(slot, todo)| {
        let parsed = serde_json::from_str::<serde_json::Value>(todo).ok()?;
        let pinned_id = parsed.get("id").and_then(|value| value.as_str())?;
        if pinned_id == todo_id {
            slot.parse::<usize>().ok()
        } else {
            None
        }
    })
}

fn first_available_pinned_todo_slot(pinned: &HashMap<String, String>) -> Option<usize> {
    (0..PINNED_TODO_WINDOW_COUNT).find(|slot| !pinned.contains_key(&slot.to_string()))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only http and https urls can be opened".into());
    }

    #[cfg(windows)]
    let result = Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", &url])
        .spawn();

    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(&url).spawn();

    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(&url).spawn();

    result.map(|_| ()).map_err(|error| error.to_string())
}

#[tauri::command]
async fn show_reminder_window(
    app: tauri::AppHandle,
    state: State<'_, ReminderState>,
    reminder_group: String,
) -> Result<(), String> {
    *state.0.lock().map_err(|error| error.to_string())? = Some(reminder_group.clone());
    show_reminder_window_inner(&app, reminder_group)
}

fn show_reminder_window_inner(
    app: &tauri::AppHandle,
    reminder_group: String,
) -> Result<(), String> {
    let window = match app.get_webview_window("reminder") {
        Some(window) => window,
        None => WebviewWindowBuilder::new(
            app,
            "reminder",
            WebviewUrl::App("index.html?view=reminder".into()),
        )
        .title("doTime 提醒")
        .visible(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .background_color(Color(0, 0, 0, 0))
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .inner_size(reminder_window::WIDTH, reminder_window::MIN_HEIGHT)
        .build()
        .map_err(|error| error.to_string())?,
    };

    let item_count = serde_json::from_str::<serde_json::Value>(&reminder_group)
        .ok()
        .and_then(|group| {
            group
                .get("items")
                .and_then(|items| items.as_array())
                .map(Vec::len)
        })
        .unwrap_or(0);
    position_reminder_window(&window, item_count);

    let _ = window.unminimize();
    window.show().map_err(|error| error.to_string())?;
    let _ = window.set_focus();
    let _ = window.emit("dotime-reminder-group", reminder_group);
    Ok(())
}

fn show_mini_subtasks_window_inner(
    app: &tauri::AppHandle,
    subtasks_group: String,
) -> Result<(), String> {
    let item_count = mini_subtasks_item_count(&subtasks_group);
    if item_count == 0 {
        hide_mini_subtasks_windows(app);
        return Ok(());
    }

    let existing_window = app.get_webview_window("mini-subtasks");
    let is_new_window = existing_window.is_none();
    let window = match existing_window {
        Some(window) => window,
        None => WebviewWindowBuilder::new(
            app,
            "mini-subtasks",
            WebviewUrl::App("index.html?view=mini-subtasks".into()),
        )
        .title("doTime 子待办")
        .visible(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .background_color(Color(0, 0, 0, 0))
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .inner_size(
            MINI_SUBTASKS_WINDOW_WIDTH,
            mini_subtasks_window_height(item_count),
        )
        .build()
        .map_err(|error| error.to_string())?,
    };

    position_mini_subtasks_window(&window, item_count);

    let _ = window.unminimize();
    let _ = window.set_always_on_top(true);
    let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
    // 首次创建的窗口先保持隐藏，等前端渲染完内容后由
    // mini_subtasks_window_ready 再显示，避免首次打开时先显示空壳再
    // 出现内容造成高度/内容闪烁（与固定子待办窗口的处理一致）。
    if !is_new_window {
        window.show().map_err(|error| error.to_string())?;
        let _ = window.set_focus();
        restore_window_opacity(&window)?;
    }
    let _ = window.emit("dotime-mini-subtasks-group", subtasks_group);

    hide_extra_mini_subtasks_windows(app, 1);
    Ok(())
}

fn todo_images_base_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = data_directory(app)?.join(TODO_IMAGES_DIR);
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn todo_image_dir(app: &tauri::AppHandle, todo_id: &str) -> Result<PathBuf, String> {
    Ok(todo_images_base_dir(app)?.join(sanitize_path_segment(todo_id, "todo")))
}

fn sanitize_path_segment(value: &str, fallback: &str) -> String {
    let sanitized = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.') {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>();
    let trimmed = sanitized.trim_matches('.');
    if trimmed.is_empty() {
        fallback.into()
    } else {
        trimmed.into()
    }
}

fn data_directory_config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join(DATA_DIRECTORY_CONFIG_FILE))
}

fn write_data_directory_config(app: &tauri::AppHandle, directory: &Path) -> Result<(), String> {
    let config_path = data_directory_config_path(app)?;
    if let Some(parent) = config_path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        fs::write(
            parent.join(DATA_DIRECTORY_MARKER_FILE),
            directory.to_string_lossy().as_ref(),
        )
        .map_err(|error| error.to_string())?;
    }
    let content = serde_json::json!({ "path": directory.to_string_lossy() });
    fs::write(config_path, content.to_string()).map_err(|error| error.to_string())
}

fn copy_directory_recursive(source: &Path, target: &Path) -> Result<(), String> {
    fs::create_dir_all(target).map_err(|error| error.to_string())?;
    for entry in fs::read_dir(source).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let source_path = entry.path();
        let target_path = target.join(entry.file_name());
        if source_path.is_dir() {
            copy_directory_recursive(&source_path, &target_path)?;
        } else if source_path.is_file() && !target_path.exists() {
            fs::copy(source_path, target_path).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

fn data_directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let config_path = data_directory_config_path(app)?;
    let configured = fs::read_to_string(&config_path)
        .ok()
        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())
        .and_then(|value| {
            value
                .get("path")
                .and_then(|path| path.as_str())
                .map(PathBuf::from)
        })
        .filter(|path| path.is_absolute());

    let default_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join(DEFAULT_DATA_DIRECTORY_NAME);
    let has_configured_directory = configured.is_some();
    let directory = configured.unwrap_or(default_directory.clone());
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    if has_configured_directory {
        write_data_directory_config(app, &directory)?;
    }

    // Preserve data created by older versions before the file-backed store existed.
    if !has_configured_directory {
        let legacy_root = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        let legacy_images = legacy_root.join(TODO_IMAGES_DIR);
        let target_images = directory.join(TODO_IMAGES_DIR);
        if legacy_images.is_dir() && !target_images.exists() {
            copy_directory_recursive(&legacy_images, &target_images)?;
        }
        let legacy_clipboard = legacy_root.join(CLIPBOARD_HISTORY_FILE);
        let target_clipboard = directory.join(CLIPBOARD_HISTORY_FILE);
        if legacy_clipboard.is_file() && !target_clipboard.exists() {
            fs::copy(legacy_clipboard, target_clipboard).map_err(|error| error.to_string())?;
        }
    }

    Ok(directory)
}

fn data_file_path(app: &tauri::AppHandle, file_name: &str) -> Result<PathBuf, String> {
    if !DATA_FILE_NAMES.contains(&file_name) {
        return Err("不支持的数据文件".into());
    }
    Ok(data_directory(app)?.join(file_name))
}

fn decode_data_url(value: &str) -> Result<Vec<u8>, String> {
    let Some((prefix, payload)) = value.split_once(',') else {
        return Err("invalid data url".into());
    };
    if !prefix.starts_with("data:") {
        return Err("invalid data url".into());
    }
    let Some(base64_payload) = prefix
        .split_once(';')
        .map(|(_, _)| payload)
        .or(Some(payload))
    else {
        return Err("invalid data url".into());
    };
    decode_base64(base64_payload).ok_or_else(|| "invalid image data".into())
}

fn data_url_mime_type(value: Option<&str>) -> Option<String> {
    let value = value?;
    let prefix = value.split_once(',')?.0;
    let mime = prefix.strip_prefix("data:")?.split_once(';')?.0;
    if mime.is_empty() {
        None
    } else {
        Some(mime.to_string())
    }
}

fn mime_type_to_extension(mime_type: Option<&str>) -> &str {
    match mime_type {
        Some("image/jpeg") => "jpg",
        Some("image/jpg") => "jpg",
        Some("image/png") => "png",
        Some("image/webp") => "webp",
        Some("image/gif") => "gif",
        Some("image/bmp") => "bmp",
        Some("image/svg+xml") => "svg",
        _ => "png",
    }
}

fn image_mime_type(path: &std::path::Path, bytes: &[u8]) -> Option<&'static str> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase());
    match extension.as_deref() {
        Some("jpg") | Some("jpeg") => return Some("image/jpeg"),
        Some("png") => return Some("image/png"),
        Some("webp") => return Some("image/webp"),
        Some("gif") => return Some("image/gif"),
        Some("bmp") => return Some("image/bmp"),
        Some("avif") => return Some("image/avif"),
        Some("heic") => return Some("image/heic"),
        Some("heif") => return Some("image/heif"),
        _ => {}
    }

    if bytes.starts_with(b"\xFF\xD8\xFF") {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1A\n") {
        Some("image/png")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"BM") {
        Some("image/bmp")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

#[tauri::command]
fn schedule_reminders(
    state: State<'_, ReminderScheduleState>,
    reminders: Vec<ScheduledReminder>,
) -> Result<(), String> {
    state.0.send(reminders).map_err(|error| error.to_string())
}

#[tauri::command]
fn get_active_reminder_group(state: State<'_, ReminderState>) -> Result<Option<String>, String> {
    state
        .0
        .lock()
        .map(|group| group.clone())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn get_active_mini_subtasks_group(
    state: State<'_, MiniSubtasksState>,
) -> Result<Option<String>, String> {
    state
        .0
        .lock()
        .map(|group| group.clone())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn clear_active_reminder_group(state: State<'_, ReminderState>) -> Result<(), String> {
    *state.0.lock().map_err(|error| error.to_string())? = None;
    Ok(())
}

fn normalize_reminders(reminders: Vec<ScheduledReminder>) -> Vec<ScheduledReminder> {
    reminders
        .into_iter()
        .filter(|reminder| reminder.due_at > 0)
        .collect()
}

fn run_reminder_scheduler(app: tauri::AppHandle, receiver: Receiver<Vec<ScheduledReminder>>) {
    let mut pending = Vec::new();

    loop {
        if pending.is_empty() {
            let Ok(reminders) = receiver.recv() else {
                return;
            };
            pending = normalize_reminders(reminders);
        }

        while let Ok(reminders) = receiver.try_recv() {
            pending = normalize_reminders(reminders);
        }

        if pending.is_empty() {
            continue;
        }

        let now = current_timestamp_millis();
        let mut due_items = Vec::new();
        let mut future_items = Vec::new();

        for reminder in pending {
            if reminder.due_at <= now {
                due_items.push(reminder);
            } else {
                future_items.push(reminder);
            }
        }

        if !due_items.is_empty() {
            let reminder_group = serde_json::json!({
                "id": format!("reminder-{}", now),
                "firedAt": now,
                "updatedAt": now,
                "items": due_items
                    .iter()
                    .map(|reminder| serde_json::json!({
                        "id": reminder.id,
                        "title": reminder.title,
                        "reminderTime": reminder.reminder_time,
                        "dueAt": reminder.due_at,
                    }))
                    .collect::<Vec<_>>(),
            });

            if let Ok(reminder_group) = serde_json::to_string(&reminder_group) {
                let fired_ids = due_items
                    .iter()
                    .map(|reminder| reminder.id.clone())
                    .collect::<Vec<_>>();
                if let Some(state) = app.try_state::<ReminderState>() {
                    if let Ok(mut active_group) = state.0.lock() {
                        *active_group = Some(reminder_group.clone());
                    }
                }
                match show_reminder_window_inner(&app, reminder_group) {
                    Ok(()) => {
                        let _ = app.emit(
                            "dotime-reminder-fired",
                            serde_json::json!({ "ids": fired_ids, "firedAt": now }),
                        );
                    }
                    Err(error) => {
                        eprintln!("failed to show reminder window: {error}");
                    }
                }
            }
        }

        pending = future_items;
        let next_due_at = pending.iter().map(|reminder| reminder.due_at).min();
        let Some(next_due_at) = next_due_at else {
            continue;
        };

        let delay_ms = (next_due_at - current_timestamp_millis()).clamp(0, 60_000);
        match receiver.recv_timeout(Duration::from_millis(delay_ms as u64)) {
            Ok(reminders) => pending = normalize_reminders(reminders),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

fn current_timestamp_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

fn run_clipboard_monitor(app: tauri::AppHandle, receiver: Receiver<()>) {
    let mut last_fingerprint = String::new();

    loop {
        match receiver.recv_timeout(Duration::from_millis(CLIPBOARD_POLL_INTERVAL_MS)) {
            Ok(()) | Err(RecvTimeoutError::Disconnected) => return,
            Err(RecvTimeoutError::Timeout) => {}
        }

        if let Some(snapshot) = read_clipboard_snapshot() {
            let fingerprint = clipboard_fingerprint(&snapshot);
            if let Some(state) = app.try_state::<ClipboardHistoryState>() {
                let suppressed = state
                    .suppressed_fingerprint
                    .lock()
                    .ok()
                    .and_then(|mut value| value.take());
                if suppressed.as_deref() == Some(&fingerprint) {
                    continue;
                }
            }

            if fingerprint != last_fingerprint {
                last_fingerprint = fingerprint.clone();
                let mut outgoing_snapshot = snapshot.clone();
                if let Some(state) = app.try_state::<ClipboardHistoryState>() {
                    if let Ok(mut history) = state.items.lock() {
                        let mut existing = history
                            .iter()
                            .find(|item| clipboard_fingerprint(item) == fingerprint)
                            .cloned()
                            .unwrap_or_else(|| snapshot.clone());
                        existing.captured_at = snapshot.captured_at;
                        existing.text = snapshot.text.clone();
                        existing.image_data_url = snapshot.image_data_url.clone();
                        existing.image_width = snapshot.image_width;
                        existing.image_height = snapshot.image_height;
                        existing.byte_size = snapshot.byte_size;
                        existing.image_dib = snapshot.image_dib.clone();
                        outgoing_snapshot = existing.clone();

                        history.retain(|item| clipboard_fingerprint(item) != fingerprint);
                        history.insert(0, existing);
                        history.truncate(CLIPBOARD_HISTORY_LIMIT);
                    }
                    save_clipboard_history_async(&state);
                }
                let _ = app.emit("dotime-clipboard-changed", outgoing_snapshot);
            }
        }
    }
}

fn start_clipboard_monitor(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<ClipboardHistoryState>() {
        ensure_clipboard_history_loaded(state.inner());
    }
    let Some(state) = app.try_state::<ClipboardMonitorState>() else {
        return;
    };
    let Ok(mut guard) = state.0.lock() else {
        return;
    };
    if guard.is_some() {
        return;
    }

    let (sender, receiver) = mpsc::channel();
    let app_handle = app.clone();
    thread::spawn(move || run_clipboard_monitor(app_handle, receiver));
    *guard = Some(sender);
}

fn stop_clipboard_monitor(app: &tauri::AppHandle) {
    let Some(state) = app.try_state::<ClipboardMonitorState>() else {
        return;
    };
    let Ok(mut guard) = state.0.lock() else {
        return;
    };
    if let Some(sender) = guard.take() {
        let _ = sender.send(());
    }
}

#[tauri::command]
fn enable_clipboard_monitor(app: tauri::AppHandle) -> Result<(), String> {
    start_clipboard_monitor(&app);
    Ok(())
}

#[tauri::command]
fn disable_clipboard_monitor(app: tauri::AppHandle) -> Result<(), String> {
    stop_clipboard_monitor(&app);
    Ok(())
}

fn clipboard_fingerprint(snapshot: &ClipboardSnapshot) -> String {
    match (&snapshot.text, &snapshot.image_data_url) {
        (Some(text), _) => format!("text:{}", text),
        (_, Some(image_data_url)) => format!(
            "image:{}:{}:{}",
            snapshot.image_width.unwrap_or_default(),
            snapshot.image_height.unwrap_or_default(),
            image_data_url.len()
        ),
        _ => format!(
            "{}:{}:{}",
            snapshot.kind,
            snapshot.image_width.unwrap_or_default(),
            snapshot.byte_size.unwrap_or_default()
        ),
    }
}

fn sorted_clipboard_history(mut items: Vec<ClipboardSnapshot>) -> Vec<ClipboardSnapshot> {
    items.sort_by(|left, right| {
        right
            .pinned
            .cmp(&left.pinned)
            .then_with(|| right.copy_count.cmp(&left.copy_count))
            .then_with(|| right.captured_at.cmp(&left.captured_at))
    });
    items
}

fn clipboard_history_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(data_directory(app)?.join(CLIPBOARD_HISTORY_FILE))
}

fn load_clipboard_history_from_path(path: &Path) -> Vec<ClipboardSnapshot> {
    let Ok(content) = fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(stored_items) = serde_json::from_str::<Vec<StoredClipboardSnapshot>>(&content) else {
        return Vec::new();
    };

    sorted_clipboard_history(
        stored_items
            .into_iter()
            .take(CLIPBOARD_HISTORY_LIMIT)
            .map(stored_clipboard_snapshot_to_runtime)
            .collect(),
    )
}

fn ensure_clipboard_history_loaded(state: &ClipboardHistoryState) {
    let Ok(mut loaded) = state.loaded.lock() else {
        return;
    };
    if *loaded {
        return;
    }
    let path = state
        .storage_path
        .lock()
        .ok()
        .and_then(|guard| guard.clone());
    let items = match path {
        Some(path) => load_clipboard_history_from_path(&path),
        None => Vec::new(),
    };
    if let Ok(mut items_guard) = state.items.lock() {
        *items_guard = items;
    }
    *loaded = true;
}

fn save_clipboard_history_async(state: &ClipboardHistoryState) {
    let path = match clipboard_storage_path(state) {
        Ok(path) => path,
        Err(error) => {
            eprintln!("failed to resolve clipboard history path: {error}");
            return;
        }
    };
    let Some(path) = path else {
        return;
    };

    let items = match state.items.lock() {
        Ok(items) => items.clone(),
        Err(error) => {
            eprintln!("failed to read clipboard history: {error}");
            return;
        }
    };

    thread::spawn(move || {
        if let Err(error) = write_clipboard_history_to_path(path, items) {
            eprintln!("failed to save clipboard history: {error}");
        }
    });
}

fn clipboard_storage_path(state: &ClipboardHistoryState) -> Result<Option<PathBuf>, String> {
    state
        .storage_path
        .lock()
        .map(|path| path.clone())
        .map_err(|error| error.to_string())
}

fn write_clipboard_history_to_path(
    path: PathBuf,
    items: Vec<ClipboardSnapshot>,
) -> Result<(), String> {
    let stored_items = sorted_clipboard_history(items)
        .into_iter()
        .take(CLIPBOARD_HISTORY_LIMIT)
        .map(runtime_clipboard_snapshot_to_stored)
        .collect::<Vec<_>>();
    let content = serde_json::to_string(&stored_items).map_err(|error| error.to_string())?;
    fs::write(path, content).map_err(|error| error.to_string())
}

fn runtime_clipboard_snapshot_to_stored(item: ClipboardSnapshot) -> StoredClipboardSnapshot {
    StoredClipboardSnapshot {
        id: item.id,
        kind: item.kind,
        captured_at: item.captured_at,
        text: item.text,
        image_data_url: item.image_data_url,
        image_width: item.image_width,
        image_height: item.image_height,
        byte_size: item.byte_size,
        pinned: item.pinned,
        copy_count: item.copy_count,
        image_dib_base64: item.image_dib.map(|dib| encode_base64(&dib)),
    }
}

fn stored_clipboard_snapshot_to_runtime(item: StoredClipboardSnapshot) -> ClipboardSnapshot {
    ClipboardSnapshot {
        id: item.id,
        kind: item.kind,
        captured_at: item.captured_at,
        text: item.text,
        image_data_url: item.image_data_url,
        image_width: item.image_width,
        image_height: item.image_height,
        byte_size: item.byte_size,
        pinned: item.pinned,
        copy_count: item.copy_count,
        image_dib: item.image_dib_base64.as_deref().and_then(decode_base64),
    }
}

fn format_byte_size(bytes: usize) -> String {
    if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / 1024.0 / 1024.0)
    } else if bytes >= 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes} B")
    }
}

#[cfg(windows)]
fn write_clipboard_snapshot(snapshot: &ClipboardSnapshot) -> Result<(), String> {
    write_windows_clipboard_snapshot(snapshot)
}

#[cfg(not(windows))]
fn write_clipboard_snapshot(_snapshot: &ClipboardSnapshot) -> Result<(), String> {
    Err("system clipboard writing is only supported on Windows".into())
}

#[cfg(windows)]
fn read_clipboard_snapshot() -> Option<ClipboardSnapshot> {
    read_windows_clipboard_snapshot()
}

#[cfg(not(windows))]
fn read_clipboard_snapshot() -> Option<ClipboardSnapshot> {
    None
}

#[cfg(windows)]
fn read_windows_clipboard_snapshot() -> Option<ClipboardSnapshot> {
    use std::ffi::c_void;
    use std::ptr::null_mut;

    type Hwnd = *mut c_void;
    type Handle = *mut c_void;

    const CF_UNICODETEXT: u32 = 13;
    const CF_DIB: u32 = 8;
    const BI_BITFIELDS: u32 = 3;

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: Hwnd) -> i32;
        fn CloseClipboard() -> i32;
        fn IsClipboardFormatAvailable(format: u32) -> i32;
        fn GetClipboardData(format: u32) -> Handle;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalLock(handle: Handle) -> *mut c_void;
        fn GlobalUnlock(handle: Handle) -> i32;
        fn GlobalSize(handle: Handle) -> usize;
    }

    unsafe {
        if OpenClipboard(null_mut()) == 0 {
            return None;
        }

        let snapshot = if IsClipboardFormatAvailable(CF_UNICODETEXT) != 0 {
            read_windows_clipboard_text(GetClipboardData(CF_UNICODETEXT), GlobalLock, GlobalUnlock)
        } else if IsClipboardFormatAvailable(CF_DIB) != 0 {
            read_windows_clipboard_dib(
                GetClipboardData(CF_DIB),
                GlobalLock,
                GlobalUnlock,
                GlobalSize,
                BI_BITFIELDS,
            )
        } else {
            None
        };

        CloseClipboard();
        snapshot
    }
}

#[cfg(windows)]
fn write_windows_clipboard_snapshot(snapshot: &ClipboardSnapshot) -> Result<(), String> {
    use std::ffi::c_void;
    use std::ptr::null_mut;

    type Hwnd = *mut c_void;
    type Handle = *mut c_void;

    const CF_UNICODETEXT: u32 = 13;
    const CF_DIB: u32 = 8;
    const GMEM_MOVEABLE: u32 = 0x0002;

    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: Hwnd) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(format: u32, mem: Handle) -> Handle;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> Handle;
        fn GlobalLock(handle: Handle) -> *mut c_void;
        fn GlobalUnlock(handle: Handle) -> i32;
    }

    if snapshot.kind == "image" && snapshot.image_dib.is_none() {
        return Err("这条图片记录缺少可复制的图片数据，请重新复制原图一次。".into());
    }
    if snapshot.kind != "image" && snapshot.text.is_none() {
        return Err("这条剪贴板记录没有可复制的内容。".into());
    }

    unsafe {
        if OpenClipboard(null_mut()) == 0 {
            return Err("failed to open clipboard".into());
        }

        if EmptyClipboard() == 0 {
            CloseClipboard();
            return Err("failed to empty clipboard".into());
        }

        let result = if snapshot.kind == "image" {
            if let Some(dib) = &snapshot.image_dib {
                write_windows_clipboard_dib(
                    dib,
                    GlobalAlloc,
                    GlobalLock,
                    GlobalUnlock,
                    SetClipboardData,
                    GMEM_MOVEABLE,
                    CF_DIB,
                )
            } else {
                Err("clipboard image item has no image data".into())
            }
        } else if let Some(text) = &snapshot.text {
            write_windows_clipboard_text(
                text,
                GlobalAlloc,
                GlobalLock,
                GlobalUnlock,
                SetClipboardData,
                GMEM_MOVEABLE,
                CF_UNICODETEXT,
            )
        } else {
            Err("clipboard item has no copyable content".into())
        };

        CloseClipboard();
        result
    }
}

#[cfg(windows)]
unsafe fn write_windows_clipboard_text(
    text: &str,
    global_alloc: unsafe extern "system" fn(u32, usize) -> *mut std::ffi::c_void,
    global_lock: unsafe extern "system" fn(*mut std::ffi::c_void) -> *mut std::ffi::c_void,
    global_unlock: unsafe extern "system" fn(*mut std::ffi::c_void) -> i32,
    set_clipboard_data: unsafe extern "system" fn(
        u32,
        *mut std::ffi::c_void,
    ) -> *mut std::ffi::c_void,
    flags: u32,
    format: u32,
) -> Result<(), String> {
    let mut utf16 = text.encode_utf16().collect::<Vec<_>>();
    utf16.push(0);
    let byte_len = utf16.len() * std::mem::size_of::<u16>();
    let handle = copy_bytes_to_global(
        utf16.as_ptr() as *const u8,
        byte_len,
        global_alloc,
        global_lock,
        global_unlock,
        flags,
    )?;
    if set_clipboard_data(format, handle).is_null() {
        Err("failed to set clipboard text".into())
    } else {
        Ok(())
    }
}

#[cfg(windows)]
unsafe fn write_windows_clipboard_dib(
    dib: &[u8],
    global_alloc: unsafe extern "system" fn(u32, usize) -> *mut std::ffi::c_void,
    global_lock: unsafe extern "system" fn(*mut std::ffi::c_void) -> *mut std::ffi::c_void,
    global_unlock: unsafe extern "system" fn(*mut std::ffi::c_void) -> i32,
    set_clipboard_data: unsafe extern "system" fn(
        u32,
        *mut std::ffi::c_void,
    ) -> *mut std::ffi::c_void,
    flags: u32,
    format: u32,
) -> Result<(), String> {
    let handle = copy_bytes_to_global(
        dib.as_ptr(),
        dib.len(),
        global_alloc,
        global_lock,
        global_unlock,
        flags,
    )?;
    if set_clipboard_data(format, handle).is_null() {
        Err("failed to set clipboard image".into())
    } else {
        Ok(())
    }
}

#[cfg(windows)]
unsafe fn copy_bytes_to_global(
    source: *const u8,
    byte_len: usize,
    global_alloc: unsafe extern "system" fn(u32, usize) -> *mut std::ffi::c_void,
    global_lock: unsafe extern "system" fn(*mut std::ffi::c_void) -> *mut std::ffi::c_void,
    global_unlock: unsafe extern "system" fn(*mut std::ffi::c_void) -> i32,
    flags: u32,
) -> Result<*mut std::ffi::c_void, String> {
    let handle = global_alloc(flags, byte_len);
    if handle.is_null() {
        return Err("failed to allocate clipboard memory".into());
    }

    let target = global_lock(handle) as *mut u8;
    if target.is_null() {
        return Err("failed to lock clipboard memory".into());
    }

    std::ptr::copy_nonoverlapping(source, target, byte_len);
    global_unlock(handle);
    Ok(handle)
}

#[cfg(windows)]
unsafe fn read_windows_clipboard_text(
    handle: *mut std::ffi::c_void,
    global_lock: unsafe extern "system" fn(*mut std::ffi::c_void) -> *mut std::ffi::c_void,
    global_unlock: unsafe extern "system" fn(*mut std::ffi::c_void) -> i32,
) -> Option<ClipboardSnapshot> {
    if handle.is_null() {
        return None;
    }

    let locked = global_lock(handle) as *const u16;
    if locked.is_null() {
        return None;
    }

    let mut len = 0usize;
    while *locked.add(len) != 0 {
        len += 1;
    }

    let text = String::from_utf16_lossy(std::slice::from_raw_parts(locked, len));
    global_unlock(handle);
    if text.is_empty() {
        return None;
    }

    let now = current_timestamp_millis();
    Some(ClipboardSnapshot {
        id: format!("clip-text-{now}"),
        kind: "text".into(),
        captured_at: now,
        byte_size: Some(text.len()),
        text: Some(text),
        image_data_url: None,
        image_width: None,
        image_height: None,
        pinned: false,
        copy_count: 0,
        image_dib: None,
    })
}

#[cfg(windows)]
unsafe fn read_windows_clipboard_dib(
    handle: *mut std::ffi::c_void,
    global_lock: unsafe extern "system" fn(*mut std::ffi::c_void) -> *mut std::ffi::c_void,
    global_unlock: unsafe extern "system" fn(*mut std::ffi::c_void) -> i32,
    global_size: unsafe extern "system" fn(*mut std::ffi::c_void) -> usize,
    bi_bitfields: u32,
) -> Option<ClipboardSnapshot> {
    if handle.is_null() {
        return None;
    }

    let size = global_size(handle);
    if size < 40 {
        return None;
    }

    let locked = global_lock(handle) as *const u8;
    if locked.is_null() {
        return None;
    }

    let dib = std::slice::from_raw_parts(locked, size);
    let width = read_i32_le(dib, 4).unsigned_abs() as usize;
    let height = read_i32_le(dib, 8).unsigned_abs() as usize;
    let image = build_bmp_data_url(dib, bi_bitfields);
    global_unlock(handle);

    let now = current_timestamp_millis();
    if size > CLIPBOARD_MAX_IMAGE_BYTES {
        return Some(ClipboardSnapshot {
            id: format!("clip-image-large-{now}"),
            kind: "image".into(),
            captured_at: now,
            text: Some(format!(
                "图片过大，已跳过预览（{} x {}，{}）",
                width,
                height,
                format_byte_size(size)
            )),
            image_data_url: None,
            image_width: Some(width),
            image_height: Some(height),
            byte_size: Some(size),
            pinned: false,
            copy_count: 0,
            image_dib: Some(dib.to_vec()),
        });
    }

    Some(ClipboardSnapshot {
        id: format!("clip-image-{now}"),
        kind: "image".into(),
        captured_at: now,
        text: None,
        image_data_url: image,
        image_width: Some(width),
        image_height: Some(height),
        byte_size: Some(size),
        pinned: false,
        copy_count: 0,
        image_dib: Some(dib.to_vec()),
    })
}

#[cfg(windows)]
fn build_bmp_data_url(dib: &[u8], bi_bitfields: u32) -> Option<String> {
    if dib.len() < 40 {
        return None;
    }

    let header_size = read_u32_le(dib, 0) as usize;
    let bit_count = read_u16_le(dib, 14);
    let compression = read_u32_le(dib, 16);
    let clr_used = read_u32_le(dib, 32) as usize;
    let palette_colors = if clr_used > 0 {
        clr_used
    } else if bit_count <= 8 {
        1usize << bit_count
    } else {
        0
    };
    let bitfield_bytes = if compression == bi_bitfields && header_size == 40 {
        12
    } else {
        0
    };
    let pixel_offset = 14 + header_size + bitfield_bytes + palette_colors * 4;
    let file_size = 14 + dib.len();

    let mut bmp = Vec::with_capacity(file_size);
    bmp.extend_from_slice(b"BM");
    bmp.extend_from_slice(&(file_size as u32).to_le_bytes());
    bmp.extend_from_slice(&[0, 0, 0, 0]);
    bmp.extend_from_slice(&(pixel_offset as u32).to_le_bytes());
    bmp.extend_from_slice(dib);

    Some(format!("data:image/bmp;base64,{}", encode_base64(&bmp)))
}

#[cfg(windows)]
fn read_u16_le(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([bytes[offset], bytes[offset + 1]])
}

#[cfg(windows)]
fn read_u32_le(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

#[cfg(windows)]
fn read_i32_le(bytes: &[u8], offset: usize) -> i32 {
    i32::from_le_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut output = String::with_capacity(bytes.len().div_ceil(3) * 4);

    for chunk in bytes.chunks(3) {
        let b0 = chunk[0];
        let b1 = *chunk.get(1).unwrap_or(&0);
        let b2 = *chunk.get(2).unwrap_or(&0);

        output.push(TABLE[(b0 >> 2) as usize] as char);
        output.push(TABLE[(((b0 & 0b0000_0011) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            output.push(TABLE[(((b1 & 0b0000_1111) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            output.push('=');
        }
        if chunk.len() > 2 {
            output.push(TABLE[(b2 & 0b0011_1111) as usize] as char);
        } else {
            output.push('=');
        }
    }

    output
}

fn decode_base64(value: &str) -> Option<Vec<u8>> {
    fn decode_char(byte: u8) -> Option<u8> {
        match byte {
            b'A'..=b'Z' => Some(byte - b'A'),
            b'a'..=b'z' => Some(byte - b'a' + 26),
            b'0'..=b'9' => Some(byte - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let bytes = value.as_bytes();
    if !bytes.len().is_multiple_of(4) {
        return None;
    }

    let mut output = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks(4) {
        let first = decode_char(chunk[0])?;
        let second = decode_char(chunk[1])?;
        let third = if chunk[2] == b'=' {
            0
        } else {
            decode_char(chunk[2])?
        };
        let fourth = if chunk[3] == b'=' {
            0
        } else {
            decode_char(chunk[3])?
        };

        output.push((first << 2) | (second >> 4));
        if chunk[2] != b'=' {
            output.push((second << 4) | (third >> 2));
        }
        if chunk[3] != b'=' {
            output.push((third << 6) | fourth);
        }
    }

    Some(output)
}

fn position_reminder_window(window: &tauri::WebviewWindow, item_count: usize) {
    let monitor = window
        .app_handle()
        .get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());

    if let Some(monitor) = monitor {
        let work_area = monitor.work_area();
        let (position, size) = reminder_window::frame(
            work_area.position,
            work_area.size,
            monitor.scale_factor(),
            item_count,
        );
        let _ = window.set_position(position);
        let _ = window.set_size(size);
    }
}

fn mini_subtasks_item_count(subtasks_group: &str) -> usize {
    serde_json::from_str::<serde_json::Value>(subtasks_group)
        .ok()
        .and_then(|value| {
            value
                .get("items")
                .and_then(|items| items.as_array().cloned())
        })
        .map(|items| items.len())
        .unwrap_or(0)
}

fn mini_subtasks_window_height(item_count: usize) -> f64 {
    (item_count as f64 * MINI_SUBTASKS_WINDOW_ROW_HEIGHT + MINI_SUBTASKS_WINDOW_VERTICAL_CHROME)
        .clamp(MINI_SUBTASKS_WINDOW_HEIGHT, MINI_SUBTASKS_WINDOW_MAX_HEIGHT)
}

fn pinned_subtasks_collapsed_height(item_count: usize) -> f64 {
    let shown = item_count.min(PINNED_SUBTASKS_MAX_COLLAPSED_ITEMS);
    shown as f64 * PINNED_SUBTASKS_ITEM_COLLAPSED_HEIGHT
        + shown.saturating_sub(1) as f64 * PINNED_SUBTASKS_LIST_GAP
        + PINNED_SUBTASKS_LIST_PADDING
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PinnedStackWindowLayout {
    #[serde(flatten)]
    placement: pinned_layout::Placement,
    parent_surface: Option<pinned_layout::Frame>,
    subtasks_surface: Option<pinned_layout::Frame>,
}

fn pinned_stack_layouts(app: &tauri::AppHandle) -> Result<Vec<PinnedStackWindowLayout>, String> {
    // Never hold a data mutex while querying or moving a native window.
    let pinned = app
        .state::<PinnedTodoState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let children = app
        .state::<PinnedSubtasksState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let options = app
        .state::<PinnedDockState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let main = app
        .get_webview_window("main")
        .ok_or("main window missing")?;
    let monitor = main
        .current_monitor()
        .map_err(|e| e.to_string())?
        .or(main.primary_monitor().map_err(|e| e.to_string())?)
        .ok_or("monitor missing")?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let work = pinned_layout::Frame {
        x: area.position.x as f64 / scale,
        y: area.position.y as f64 / scale,
        width: area.size.width as f64 / scale,
        height: area.size.height as f64 / scale,
    };
    let mut stacks = Vec::new();
    let mut detached = Vec::new();
    let mut slots: Vec<_> = pinned.keys().collect();
    slots.sort_by_key(|slot| slot.parse::<usize>().unwrap_or(usize::MAX));
    for slot in slots {
        let Some(todo) = pinned
            .get(slot)
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
        else {
            continue;
        };
        let option = options.get(slot).cloned().unwrap_or_default();
        let count = if option.children_hidden {
            0
        } else {
            children
                .get(slot)
                .map(|group| mini_subtasks_item_count(group))
                .unwrap_or_else(|| todo["subtaskTotal"].as_u64().unwrap_or(0) as usize)
        };
        let stack = pinned_layout::Stack {
            slot: slot.clone(),
            child_count: count,
            expanded: option.expanded,
        };
        if option.detached {
            detached.push(stack);
        } else {
            stacks.push(stack);
        }
    }
    let mut placements = pinned_layout::layout(&stacks, work);
    // A deliberately dragged group keeps its position; only docked groups reflow.
    for stack in detached {
        let Some(window) = app.get_webview_window(&format!("pinned-todo-{}", stack.slot)) else {
            continue;
        };
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        let visible = pinned_surface::visible_frame(&window.as_ref().window())?;
        let mut placement =
            pinned_layout::place_stack(&stack, visible.x + visible.width, visible.y, work.height);
        if let (Some(child), Some(monitor)) = (
            placement.subtasks.as_mut(),
            window.current_monitor().ok().flatten(),
        ) {
            let area = monitor.work_area();
            let top = area.position.y as f64 / scale + 4.0;
            let bottom = (area.position.y as f64 + area.size.height as f64) / scale - 4.0;
            if child.y + child.height > bottom {
                child.y = visible.y - child.height - 4.0;
            }
            child.y = child.y.clamp(top, (bottom - child.height).max(top));
        }
        placements.push(placement);
    }
    Ok(placements
        .into_iter()
        .map(|placement| {
            let right = placement.parent.x + placement.parent.width;
            let parent_surface = cfg!(windows).then_some(pinned_layout::Frame {
                x: right - 420.0,
                y: work.y,
                width: 420.0,
                height: work.height,
            });
            let subtasks_surface = cfg!(windows).then_some(pinned_layout::Frame {
                x: right - 380.0,
                y: work.y,
                width: 380.0,
                height: work.height,
            });
            PinnedStackWindowLayout {
                placement,
                parent_surface,
                subtasks_surface,
            }
        })
        .collect())
}

#[tauri::command]
fn get_pinned_stack_layout(
    app: tauri::AppHandle,
    slot: String,
) -> Result<Option<PinnedStackWindowLayout>, String> {
    Ok(pinned_stack_layouts(&app)?
        .into_iter()
        .find(|layout| layout.placement.slot == slot))
}

#[tauri::command]
fn update_pinned_stack_layout(
    app: tauri::AppHandle,
    slot: String,
    todo_id: String,
    expanded: bool,
    subtask_total: usize,
) -> Result<Option<PinnedStackWindowLayout>, String> {
    let changed_count = {
        let state = app.state::<PinnedTodoState>();
        let mut pinned = state.0.lock().map_err(|e| e.to_string())?;
        let Some(raw) = pinned.get_mut(&slot) else {
            return Ok(None);
        };
        let mut todo: serde_json::Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
        if todo["id"].as_str() != Some(todo_id.as_str()) {
            return Ok(None);
        }
        let changed = todo["subtaskTotal"].as_u64() != Some(subtask_total as u64);
        if changed {
            todo["subtaskTotal"] = serde_json::json!(subtask_total);
            *raw = todo.to_string();
        }
        changed
    };
    let changed_expanded = {
        let state = app.state::<PinnedDockState>();
        let mut options = state.0.lock().map_err(|e| e.to_string())?;
        let option = options.entry(slot.clone()).or_default();
        let changed = option.expanded != expanded;
        option.expanded = expanded;
        changed
    };
    if changed_count || changed_expanded {
        let _ = app.emit(PINNED_LAYOUT_UPDATED_EVENT, ());
    }
    get_pinned_stack_layout(app, slot)
}

fn position_pinned_todo_window(window: &tauri::WebviewWindow, index: usize) -> Result<(), String> {
    if let Some(layout) = get_pinned_stack_layout(window.app_handle().clone(), index.to_string())? {
        position_pinned_surface(window, layout.placement.parent, layout.parent_surface)?;
    }
    Ok(())
}

fn position_pinned_subtasks_window(
    window: &tauri::WebviewWindow,
    slot: &str,
) -> Result<(), String> {
    if let Some(layout) = get_pinned_stack_layout(window.app_handle().clone(), slot.to_string())? {
        if let Some(frame) = layout.placement.subtasks {
            position_pinned_surface(window, frame, layout.subtasks_surface)?;
        }
    }
    Ok(())
}

fn position_pinned_surface(
    window: &tauri::WebviewWindow,
    frame: pinned_layout::Frame,
    surface: Option<pinned_layout::Frame>,
) -> Result<(), String> {
    let canvas = surface.unwrap_or(frame);
    let native = window.as_ref().window();
    set_native_window_frame(&native, canvas.x, canvas.y, canvas.width, canvas.height)?;
    if surface.is_some() {
        pinned_surface::set_clip(
            &native,
            pinned_layout::Frame {
                x: frame.x - canvas.x,
                y: frame.y - canvas.y,
                ..frame
            },
        )?;
    }
    Ok(())
}

fn hide_mini_subtasks_windows(app: &tauri::AppHandle) {
    for (label, window) in app.webview_windows() {
        if is_mini_subtasks_window_label(&label) {
            let _ = window.hide();
        }
    }
}

fn hide_extra_mini_subtasks_windows(app: &tauri::AppHandle, keep_count: usize) {
    for (label, window) in app.webview_windows() {
        if let Some(index) = mini_subtasks_window_index(&label) {
            if index >= keep_count {
                let _ = window.hide();
            }
        }
    }
}

fn mini_subtasks_window_index(label: &str) -> Option<usize> {
    if label == "mini-subtasks" {
        Some(0)
    } else {
        label
            .strip_prefix("mini-subtasks-")
            .and_then(|index| index.parse::<usize>().ok())
    }
}

fn is_mini_subtasks_window_label(label: &str) -> bool {
    mini_subtasks_window_index(label).is_some()
}

fn position_mini_subtasks_window(window: &tauri::WebviewWindow, item_count: usize) {
    let main_window = window
        .app_handle()
        .get_webview_window("main")
        .or_else(|| window.app_handle().get_webview_window("reminder"));

    if let Some(main_window) = main_window {
        if let (Ok(position), Ok(size)) = (main_window.outer_position(), main_window.outer_size()) {
            let scale_factor = main_window.scale_factor().unwrap_or(1.0);
            let window_height = mini_subtasks_window_height(item_count) * scale_factor;
            let stack_gap = MINI_SUBTASKS_WINDOW_STACK_GAP * scale_factor;
            let margin = MINI_SUBTASKS_WINDOW_MARGIN * scale_factor;
            let parent_inset = MINI_SUBTASKS_PARENT_INSET * scale_factor;
            let max_window_width = MINI_SUBTASKS_WINDOW_WIDTH * scale_factor;
            let parent_width = size.width as f64;
            let window_width = (parent_width - parent_inset * 2.0)
                .min(max_window_width)
                .max(1.0);
            let monitor = main_window
                .current_monitor()
                .ok()
                .flatten()
                .or_else(|| main_window.primary_monitor().ok().flatten());
            let (mut x, mut stack_y) = (
                position.x as f64 + ((parent_width - window_width) / 2.0).max(0.0),
                position.y as f64 + size.height as f64 + stack_gap,
            );

            if let Some(monitor) = monitor {
                let work_area = monitor.work_area();
                let min_x = work_area.position.x as f64 + margin;
                let max_x = work_area.position.x as f64 + work_area.size.width as f64
                    - window_width
                    - margin;
                let min_y = work_area.position.y as f64 + margin;
                let max_y = work_area.position.y as f64 + work_area.size.height as f64
                    - window_height
                    - margin;

                if stack_y > max_y {
                    stack_y = position.y as f64 - window_height - stack_gap;
                }
                x = x.clamp(min_x, max_x.max(min_x));
                stack_y = stack_y.clamp(min_y, max_y.max(min_y));
            }

            let _ = window.set_position(PhysicalPosition::new(x, stack_y));
            let _ = window.set_size(PhysicalSize::new(window_width, window_height));
            return;
        }
    }

    let scale_factor = window.scale_factor().unwrap_or(1.0);
    let window_height = mini_subtasks_window_height(item_count) * scale_factor;
    let margin = MINI_SUBTASKS_WINDOW_MARGIN * scale_factor;
    let window_width = MINI_SUBTASKS_WINDOW_WIDTH * scale_factor;
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());

    if let Some(monitor) = monitor {
        let work_area = monitor.work_area();
        let x = work_area.position.x as f64 + margin;
        let y = work_area.position.y as f64 + margin;
        let _ = window.set_position(PhysicalPosition::new(x, y));
        let _ = window.set_size(PhysicalSize::new(window_width, window_height));
    }
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = restore_window_opacity(&window);
    }
}

#[cfg(windows)]
fn set_native_window_opacity(window: &tauri::Window, opacity: f64) -> Result<(), String> {
    use std::ffi::c_void;

    type Hwnd = *mut c_void;

    const GWL_EXSTYLE: i32 = -20;
    const LWA_ALPHA: u32 = 0x00000002;
    const WS_EX_LAYERED: i32 = 0x00080000;

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongW(hwnd: Hwnd, index: i32) -> i32;
        fn SetWindowLongW(hwnd: Hwnd, index: i32, new_long: i32) -> i32;
        fn SetLayeredWindowAttributes(hwnd: Hwnd, color_key: u32, alpha: u8, flags: u32) -> i32;
    }

    let opacity = opacity.clamp(MINI_OPACITY_MIN, MINI_OPACITY_MAX);
    let alpha = (opacity * 255.0).round() as u8;
    let hwnd = window.hwnd().map_err(|error| error.to_string())?.0;

    unsafe {
        let extended_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        SetWindowLongW(hwnd, GWL_EXSTYLE, extended_style | WS_EX_LAYERED);
        if SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA) == 0 {
            return Err("failed to set layered window opacity".into());
        }
    }

    Ok(())
}

#[cfg(windows)]
fn set_native_window_frame(
    window: &tauri::Window,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    use std::ffi::c_void;

    type Hwnd = *mut c_void;

    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            hwnd: Hwnd,
            hwnd_insert_after: Hwnd,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let position = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let native_x = (x * scale).round() as i32;
    let native_y = (y * scale).round() as i32;
    let native_width = (width * scale).round() as i32;
    let native_height = (height * scale).round() as i32;
    let same_position = position.x == native_x && position.y == native_y;
    let same_size = size.width as i32 == native_width && size.height as i32 == native_height;
    if same_position && same_size {
        return Ok(());
    }
    let flags = SWP_NOZORDER
        | SWP_NOACTIVATE
        | if same_position { SWP_NOMOVE } else { 0 }
        | if same_size { SWP_NOSIZE } else { 0 };
    let hwnd = window.hwnd().map_err(|error| error.to_string())?.0;
    let result = unsafe {
        SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            native_x,
            native_y,
            native_width,
            native_height,
            flags,
        )
    };
    if result == 0 {
        return Err("failed to set pinned window frame".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn set_native_window_frame(
    window: &tauri::Window,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    window
        .set_position(tauri::LogicalPosition::new(x, y))
        .map_err(|error| error.to_string())?;
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(|error| error.to_string())
}

#[cfg(windows)]
fn bring_native_window_to_front(window: &tauri::WebviewWindow) -> Result<(), String> {
    use std::ffi::c_void;

    type Hwnd = *mut c_void;

    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            hwnd: Hwnd,
            hwnd_insert_after: Hwnd,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    let hwnd = window.hwnd().map_err(|error| error.to_string())?.0;
    let result = unsafe {
        SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE,
        )
    };
    if result == 0 {
        return Err("failed to bring pinned window to front".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn bring_native_window_to_front(window: &tauri::WebviewWindow) -> Result<(), String> {
    window.set_focus().map_err(|error| error.to_string())
}

#[cfg(not(windows))]
fn set_native_window_opacity(_window: &tauri::Window, _opacity: f64) -> Result<(), String> {
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let (reminder_schedule_sender, reminder_schedule_receiver) = mpsc::channel();

    let builder = tauri::Builder::default();

    // 在其他插件和应用初始化之前拦截重复启动，唤起已有主窗口。
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main_window(app);
    }));

    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(ReminderState(Mutex::new(None)))
        .manage(updates::UpdateState::default())
        .manage(ReminderScheduleState(reminder_schedule_sender))
        .manage(MiniSubtasksState(Mutex::new(None)))
        .manage(PinnedTodoState(Mutex::new(HashMap::new())))
        .manage(PinnedSubtasksState(Mutex::new(HashMap::new())))
        .manage(PinnedDockState::default())
        .manage(PinnedStackTopmostState(Mutex::new(HashMap::new())))
        .manage(WindowOpacityState::default())
        .manage(ClipboardMonitorState(Mutex::new(None)))
        .manage(ClipboardHistoryState {
            items: Mutex::new(Vec::new()),
            loaded: Mutex::new(false),
            suppressed_fingerprint: Mutex::new(None),
            storage_path: Mutex::new(None),
        })
        .setup(move |app| {
            if let Some(state) = app.try_state::<ClipboardHistoryState>() {
                if let Ok(path) = clipboard_history_path(app.handle()) {
                    if let Ok(mut storage_path) = state.storage_path.lock() {
                        *storage_path = Some(path.clone());
                    }
                }
            }

            let reminder_app = app.handle().clone();
            thread::spawn(move || run_reminder_scheduler(reminder_app, reminder_schedule_receiver));

            let show_item = MenuItem::with_id(app, "show-main", "显示主窗口", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 doTime", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("doTime")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show-main" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                    | TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        ..
                    } => show_main_window(tray.app_handle()),
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            tray_builder.build(app)?;
            if let Some(window) = app.get_webview_window("reminder") {
                position_reminder_window(&window, 0);
            }
            hide_mini_subtasks_windows(app.handle());
            let notes_app = app.handle().clone();
            thread::spawn(move || sticky_notes::restore_open_windows(notes_app));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            sticky_notes::list_sticky_notes,
            sticky_notes::get_sticky_note,
            sticky_notes::list_sticky_note_summaries,
            sticky_notes::create_sticky_note,
            sticky_notes::open_sticky_note,
            sticky_notes::update_sticky_note,
            sticky_notes::save_sticky_note_bounds,
            sticky_notes::close_sticky_note,
            sticky_notes::delete_sticky_note,
            auto_backup::get_auto_backup_status,
            auto_backup::save_auto_backup_settings,
            auto_backup::write_auto_backup,
            auto_backup::open_auto_backup_directory,
            updates::check_for_updates,
            updates::download_update,
            updates::install_update,
            set_window_opacity,
            debug_log,
            set_pinned_window_frame,
            set_pinned_window_clip,
            get_pinned_subtasks_visible_frame,
            get_pinned_stack_layout,
            update_pinned_stack_layout,
            bring_pinned_stack_to_front,
            hide_main_window,
            close_reminder_window,
            close_clipboard_window,
            close_mini_subtasks_window,
            show_clipboard_window,
            enable_clipboard_monitor,
            disable_clipboard_monitor,
            show_mini_subtasks_window,
            mini_subtasks_window_ready,
            show_pinned_todo_window,
            pinned_todo_window_ready,
            get_active_pinned_todo,
            get_pinned_stack_always_on_top,
            set_pinned_stack_always_on_top,
            get_active_pinned_todos,
            remove_pinned_todo,
            get_active_pinned_subtasks_group,
            show_pinned_subtasks_window,
            pinned_subtasks_window_ready,
            close_pinned_subtasks_window,
            sync_pinned_subtasks_window_with_parent,
            move_pinned_subtasks_window_with_parent,
            sync_pinned_subtasks_window,
            open_external_url,
            show_reminder_window,
            get_active_reminder_group,
            schedule_reminders,
            clear_active_reminder_group,
            get_active_mini_subtasks_group,
            get_clipboard_history,
            get_clipboard_history_image,
            get_clipboard_history_size,
            clear_clipboard_history,
            remove_clipboard_history_item,
            copy_clipboard_history_item,
            toggle_clipboard_history_pin,
            persist_todo_images,
            get_data_directory,
            read_data_file,
            write_data_file,
            remove_data_file,
            migrate_data_directory,
            open_data_directory,
            read_todo_image,
            read_todo_image_file,
            remove_todo_images,
            cleanup_todo_images
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

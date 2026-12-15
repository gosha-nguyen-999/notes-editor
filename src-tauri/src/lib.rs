pub mod notes_fs;

use notes_fs::{display_path, to_platform_path, DirEntry, EntryKind, NotesFs};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::sync::{atomic::AtomicBool, Mutex};
use tauri::{AppHandle, Manager, State};
#[cfg(target_os = "android")]
use tauri::plugin::{Builder as PluginBuilder, PermissionState, PluginHandle};
#[cfg(target_os = "android")]
use tauri_plugin_notification::{Channel, Importance, NotificationExt, Schedule};
use tauri_plugin_clipboard_manager::ClipboardExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const CONFIG_FILENAME: &str = "config.json";
const NO_NOTES_FOLDER_ERROR: &str = "No notes folder chosen.";

static PROBE_COUNTER: AtomicU64 = AtomicU64::new(0);

#[cfg(not(any(target_os = "android", target_os = "ios")))]
struct QuitState {
    quitting: AtomicBool,
    quit_seq: AtomicU64,
    has_tray: AtomicBool,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
static SHORTCUT_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppConfig {
    notes_root: Option<String>,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn read_config(app_data_dir: &Path) -> AppConfig {
    let path = to_platform_path(&app_data_dir.join(CONFIG_FILENAME));
    let Ok(text) = fs::read_to_string(&path) else {
        return AppConfig::default();
    };
    serde_json::from_str::<AppConfig>(&text).unwrap_or_default()
}

fn write_config(app_data_dir: &Path, config: &AppConfig) -> Result<(), String> {
    let dir = to_platform_path(app_data_dir);
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Couldn't create app config folder: {e}"))?;

    let mut json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Couldn't encode config: {e}"))?;
    json.push('\n');

    let seq = PROBE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_path = to_platform_path(
        &app_data_dir.join(format!(".config-tmp-{}-{seq}", std::process::id())),
    );
    let target_path = to_platform_path(&app_data_dir.join(CONFIG_FILENAME));

    let write_res = (|| -> std::io::Result<()> {
        let mut file = File::create(&tmp_path)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Couldn't save config: {e}"));
    }

    if let Err(e) = fs::rename(&tmp_path, &target_path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Couldn't save config: {e}"));
    }

    Ok(())
}

fn clean_path_components(path: &Path) -> PathBuf {
    let mut clean = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                clean.pop();
            }
            other => clean.push(other.as_os_str()),
        }
    }
    clean
}

fn is_drive_or_fs_root(path: &Path) -> bool {
    !path.components().any(|c| matches!(c, Component::Normal(_)))
}

fn normalize_for_compare(path: &Path) -> PathBuf {
    let resolved = fs::canonicalize(to_platform_path(path))
        .unwrap_or_else(|_| clean_path_components(path));
    let displayed = display_path(&resolved);
    #[cfg(windows)]
    {
        PathBuf::from(displayed.to_lowercase())
    }
    #[cfg(not(windows))]
    {
        PathBuf::from(displayed)
    }
}

fn dir_has_markdown_pages(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(to_platform_path(dir)) else {
        return false;
    };
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_file() && name.to_lowercase().ends_with(".md") {
            return true;
        }
        if ft.is_dir() && dir_has_markdown_pages(&entry.path()) {
            return true;
        }
    }
    false
}

pub fn validate_notes_root(raw_path: &Path, app_data_dir: &Path) -> Result<PathBuf, String> {
    let raw_str = raw_path.as_os_str().to_string_lossy();
    if raw_str.trim().is_empty() {
        return Err("Please choose a folder.".to_string());
    }
    if !raw_path.is_absolute() {
        return Err("Please choose an absolute folder path.".to_string());
    }

    let cleaned = clean_path_components(&PathBuf::from(display_path(raw_path)));
    if is_drive_or_fs_root(&cleaned) {
        return Err(
            "A drive root can't be used as your notes folder. Choose a subfolder instead."
                .to_string(),
        );
    }

    let platform_path = to_platform_path(&cleaned);
    let meta = match fs::metadata(&platform_path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err("That folder doesn't exist.".to_string());
        }
        Err(e) => {
            return Err(format!("Couldn't open that folder: {e}"));
        }
    };

    if !meta.is_dir() {
        return Err("That path is a file, not a folder.".to_string());
    }

    let canonical = fs::canonicalize(&platform_path).unwrap_or_else(|_| cleaned.clone());
    let canonical_display = PathBuf::from(display_path(&canonical));
    if is_drive_or_fs_root(&canonical_display) {
        return Err(
            "A drive root can't be used as your notes folder. Choose a subfolder instead."
                .to_string(),
        );
    }

    let cmp_target = normalize_for_compare(&canonical_display);
    let cmp_app_data = normalize_for_compare(app_data_dir);
    if cmp_target == cmp_app_data || cmp_target.starts_with(&cmp_app_data) {
        let legacy_notes = app_data_dir.join("notes");
        let cmp_legacy = normalize_for_compare(&legacy_notes);
        let is_populated_legacy =
            cmp_target == cmp_legacy && dir_has_markdown_pages(&canonical_display);
        if !is_populated_legacy {
            return Err("Please choose a folder outside the app's data folder.".to_string());
        }
    }

    let dot_git = to_platform_path(&canonical_display.join(".git"));
    if let Ok(git_meta) = fs::symlink_metadata(&dot_git) {
        if git_meta.is_file() {
            return Err(
                "This folder contains a .git file (like a git submodule or worktree). Choose a regular folder or a full repository checkout instead."
                    .to_string(),
            );
        }
    }

    // Verify we can create and remove a temporary probe file inside the folder.
    let seq = PROBE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let probe_name = format!(".notes-editor-write-test-{}-{seq}", std::process::id());
    let probe_path = to_platform_path(&canonical_display.join(probe_name));
    match File::create(&probe_path) {
        Ok(mut f) => {
            let write_ok = f.write_all(b"ok");
            drop(f);
            let remove_ok = fs::remove_file(&probe_path);
            if write_ok.is_err() || remove_ok.is_err() {
                let _ = fs::remove_file(&probe_path);
                return Err(
                    "The app can't write and remove files in this folder. Check its permissions or choose another folder."
                        .to_string(),
                );
            }
        }
        Err(_) => {
            return Err(
                "The app can't write to this folder. Check its permissions or choose another folder."
                    .to_string(),
            );
        }
    }

    Ok(canonical_display)
}

pub struct FsRoots {
    app_data_dir: PathBuf,
    notes: RwLock<Option<NotesFs>>,
    device: NotesFs,
}

impl FsRoots {
    pub fn new(app_data_dir: PathBuf, notes_root: Option<PathBuf>) -> Self {
        let device_root = app_data_dir.join("device");
        Self {
            app_data_dir,
            notes: RwLock::new(notes_root.map(NotesFs::new)),
            device: NotesFs::new(device_root),
        }
    }

    pub fn from_app_data(app_data_dir: PathBuf) -> Self {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let notes_root = Some(app_data_dir.join("notes"));

        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let notes_root = {
            let cfg = read_config(&app_data_dir);
            cfg.notes_root.and_then(|raw| {
                let p = PathBuf::from(&raw);
                if p.is_absolute() && to_platform_path(&p).is_dir() {
                    Some(p)
                } else {
                    None
                }
            })
        };

        Self::new(app_data_dir, notes_root)
    }

    pub fn with_root<T>(
        &self,
        root: &str,
        f: impl FnOnce(&NotesFs) -> Result<T, String>,
    ) -> Result<T, String> {
        match root {
            "notes" => {
                let guard = self
                    .notes
                    .read()
                    .map_err(|_| "Notes folder state lock error".to_string())?;
                let Some(ref nfs) = *guard else {
                    return Err(NO_NOTES_FOLDER_ERROR.to_string());
                };
                f(nfs)
            }
            "device" => f(&self.device),
            other => Err(format!("Unknown file system root \"{other}\"")),
        }
    }

    pub fn notes_root(&self) -> Option<String> {
        let guard = self.notes.read().ok()?;
        guard.as_ref().map(|nfs| display_path(nfs.root()))
    }

    pub fn legacy_notes_root(&self) -> Option<String> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            None
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let legacy = self.app_data_dir.join("notes");
            if to_platform_path(&legacy).is_dir() && dir_has_markdown_pages(&legacy) {
                Some(display_path(&legacy))
            } else {
                None
            }
        }
    }

    pub fn set_notes_root(&self, raw_path: &str) -> Result<String, String> {
        let validated = validate_notes_root(Path::new(raw_path), &self.app_data_dir)?;
        let display = display_path(&validated);

        write_config(
            &self.app_data_dir,
            &AppConfig {
                notes_root: Some(display.clone()),
            },
        )?;

        let mut guard = self
            .notes
            .write()
            .map_err(|_| "Notes folder state lock error".to_string())?;
        *guard = Some(NotesFs::new(validated));
        Ok(display)
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn parse_global_shortcut(text: &str) -> Result<Shortcut, String> {
    let mut mods = Modifiers::empty();
    let mut key_code: Option<Code> = None;

    for raw in text.split('+') {
        let part = raw.trim();
        if part.is_empty() {
            return Err(format!("Invalid shortcut \"{text}\""));
        }
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" | "mod" | "cmd" => mods |= Modifiers::CONTROL,
            "alt" => mods |= Modifiers::ALT,
            "shift" => mods |= Modifiers::SHIFT,
            "meta" | "super" => mods |= Modifiers::SUPER,
            _ => {
                if key_code.is_some() {
                    return Err(format!("Multiple keys in shortcut \"{text}\""));
                }
                let code = match part {
                    "A" | "a" => Code::KeyA,
                    "B" | "b" => Code::KeyB,
                    "C" | "c" => Code::KeyC,
                    "D" | "d" => Code::KeyD,
                    "E" | "e" => Code::KeyE,
                    "F" | "f" => Code::KeyF,
                    "G" | "g" => Code::KeyG,
                    "H" | "h" => Code::KeyH,
                    "I" | "i" => Code::KeyI,
                    "J" | "j" => Code::KeyJ,
                    "K" | "k" => Code::KeyK,
                    "L" | "l" => Code::KeyL,
                    "M" | "m" => Code::KeyM,
                    "N" | "n" => Code::KeyN,
                    "O" | "o" => Code::KeyO,
                    "P" | "p" => Code::KeyP,
                    "Q" | "q" => Code::KeyQ,
                    "R" | "r" => Code::KeyR,
                    "S" | "s" => Code::KeyS,
                    "T" | "t" => Code::KeyT,
                    "U" | "u" => Code::KeyU,
                    "V" | "v" => Code::KeyV,
                    "W" | "w" => Code::KeyW,
                    "X" | "x" => Code::KeyX,
                    "Y" | "y" => Code::KeyY,
                    "Z" | "z" => Code::KeyZ,
                    "0" => Code::Digit0,
                    "1" => Code::Digit1,
                    "2" => Code::Digit2,
                    "3" => Code::Digit3,
                    "4" => Code::Digit4,
                    "5" => Code::Digit5,
                    "6" => Code::Digit6,
                    "7" => Code::Digit7,
                    "8" => Code::Digit8,
                    "9" => Code::Digit9,
                    "F1" | "f1" => Code::F1,
                    "F2" | "f2" => Code::F2,
                    "F3" | "f3" => Code::F3,
                    "F4" | "f4" => Code::F4,
                    "F5" | "f5" => Code::F5,
                    "F6" | "f6" => Code::F6,
                    "F7" | "f7" => Code::F7,
                    "F8" | "f8" => Code::F8,
                    "F9" | "f9" => Code::F9,
                    "F10" | "f10" => Code::F10,
                    "F11" | "f11" => Code::F11,
                    "F12" | "f12" => Code::F12,
                    "[" => Code::BracketLeft,
                    "]" => Code::BracketRight,
                    "." => Code::Period,
                    "," => Code::Comma,
                    "/" => Code::Slash,
                    ";" => Code::Semicolon,
                    "'" => Code::Quote,
                    "-" => Code::Minus,
                    "=" => Code::Equal,
                    "`" => Code::Backquote,
                    "\\" => Code::Backslash,
                    "Enter" | "enter" => Code::Enter,
                    "Tab" | "tab" => Code::Tab,
                    "Space" | "space" => Code::Space,
                    "Backspace" | "backspace" => Code::Backspace,
                    "Delete" | "delete" => Code::Delete,
                    "Esc" | "esc" | "Escape" | "escape" => Code::Escape,
                    "Up" | "up" => Code::ArrowUp,
                    "Down" | "down" => Code::ArrowDown,
                    "Left" | "left" => Code::ArrowLeft,
                    "Right" | "right" => Code::ArrowRight,
                    "Home" | "home" => Code::Home,
                    "End" | "end" => Code::End,
                    "PageUp" | "pageup" => Code::PageUp,
                    "PageDown" | "pagedown" => Code::PageDown,
                    _ => return Err(format!("Unsupported shortcut key \"{part}\"")),
                };
                key_code = Some(code);
            }
        }
    }

    let code = key_code.ok_or_else(|| format!("Missing key in shortcut \"{text}\""))?;
    let opt_mods = if mods.is_empty() { None } else { Some(mods) };
    Ok(Shortcut::new(opt_mods, code))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn ensure_capture_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(win) = app.get_webview_window("capture") {
        return Some(win);
    }
    WebviewWindowBuilder::new(
        app,
        "capture",
        WebviewUrl::App("index.html?window=capture".into()),
    )
    .title("Quick Capture")
    .inner_size(552.0, 204.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .build()
    .ok()
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn show_capture_window(app: &AppHandle) {
    let Some(win) = ensure_capture_window(app) else {
        return;
    };

    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|pos| app.monitor_from_point(pos.x, pos.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    if let Some(mon) = monitor {
        let mon_pos = mon.position();
        let mon_size = mon.size();
        let win_size = win.outer_size().unwrap_or(PhysicalSize::new(552, 204));
        let x = mon_pos.x + ((mon_size.width as i32 - win_size.width as i32) / 2);
        let y = mon_pos.y + ((mon_size.height as i32 - win_size.height as i32) / 2);
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }

    let _ = win.show();
    let _ = win.unminimize();
    let _ = win.set_focus();

    let triggered_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let _ = win.emit("capture-open", triggered_ms);
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn finish_quit(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
    app.exit(0);
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn begin_quit(app: &AppHandle) {
    let seq = if let Some(state) = app.try_state::<QuitState>() {
        if state.quitting.swap(true, Ordering::SeqCst) {
            return;
        }
        state.quit_seq.fetch_add(1, Ordering::SeqCst) + 1
    } else {
        0
    };
    if let Some(capture) = app.get_webview_window("capture") {
        let _ = capture.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("app-quit-requested", ());
        let fallback_app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(8));
            let still_same_quit = fallback_app
                .try_state::<QuitState>()
                .map(|s| {
                    s.quitting.load(Ordering::SeqCst)
                        && s.quit_seq.load(Ordering::SeqCst) == seq
                })
                .unwrap_or(true);
            if still_same_quit {
                finish_quit(&fallback_app);
            }
        });
    } else {
        finish_quit(app);
    }
}

#[tauri::command]
async fn get_notes_root(roots: State<'_, FsRoots>) -> Result<Option<String>, String> {
    Ok(roots.notes_root())
}

#[tauri::command]
async fn get_legacy_notes_root(roots: State<'_, FsRoots>) -> Result<Option<String>, String> {
    Ok(roots.legacy_notes_root())
}

#[tauri::command]
async fn set_notes_root(roots: State<'_, FsRoots>, path: String) -> Result<String, String> {
    roots.set_notes_root(&path)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn pick_notes_folder(
    app: AppHandle,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    let mut builder = app.dialog().file().set_title("Choose notes folder");
    if let Some(dir) = initial_dir {
        let p = PathBuf::from(&dir);
        if to_platform_path(&p).is_dir() {
            builder = builder.set_directory(p);
        }
    }
    builder.pick_folder(move |folder| {
        let picked = folder
            .and_then(|f| f.into_path().ok())
            .map(|p| display_path(&p));
        let _ = tx.send(picked);
    });
    tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| e.to_string())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn pick_notes_folder(_initial_dir: Option<String>) -> Result<Option<String>, String> {
    Ok(None)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn register_capture_shortcut(app: AppHandle, key: Option<String>) -> Result<(), String> {
    let _guard = SHORTCUT_LOCK
        .lock()
        .map_err(|_| "Shortcut lock error".to_string())?;
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let Some(raw_key) = key.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return Ok(());
    };

    let shortcut = parse_global_shortcut(&raw_key)?;
    gs.on_shortcut(shortcut, move |app_handle, _sc, event| {
        if event.state == ShortcutState::Pressed {
            show_capture_window(app_handle);
        }
    })
    .map_err(|e| e.to_string())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn register_capture_shortcut(_key: Option<String>) -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn open_capture_window(app: AppHandle) -> Result<(), String> {
    show_capture_window(&app);
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn open_capture_window() -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn hide_capture_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("capture") {
        let _ = win.hide();
    }
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn hide_capture_window() -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn open_main_window(app: AppHandle) -> Result<(), String> {
    show_main_window(&app);
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn open_main_window() -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn notify_inbox_captured(app: AppHandle, page_path: String) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.emit("inbox-captured", page_path);
    }
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn notify_inbox_captured(_page_path: String) -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn confirm_quit(app: AppHandle) -> Result<(), String> {
    if let Some(state) = app.try_state::<QuitState>() {
        state.quit_seq.fetch_add(1, Ordering::SeqCst);
        state.quitting.store(true, Ordering::SeqCst);
    }
    finish_quit(&app);
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn confirm_quit() -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn cancel_quit(app: AppHandle) -> Result<(), String> {
    if let Some(state) = app.try_state::<QuitState>() {
        state.quit_seq.fetch_add(1, Ordering::SeqCst);
        state.quitting.store(false, Ordering::SeqCst);
    }
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn cancel_quit() -> Result<(), String> {
    Ok(())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn request_quit(app: AppHandle) -> Result<(), String> {
    begin_quit(&app);
    Ok(())
}

#[cfg(any(target_os = "android", target_os = "ios"))]
#[tauri::command]
async fn request_quit() -> Result<(), String> {
    Ok(())
}

#[tauri::command]
async fn fs_list(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Vec<DirEntry>, String> {
    roots.with_root(&root, |nfs| nfs.list(&path))
}

#[tauri::command]
async fn fs_exists(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Option<EntryKind>, String> {
    roots.with_root(&root, |nfs| nfs.exists(&path))
}

#[tauri::command]
async fn fs_read_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<String, String> {
    roots.with_root(&root, |nfs| nfs.read_text(&path))
}

#[tauri::command]
async fn fs_list_all(
    roots: State<'_, FsRoots>,
    root: String,
) -> Result<std::collections::HashMap<String, Vec<DirEntry>>, String> {
    roots.with_root(&root, |nfs| nfs.list_all())
}

#[tauri::command]
async fn fs_read_many_text(
    roots: State<'_, FsRoots>,
    root: String,
    paths: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    roots.with_root(&root, |nfs| nfs.read_many_text(&paths))
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut clean: Vec<u8> = Vec::with_capacity(input.len());
    for b in input.bytes() {
        if matches!(b, b' ' | b'\n' | b'\r' | b'\t') {
            continue;
        }
        clean.push(b);
    }

    if clean.is_empty() {
        return Ok(Vec::new());
    }
    if clean.len() % 4 != 0 {
        return Err("Invalid base64 payload length.".to_string());
    }

    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    let last_chunk_idx = clean.len() / 4 - 1;

    for (idx, chunk) in clean.chunks_exact(4).enumerate() {
        let a = val(chunk[0]).ok_or_else(|| "Invalid base64 character.".to_string())?;
        let b = val(chunk[1]).ok_or_else(|| "Invalid base64 character.".to_string())?;

        if chunk[2] == b'=' {
            if chunk[3] != b'=' || idx != last_chunk_idx {
                return Err("Invalid base64 padding.".to_string());
            }
            out.push((a << 2) | (b >> 4));
            break;
        }

        let c = val(chunk[2]).ok_or_else(|| "Invalid base64 character.".to_string())?;

        if chunk[3] == b'=' {
            if idx != last_chunk_idx {
                return Err("Invalid base64 padding.".to_string());
            }
            out.push((a << 2) | (b >> 4));
            out.push((b << 4) | (c >> 2));
            break;
        }

        let d = val(chunk[3]).ok_or_else(|| "Invalid base64 character.".to_string())?;
        out.push((a << 2) | (b >> 4));
        out.push((b << 4) | (c >> 2));
        out.push((c << 6) | d);
    }

    Ok(out)
}

#[tauri::command]
async fn fs_read_bytes(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    let bytes = roots.with_root(&root, |nfs| nfs.read_bytes(&path))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn fs_write_bytes(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
    data_base64: String,
) -> Result<(), String> {
    let bytes = decode_base64(&data_base64)?;
    roots.with_root(&root, |nfs| nfs.write_bytes(&path, &bytes))
}

#[tauri::command]
async fn fs_write_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
    text: String,
) -> Result<(), String> {
    roots.with_root(&root, |nfs| nfs.write_text(&path, &text))
}

#[tauri::command]
async fn open_attachment(
    app: AppHandle,
    roots: State<'_, FsRoots>,
    path: String,
) -> Result<(), String> {
    let full = roots.with_root("notes", |nfs| nfs.resolve_attachment_for_open(&path))?;
    app.opener()
        .open_path(display_path(&full), None::<&str>)
        .map_err(|e| format!("Couldn't open attachment: {e}"))
}

#[tauri::command]
async fn fs_rename(
    roots: State<'_, FsRoots>,
    root: String,
    from: String,
    to: String,
) -> Result<(), String> {
    roots.with_root(&root, |nfs| nfs.rename(&from, &to))
}

#[tauri::command]
async fn fs_remove(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<(), String> {
    roots.with_root(&root, |nfs| nfs.remove(&path))
}

const BLOCKED_LINK_MESSAGE: &str = "This kind of link can't be opened.";

const BLOCKED_SCHEMES: &[&str] = &[
    "file",
    "javascript",
    "data",
    "vbscript",
    "ms-msdt",
    "search-ms",
    "search",
    "ms-officecmd",
    "ms-cxh",
    "ms-appinstaller",
    "shell",
];

fn validate_external_href(href: &str) -> Result<&str, String> {
    let trimmed = href.trim();
    if trimmed.is_empty() || trimmed.starts_with('\\') || trimmed.starts_with('/') {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    }
    let Some(colon) = trimmed.find(':') else {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    };
    let scheme = &trimmed[..colon];
    // Reject single-character schemes (e.g. Windows drive letters C:\...) and malformed schemes.
    if scheme.len() < 2
        || !scheme.as_bytes()[0].is_ascii_alphabetic()
        || !scheme
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'))
    {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    }
    if BLOCKED_SCHEMES
        .iter()
        .any(|blocked| scheme.eq_ignore_ascii_case(blocked))
    {
        return Err(BLOCKED_LINK_MESSAGE.to_string());
    }
    Ok(trimmed)
}

#[tauri::command]
async fn open_external(app: AppHandle, href: String) -> Result<(), String> {
    let validated = validate_external_href(&href)?;
    app.opener()
        .open_url(validated, None::<&str>)
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleOAuthLoopbackResult {
    callback_url: String,
    redirect_uri: String,
}

fn percent_encode_uri_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn build_google_oauth_url(
    auth_url_template: &str,
    redirect_uri: &str,
) -> Result<String, String> {
    let trimmed = auth_url_template.trim();
    if !trimmed.contains("__REDIRECT_URI__") {
        return Err("Google OAuth URL template is missing redirect placeholder.".to_string());
    }
    let encoded_redirect = percent_encode_uri_component(redirect_uri);
    let url = trimmed.replace("__REDIRECT_URI__", &encoded_redirect);
    if !url.starts_with("https://accounts.google.com/")
        || url.bytes().any(|b| b <= 0x20 || b == 0x7f)
    {
        return Err("Only https://accounts.google.com/ OAuth URLs are allowed.".to_string());
    }
    Ok(url)
}

#[tauri::command]
async fn google_oauth_loopback(
    app: AppHandle,
    auth_url_template: String,
    timeout_secs: Option<u64>,
) -> Result<GoogleOAuthLoopbackResult, String> {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Couldn't start local sign-in server: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Couldn't read local sign-in port: {e}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let auth_url = build_google_oauth_url(&auth_url_template, &redirect_uri)?;

    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Couldn't configure local sign-in server: {e}"))?;

    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Couldn't open browser for Google sign-in: {e}"))?;

    let timeout = Duration::from_secs(timeout_secs.unwrap_or(180).clamp(5, 600));
    let redirect_uri_for_thread = redirect_uri.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let deadline = Instant::now() + timeout;
        loop {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buf = [0u8; 8192];
                    let n = match stream.read(&mut buf) {
                        Ok(n) if n > 0 => n,
                        _ => continue,
                    };
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");
                    let mut parts = first_line.split_whitespace();
                    let method = parts.next().unwrap_or("");
                    let target = parts.next().unwrap_or("");

                    if method == "GET" && (target == "/callback" || target.starts_with("/callback?"))
                    {
                        let html = "<!doctype html><html><head><meta charset=\"utf-8\"><title>Signed in</title></head><body style=\"font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:48px 16px;color:#222\"><h2>Signed in to Notes Editor</h2><p>You can close this tab and return to the app.</p></body></html>";
                        let response = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                            html.len(),
                            html
                        );
                        let _ = stream.write_all(response.as_bytes());
                        let _ = stream.flush();
                        return Ok(GoogleOAuthLoopbackResult {
                            callback_url: format!("http://127.0.0.1:{port}{target}"),
                            redirect_uri: redirect_uri_for_thread,
                        });
                    } else {
                        let not_found =
                            "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                        let _ = stream.write_all(not_found.as_bytes());
                        let _ = stream.flush();
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if Instant::now() >= deadline {
                        return Err(
                            "Google sign-in timed out. Please try again.".to_string(),
                        );
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(e) => {
                    return Err(format!("Sign-in listener error: {e}"));
                }
            }
        }
    })
    .await
    .map_err(|e| format!("Sign-in task failed: {e}"))?
}

#[tauri::command]
async fn read_clipboard_text(app: AppHandle) -> Result<String, String> {
    app.clipboard().read_text().map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_clipboard_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_clipboard_html(
    app: AppHandle,
    html: String,
    alt_text: String,
) -> Result<(), String> {
    app.clipboard()
        .write_html(html, Some(alt_text))
        .map_err(|e| e.to_string())
}

fn validate_account_key(account_key: &str) -> Result<&str, String> {
    let trimmed = account_key.trim();
    let rest = trimmed
        .strip_prefix("github:")
        .or_else(|| trimmed.strip_prefix("google:"));
    let Some(rest) = rest else {
        return Err("Invalid account key.".to_string());
    };
    if rest.is_empty()
        || trimmed.len() > 200
        || trimmed.bytes().any(|b| b < 0x21 || b == 0x7f)
    {
        return Err("Invalid account key.".to_string());
    }
    Ok(trimmed)
}

#[cfg(windows)]
fn keyring_entry(account_key: &str) -> Result<keyring::Entry, String> {
    let target = format!("notes-editor:{account_key}");
    keyring::Entry::new_with_target(&target, "notes-editor", account_key)
        .map_err(|_| "Couldn't access Windows Credential Manager.".to_string())
}

#[cfg(target_os = "android")]
struct AndroidTokenStore<R: tauri::Runtime>(PluginHandle<R>);

#[cfg(target_os = "android")]
struct AndroidSystemSettings<R: tauri::Runtime>(PluginHandle<R>);

#[cfg(target_os = "android")]
const SYNC_REMINDER_ID: i32 = 3501;

#[cfg(target_os = "android")]
const SYNC_REMINDER_CHANNEL_ID: &str = "sync-reminders";

#[cfg(target_os = "android")]
const SYNC_REMINDER_CHANNEL_NAME: &str = "Sync reminders";

#[cfg(target_os = "android")]
fn permission_state_str(state: PermissionState) -> String {
    match state {
        PermissionState::Granted => "granted".to_string(),
        PermissionState::Denied => "denied".to_string(),
        PermissionState::Prompt | PermissionState::PromptWithRationale => "prompt".to_string(),
    }
}

#[cfg(target_os = "android")]
fn ensure_reminder_channel(app: &AppHandle) {
    let channel = Channel::builder(SYNC_REMINDER_CHANNEL_ID, SYNC_REMINDER_CHANNEL_NAME)
        .importance(Importance::Default)
        .build();
    let _ = app.notification().create_channel(channel);
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AndroidTokenSaveArgs<'a> {
    account_key: &'a str,
    token: &'a str,
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AndroidTokenKeyArgs<'a> {
    account_key: &'a str,
}

#[cfg(target_os = "android")]
#[derive(Deserialize)]
struct AndroidTokenLoadResult {
    token: Option<String>,
}

#[tauri::command]
async fn token_save(
    app: AppHandle,
    account_key: String,
    token: String,
) -> Result<(), String> {
    let key = validate_account_key(&account_key)?;
    let secret = token.trim();
    if secret.is_empty() {
        return Err("Token can't be empty.".to_string());
    }

    #[cfg(windows)]
    {
        let _ = app;
        let entry = keyring_entry(key)?;
        entry
            .set_password(secret)
            .map_err(|_| "Couldn't save the token to Windows Credential Manager.".to_string())
    }

    #[cfg(target_os = "android")]
    {
        let store = app.state::<AndroidTokenStore<tauri::Wry>>();
        store
            .0
            .run_mobile_plugin::<()>(
                "save",
                AndroidTokenSaveArgs {
                    account_key: key,
                    token: secret,
                },
            )
            .map_err(|_| "Couldn't save the token securely.".to_string())
    }

    #[cfg(not(any(windows, target_os = "android")))]
    {
        let _ = (app, key, secret);
        Err("Secure token storage is not supported on this platform.".to_string())
    }
}

#[tauri::command]
async fn token_load(app: AppHandle, account_key: String) -> Result<Option<String>, String> {
    let key = validate_account_key(&account_key)?;

    #[cfg(windows)]
    {
        let _ = app;
        let entry = keyring_entry(key)?;
        match entry.get_password() {
            Ok(pw) => Ok(Some(pw)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Couldn't read the token from Windows Credential Manager.".to_string()),
        }
    }

    #[cfg(target_os = "android")]
    {
        let store = app.state::<AndroidTokenStore<tauri::Wry>>();
        let res = store
            .0
            .run_mobile_plugin::<AndroidTokenLoadResult>(
                "load",
                AndroidTokenKeyArgs { account_key: key },
            )
            .map_err(|_| "Couldn't read the token securely.".to_string())?;
        Ok(res.token)
    }

    #[cfg(not(any(windows, target_os = "android")))]
    {
        let _ = (app, key);
        Ok(None)
    }
}

#[tauri::command]
async fn token_clear(app: AppHandle, account_key: String) -> Result<(), String> {
    let key = validate_account_key(&account_key)?;

    #[cfg(windows)]
    {
        let _ = app;
        let entry = keyring_entry(key)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => {
                Err("Couldn't remove the token from Windows Credential Manager.".to_string())
            }
        }
    }

    #[cfg(target_os = "android")]
    {
        let store = app.state::<AndroidTokenStore<tauri::Wry>>();
        store
            .0
            .run_mobile_plugin::<()>("clear", AndroidTokenKeyArgs { account_key: key })
            .map_err(|_| "Couldn't remove the token securely.".to_string())
    }

    #[cfg(not(any(windows, target_os = "android")))]
    {
        let _ = (app, key);
        Ok(())
    }
}

#[tauri::command]
async fn get_device_hostname() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let name = std::env::var("COMPUTERNAME")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        Ok(name)
    }
    #[cfg(not(windows))]
    {
        Ok(None)
    }
}

#[tauri::command]
async fn reminder_permission_state(app: AppHandle) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let state = app
            .notification()
            .permission_state()
            .map_err(|e| e.to_string())?;
        Ok(permission_state_str(state))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok("granted".to_string())
    }
}

#[tauri::command]
async fn reminder_request_permission(app: AppHandle) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let state = app
            .notification()
            .request_permission()
            .map_err(|e| e.to_string())?;
        Ok(permission_state_str(state))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok("granted".to_string())
    }
}

#[tauri::command]
async fn reminder_schedule(app: AppHandle, at_iso: String, text: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        ensure_reminder_channel(&app);
        let _ = app.notification().cancel(vec![SYNC_REMINDER_ID]);
        let schedule: Schedule = serde_json::from_value(serde_json::json!({
            "at": {
                "date": at_iso,
                "repeating": false,
                "allowWhileIdle": true
            }
        }))
        .map_err(|e| format!("Invalid reminder time: {e}"))?;
        app.notification()
            .builder()
            .id(SYNC_REMINDER_ID)
            .channel_id(SYNC_REMINDER_CHANNEL_ID)
            .icon("ic_stat_notes")
            .title("Notes Editor")
            .body(&text)
            .large_body(&text)
            .auto_cancel()
            .schedule(schedule)
            .show()
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, at_iso, text);
        Ok(())
    }
}

#[tauri::command]
async fn reminder_cancel(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = app.notification().cancel(vec![SYNC_REMINDER_ID]);
        let _ = app.notification().remove_active(vec![SYNC_REMINDER_ID]);
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(())
    }
}

#[tauri::command]
async fn open_notification_settings(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let settings = app.state::<AndroidSystemSettings<tauri::Wry>>();
        settings
            .0
            .run_mobile_plugin::<()>("openNotificationSettings", ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_notification::init())
        .plugin(
            PluginBuilder::<tauri::Wry>::new("token-store")
                .setup(|app, api| {
                    let handle =
                        api.register_android_plugin("com.noteseditor.app", "TokenStorePlugin")?;
                    app.manage(AndroidTokenStore(handle));
                    Ok(())
                })
                .build(),
        )
        .plugin(
            PluginBuilder::<tauri::Wry>::new("system-settings")
                .setup(|app, api| {
                    let handle = api.register_android_plugin(
                        "com.noteseditor.app",
                        "SystemSettingsPlugin",
                    )?;
                    app.manage(AndroidSystemSettings(handle));
                    Ok(())
                })
                .build(),
        );

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let (quitting, has_tray) = window
                    .app_handle()
                    .try_state::<QuitState>()
                    .map(|s| {
                        (
                            s.quitting.load(Ordering::SeqCst),
                            s.has_tray.load(Ordering::SeqCst),
                        )
                    })
                    .unwrap_or((false, false));
                if !quitting {
                    api.prevent_close();
                    if window.label() == "main" && !has_tray {
                        begin_quit(window.app_handle());
                    } else {
                        let _ = window.hide();
                        if window.label() == "main" {
                            let _ = window.emit("main-window-hidden", ());
                        }
                    }
                }
            }
        });

    builder
        .setup(|app| {
            let base = app.path().app_data_dir()?;
            app.manage(FsRoots::from_app_data(base));

            #[cfg(target_os = "android")]
            {
                ensure_reminder_channel(app.handle());
            }

            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                app.manage(QuitState {
                    quitting: AtomicBool::new(false),
                    quit_seq: AtomicU64::new(0),
                    has_tray: AtomicBool::new(false),
                });

                // Pre-create hidden capture window once so global shortcut opens instantly.
                let _ = ensure_capture_window(app.handle());

                let open_item =
                    MenuItem::with_id(app, "open", "Open Notes Editor", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

                let mut tray = TrayIconBuilder::with_id("main-tray")
                    .tooltip("Notes Editor")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app_handle, event| match event.id().as_ref() {
                        "open" => show_main_window(app_handle),
                        "quit" => begin_quit(app_handle),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray_icon, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            show_main_window(tray_icon.app_handle());
                        }
                    });

                if let Some(icon) = app.default_window_icon().cloned() {
                    tray = tray.icon(icon);
                }

                if tray.build(app).is_ok() {
                    if let Some(state) = app.try_state::<QuitState>() {
                        state.has_tray.store(true, Ordering::SeqCst);
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_notes_root,
            get_legacy_notes_root,
            set_notes_root,
            pick_notes_folder,
            register_capture_shortcut,
            open_capture_window,
            hide_capture_window,
            open_main_window,
            notify_inbox_captured,
            confirm_quit,
            cancel_quit,
            request_quit,
            fs_list,
            fs_list_all,
            fs_exists,
            fs_read_text,
            fs_read_many_text,
            fs_write_text,
            fs_read_bytes,
            fs_write_bytes,
            fs_rename,
            fs_remove,
            open_external,
            google_oauth_loopback,
            open_attachment,
            read_clipboard_text,
            write_clipboard_text,
            write_clipboard_html,
            token_save,
            token_load,
            token_clear,
            get_device_hostname,
            reminder_permission_state,
            reminder_request_permission,
            reminder_schedule,
            reminder_cancel,
            open_notification_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn fresh_base(label: &str) -> PathBuf {
        let seq = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "notes-roots-{}-{}-{seq}",
            label,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn device_root_cannot_reach_notes_folder() {
        let base = fresh_base("isolation");
        let roots = FsRoots::new(base.clone(), Some(base.join("notes")));

        roots
            .with_root("notes", |notes| notes.write_text("x.md", "secret note"))
            .unwrap();
        roots
            .with_root("device", |device| {
                device.write_text("device-state.json", "{}")
            })
            .unwrap();

        assert!(roots
            .with_root("device", |d| d.exists("../notes/x.md"))
            .is_err());
        assert!(roots
            .with_root("device", |d| d.read_text("../notes/x.md"))
            .is_err());
        assert!(roots
            .with_root("device", |d| d.write_text("../notes/x.md", "nope"))
            .is_err());
        assert!(roots.with_root("device", |d| d.list("../notes")).is_err());
        assert!(roots
            .with_root("device", |d| d.rename("device-state.json", "../notes/x.md"))
            .is_err());
        assert!(roots
            .with_root("device", |d| d.remove("../notes/x.md"))
            .is_err());

        // Unknown root names are rejected
        assert!(roots.with_root("other", |d| d.list("")).is_err());
        assert!(roots.with_root("../notes", |d| d.list("")).is_err());

        // Original note is untouched
        let text = roots
            .with_root("notes", |notes| notes.read_text("x.md"))
            .unwrap();
        assert_eq!(text, "secret note");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn unset_notes_root_fails_with_clear_error() {
        let base = fresh_base("unset");
        let roots = FsRoots::new(base.clone(), None);
        assert_eq!(roots.notes_root(), None);
        let err = roots.with_root("notes", |n| n.list("")).unwrap_err();
        assert!(
            err.to_lowercase().contains("no notes folder"),
            "unexpected error: {err}"
        );
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn set_notes_root_accepts_valid_folder_and_persists_in_config() {
        let base = fresh_base("valid-app");
        let notes = fresh_base("valid-notes");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&notes).unwrap();

        let roots = FsRoots::from_app_data(base.clone());
        assert_eq!(roots.notes_root(), None);

        let chosen = roots.set_notes_root(notes.to_str().unwrap()).unwrap();
        assert!(!chosen.starts_with(r"\\?\"));
        assert_eq!(roots.notes_root().as_deref(), Some(chosen.as_str()));

        // Notes operations now work against the swapped folder
        roots
            .with_root("notes", |n| n.write_text("Hello.md", "# Hi"))
            .unwrap();
        assert_eq!(fs::read_to_string(notes.join("Hello.md")).unwrap(), "# Hi");

        // Restart remembers the chosen folder from config.json
        let reloaded = FsRoots::from_app_data(base.clone());
        assert_eq!(reloaded.notes_root().as_deref(), Some(chosen.as_str()));

        // If the folder is removed/renamed outside the app, next startup leaves root unset
        fs::remove_dir_all(&notes).unwrap();
        let after_missing = FsRoots::from_app_data(base.clone());
        assert_eq!(after_missing.notes_root(), None);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn set_notes_root_rejects_missing_file_drive_root_app_data_and_relative() {
        let base = fresh_base("reject-app");
        let other = fresh_base("reject-other");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&other).unwrap();

        let roots = FsRoots::new(base.clone(), None);

        // Missing folder
        let missing = other.join("does-not-exist");
        assert!(roots.set_notes_root(missing.to_str().unwrap()).is_err());

        // Existing file instead of folder
        let file_path = other.join("plain.txt");
        fs::write(&file_path, "hi").unwrap();
        assert!(roots.set_notes_root(file_path.to_str().unwrap()).is_err());

        // Drive root (C:\ on Windows, / on Unix)
        #[cfg(windows)]
        let drive_root = r"C:\";
        #[cfg(not(windows))]
        let drive_root = "/";
        assert!(roots.set_notes_root(drive_root).is_err());

        // Inside app data folder (root itself, device subfolder, and arbitrary subfolder)
        let inside = base.join("inside");
        let empty_legacy = base.join("notes");
        fs::create_dir_all(&inside).unwrap();
        fs::create_dir_all(&empty_legacy).unwrap();
        assert!(roots.set_notes_root(base.to_str().unwrap()).is_err());
        assert!(roots.set_notes_root(inside.to_str().unwrap()).is_err());
        assert!(roots.set_notes_root(empty_legacy.to_str().unwrap()).is_err());

        // Relative path
        assert!(roots.set_notes_root("relative/notes").is_err());
        assert!(roots.set_notes_root("").is_err());

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&other);
    }

    #[test]
    fn set_notes_root_handles_dot_git_file_vs_directory() {
        let base = fresh_base("git-app");
        let with_git_file = fresh_base("git-file");
        let with_git_dir = fresh_base("git-dir");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&with_git_file).unwrap();
        fs::create_dir_all(with_git_dir.join(".git")).unwrap();
        fs::write(with_git_file.join(".git"), "gitdir: ../real/.git").unwrap();

        let roots = FsRoots::new(base.clone(), None);

        // .git as a file is rejected
        assert!(roots.set_notes_root(with_git_file.to_str().unwrap()).is_err());

        // .git as a directory (normal git checkout) is allowed
        assert!(roots.set_notes_root(with_git_dir.to_str().unwrap()).is_ok());

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&with_git_file);
        let _ = fs::remove_dir_all(&with_git_dir);
    }

    #[test]
    fn legacy_notes_folder_with_pages_is_detected_and_allowed_for_migration() {
        let base = fresh_base("legacy-app");
        let legacy = base.join("notes");
        fs::create_dir_all(&legacy).unwrap();

        let roots = FsRoots::new(base.clone(), None);
        assert_eq!(roots.legacy_notes_root(), None);

        fs::write(legacy.join("Welcome.md"), "# Welcome").unwrap();
        assert!(roots.legacy_notes_root().is_some());

        let chosen = roots.set_notes_root(legacy.to_str().unwrap()).unwrap();
        assert_eq!(roots.notes_root().as_deref(), Some(chosen.as_str()));
        assert_eq!(
            fs::read_to_string(legacy.join("Welcome.md")).unwrap(),
            "# Welcome"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    #[test]
    fn global_shortcut_parser_maps_app_shortcut_strings() {
        assert_eq!(
            parse_global_shortcut("Ctrl+Alt+N").unwrap(),
            Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyN)
        );
        assert_eq!(
            parse_global_shortcut("Ctrl+Shift+.").unwrap(),
            Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Period)
        );
        assert_eq!(
            parse_global_shortcut("Alt+[").unwrap(),
            Shortcut::new(Some(Modifiers::ALT), Code::BracketLeft)
        );
        assert_eq!(
            parse_global_shortcut("F9").unwrap(),
            Shortcut::new(None, Code::F9)
        );
        assert!(parse_global_shortcut("").is_err());
        assert!(parse_global_shortcut("Ctrl+").is_err());
        assert!(parse_global_shortcut("Ctrl+NotAKey").is_err());
    }

    #[test]
    fn account_key_validation_accepts_github_and_rejects_bad_keys() {
        assert_eq!(
            validate_account_key("github:alice/my-notes"),
            Ok("github:alice/my-notes")
        );
        assert_eq!(
            validate_account_key("google:alice@example.com"),
            Ok("google:alice@example.com")
        );
        assert!(validate_account_key("").is_err());
        assert!(validate_account_key("github:").is_err());
        assert!(validate_account_key("google:").is_err());
        assert!(validate_account_key("other:alice/notes").is_err());
        assert!(validate_account_key("github:alice/my notes").is_err());
        assert!(validate_account_key("github:alice/notes\n").is_ok()); // trimmed
    }

    #[cfg(windows)]
    #[test]
    #[ignore]
    fn windows_keyring_round_trip() {
        let key = "github:notes-editor-test/keyring-round-trip";
        let entry = keyring_entry(key).unwrap();
        let _ = entry.delete_credential();

        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));

        let dummy_secret = "github_pat_dummy_keyring_check_value_only_not_a_real_token_1234567890";
        entry.set_password(dummy_secret).unwrap();
        assert_eq!(entry.get_password().unwrap(), dummy_secret);

        entry.delete_credential().unwrap();
        assert!(matches!(entry.get_password(), Err(keyring::Error::NoEntry)));
    }

    #[test]
    fn external_href_blocks_unsafe_schemes() {
        assert_eq!(
            validate_external_href("https://example.com/a"),
            Ok("https://example.com/a")
        );
        assert_eq!(
            validate_external_href("mailto:hello@example.com"),
            Ok("mailto:hello@example.com")
        );
        assert_eq!(
            validate_external_href("slack://channel?id=1"),
            Ok("slack://channel?id=1")
        );
        assert!(validate_external_href("file:///C:/secret.txt").is_err());
        assert!(validate_external_href("FILE:///etc/passwd").is_err());
        assert!(validate_external_href("javascript:alert(1)").is_err());
        assert!(validate_external_href("data:text/html,hi").is_err());
        assert!(validate_external_href(r"C:\Windows\System32\calc.exe").is_err());
        assert!(validate_external_href("c:/x").is_err());
        assert!(validate_external_href(r"\\server\share\x").is_err());
        assert!(validate_external_href("/etc/passwd").is_err());
        assert!(validate_external_href("vbscript:msgbox(1)").is_err());
        assert!(validate_external_href("ms-msdt:/id").is_err());
        assert!(validate_external_href("MS-MSDT:/id").is_err());
        assert!(validate_external_href("search-ms:query=x").is_err());
        assert!(validate_external_href("search:query=x").is_err());
        assert!(validate_external_href("ms-officecmd:x").is_err());
        assert!(validate_external_href("ms-cxh:x").is_err());
        assert!(validate_external_href("ms-appinstaller:x").is_err());
        assert!(validate_external_href("shell:desktop").is_err());
        assert!(validate_external_href("not a url").is_err());
    }

    #[test]
    fn base64_decoder_handles_valid_and_invalid_inputs() {
        assert_eq!(decode_base64("").unwrap(), Vec::<u8>::new());
        assert_eq!(decode_base64("Zg==").unwrap(), b"f");
        assert_eq!(decode_base64("Zm8=").unwrap(), b"fo");
        assert_eq!(decode_base64("Zm9v").unwrap(), b"foo");
        assert_eq!(
            decode_base64("iVBORw0K\nGgAA//4B").unwrap(),
            vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x00, 0x00, 0xFF, 0xFE, 0x01]
        );
        assert!(decode_base64("abc").is_err());
        assert!(decode_base64("ab=c").is_err());
        assert!(decode_base64("Zg==Zm9v").is_err());
        assert!(decode_base64("!!!!").is_err());
    }

    #[test]
    fn google_oauth_url_template_validates_origin_and_encodes_redirect() {
        let built = build_google_oauth_url(
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&redirect_uri=__REDIRECT_URI__&state=xyz",
            "http://127.0.0.1:54321/callback",
        )
        .unwrap();
        assert_eq!(
            built,
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&redirect_uri=http%3A%2F%2F127.0.0.1%3A54321%2Fcallback&state=xyz"
        );

        // Non-Google origins and missing placeholders are rejected
        assert!(build_google_oauth_url(
            "https://evil.example.com/auth?redirect_uri=__REDIRECT_URI__",
            "http://127.0.0.1:54321/callback",
        )
        .is_err());
        assert!(build_google_oauth_url(
            "http://accounts.google.com/o/oauth2/v2/auth?redirect_uri=__REDIRECT_URI__",
            "http://127.0.0.1:54321/callback",
        )
        .is_err());
        assert!(build_google_oauth_url(
            "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc",
            "http://127.0.0.1:54321/callback",
        )
        .is_err());
    }
}

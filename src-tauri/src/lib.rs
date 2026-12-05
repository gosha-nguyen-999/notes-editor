pub mod notes_fs;

use notes_fs::{DirEntry, EntryKind, NotesFs};
use std::path::PathBuf;
use tauri::{Manager, State};

pub struct FsRoots {
    notes: NotesFs,
    device: NotesFs,
}

impl FsRoots {
    pub fn new(notes_root: PathBuf, device_root: PathBuf) -> Self {
        Self {
            notes: NotesFs::new(notes_root),
            device: NotesFs::new(device_root),
        }
    }

    pub fn select(&self, root: &str) -> Result<&NotesFs, String> {
        match root {
            "notes" => Ok(&self.notes),
            "device" => Ok(&self.device),
            other => Err(format!("Unknown file system root \"{other}\"")),
        }
    }
}

#[tauri::command]
async fn fs_list(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Vec<DirEntry>, String> {
    roots.select(&root)?.list(&path)
}

#[tauri::command]
async fn fs_exists(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<Option<EntryKind>, String> {
    roots.select(&root)?.exists(&path)
}

#[tauri::command]
async fn fs_read_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<String, String> {
    roots.select(&root)?.read_text(&path)
}

#[tauri::command]
async fn fs_write_text(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
    text: String,
) -> Result<(), String> {
    roots.select(&root)?.write_text(&path, &text)
}

#[tauri::command]
async fn fs_rename(
    roots: State<'_, FsRoots>,
    root: String,
    from: String,
    to: String,
) -> Result<(), String> {
    roots.select(&root)?.rename(&from, &to)
}

#[tauri::command]
async fn fs_remove(
    roots: State<'_, FsRoots>,
    root: String,
    path: String,
) -> Result<(), String> {
    roots.select(&root)?.remove(&path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let base = app.path().app_data_dir()?;
            app.manage(FsRoots::new(base.join("notes"), base.join("device")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_list,
            fs_exists,
            fs_read_text,
            fs_write_text,
            fs_rename,
            fs_remove,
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
        let roots = FsRoots::new(base.join("notes"), base.join("device"));

        let notes = roots.select("notes").unwrap();
        let device = roots.select("device").unwrap();

        notes.write_text("x.md", "secret note").unwrap();
        device.write_text("device-state.json", "{}").unwrap();

        assert!(device.exists("../notes/x.md").is_err());
        assert!(device.read_text("../notes/x.md").is_err());
        assert!(device.write_text("../notes/x.md", "nope").is_err());
        assert!(device.list("../notes").is_err());
        assert!(device.rename("device-state.json", "../notes/x.md").is_err());
        assert!(device.remove("../notes/x.md").is_err());

        // Unknown root names are rejected
        assert!(roots.select("other").is_err());
        assert!(roots.select("../notes").is_err());

        // Original note is untouched
        assert_eq!(notes.read_text("x.md").unwrap(), "secret note");

        let _ = fs::remove_dir_all(&base);
    }
}

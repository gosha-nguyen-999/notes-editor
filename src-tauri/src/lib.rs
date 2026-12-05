pub mod notes_fs;

use notes_fs::{DirEntry, EntryKind, NotesFs};
use tauri::{Manager, State};

#[tauri::command]
async fn fs_list(fs: State<'_, NotesFs>, path: String) -> Result<Vec<DirEntry>, String> {
    fs.list(&path)
}

#[tauri::command]
async fn fs_exists(fs: State<'_, NotesFs>, path: String) -> Result<Option<EntryKind>, String> {
    fs.exists(&path)
}

#[tauri::command]
async fn fs_read_text(fs: State<'_, NotesFs>, path: String) -> Result<String, String> {
    fs.read_text(&path)
}

#[tauri::command]
async fn fs_write_text(
    fs: State<'_, NotesFs>,
    path: String,
    text: String,
) -> Result<(), String> {
    fs.write_text(&path, &text)
}

#[tauri::command]
async fn fs_rename(fs: State<'_, NotesFs>, from: String, to: String) -> Result<(), String> {
    fs.rename(&from, &to)
}

#[tauri::command]
async fn fs_remove(fs: State<'_, NotesFs>, path: String) -> Result<(), String> {
    fs.remove(&path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let root = app.path().app_data_dir()?.join("notes");
            app.manage(NotesFs::new(root));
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

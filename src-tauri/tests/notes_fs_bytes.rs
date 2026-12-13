use notes_editor_lib::notes_fs::{EntryKind, NotesFs};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static COUNTER: AtomicUsize = AtomicUsize::new(0);

struct TempRoot(PathBuf);

impl Drop for TempRoot {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn setup() -> (TempRoot, NotesFs) {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let p = std::env::temp_dir().join(format!(
        "notes-fs-bytes-test-{}-{}",
        std::process::id(),
        n
    ));
    let _ = std::fs::remove_dir_all(&p);
    let fs = NotesFs::new(p.clone());
    (TempRoot(p), fs)
}

#[test]
fn write_and_read_bytes_round_trip_arbitrary_binary() {
    let (_root, fs) = setup();
    let png: Vec<u8> = vec![
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0xFF, 0xFE, 0x80, 0x01,
    ];

    fs.write_bytes("Work/Week 2/.assets/ảnh.png", &png).unwrap();
    assert_eq!(
        fs.exists("Work/Week 2/.assets/ảnh.png").unwrap(),
        Some(EntryKind::File)
    );
    assert_eq!(fs.read_bytes("Work/Week 2/.assets/ảnh.png").unwrap(), png);
}

#[test]
fn write_bytes_overwrites_atomically_with_no_temp_file() {
    let (_root, fs) = setup();
    fs.write_bytes("Home/.assets/pic.png", &[1, 2, 3]).unwrap();
    fs.write_bytes("Home/.assets/pic.png", &[4, 5, 6, 7])
        .unwrap();
    assert_eq!(
        fs.read_bytes("Home/.assets/pic.png").unwrap(),
        vec![4, 5, 6, 7]
    );
    let entries = fs.list("Home/.assets").unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].name, "pic.png");
}

#[test]
fn read_and_write_bytes_reject_escaping_and_directory_paths() {
    let (_root, fs) = setup();
    fs.write_text("Dir/a.md", "hi").unwrap();

    assert!(fs.read_bytes("missing.bin").is_err());
    assert!(fs.read_bytes("../escape.bin").is_err());
    assert!(fs.write_bytes("../escape.bin", &[1]).is_err());
    assert!(fs.write_bytes("", &[1]).is_err());
    assert!(fs.write_bytes("Dir", &[1]).is_err());
}

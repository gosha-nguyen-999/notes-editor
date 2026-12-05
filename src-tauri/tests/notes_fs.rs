use notes_editor_lib::notes_fs::{DirEntry, EntryKind, NotesFs};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static COUNTER: AtomicUsize = AtomicUsize::new(0);

/// A fresh folder under the system temp folder, removed when dropped.
struct TempRoot(PathBuf);

impl Drop for TempRoot {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn temp_root() -> TempRoot {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let p = std::env::temp_dir().join(format!("notes-fs-test-{}-{}", std::process::id(), n));
    let _ = std::fs::remove_dir_all(&p);
    TempRoot(p)
}

fn setup() -> (TempRoot, NotesFs) {
    let root = temp_root();
    let fs = NotesFs::new(root.0.clone());
    (root, fs)
}

fn names(entries: Vec<DirEntry>) -> Vec<String> {
    let mut v: Vec<String> = entries
        .into_iter()
        .map(|e| {
            let kind = match e.kind {
                EntryKind::File => "file",
                EntryKind::Dir => "dir",
            };
            format!("{}:{}", e.name, kind)
        })
        .collect();
    v.sort();
    v
}

#[test]
fn write_and_read_create_parent_folders() {
    let (_root, fs) = setup();
    fs.write_text("x/y/z.md", "Phở 🍜").unwrap();
    assert_eq!(fs.read_text("x/y/z.md").unwrap(), "Phở 🍜");
    assert_eq!(fs.exists("x/y").unwrap(), Some(EntryKind::Dir));
    assert_eq!(fs.exists("x/y/z.md").unwrap(), Some(EntryKind::File));
    assert_eq!(fs.exists("nope").unwrap(), None);
    assert_eq!(fs.exists("").unwrap(), Some(EntryKind::Dir));
}

#[test]
fn a_missing_root_lists_empty() {
    let (_root, fs) = setup();
    assert_eq!(fs.list("").unwrap(), vec![]);
}

#[test]
fn overwrite_leaves_no_temporary_file() {
    let (_root, fs) = setup();
    fs.write_text("a.md", "one").unwrap();
    fs.write_text("a.md", "two").unwrap();
    assert_eq!(fs.read_text("a.md").unwrap(), "two");
    assert_eq!(names(fs.list("").unwrap()), vec!["a.md:file"]);
}

#[test]
fn lists_direct_children_only() {
    let (_root, fs) = setup();
    fs.write_text("a.md", "").unwrap();
    fs.write_text("d/b.md", "").unwrap();
    fs.write_text("d/s/c.md", "").unwrap();
    assert_eq!(names(fs.list("").unwrap()), vec!["a.md:file", "d:dir"]);
    assert_eq!(names(fs.list("d").unwrap()), vec!["b.md:file", "s:dir"]);
    assert_eq!(fs.list("missing").unwrap(), vec![]);
}

#[test]
fn keeps_vietnamese_and_emoji_names() {
    let (_root, fs) = setup();
    fs.write_text("🍜 Phở bò.md", "x").unwrap();
    assert_eq!(names(fs.list("").unwrap()), vec!["🍜 Phở bò.md:file"]);
    assert_eq!(fs.read_text("🍜 Phở bò.md").unwrap(), "x");
}

#[test]
fn reading_a_missing_file_fails() {
    let (_root, fs) = setup();
    assert!(fs.read_text("nope.md").is_err());
}

#[test]
fn renames_a_file_creating_parent_folders() {
    let (_root, fs) = setup();
    fs.write_text("a.md", "A").unwrap();
    fs.rename("a.md", "new/dir/b.md").unwrap();
    assert_eq!(fs.read_text("new/dir/b.md").unwrap(), "A");
    assert_eq!(fs.exists("a.md").unwrap(), None);
}

#[test]
fn renames_a_folder_with_its_contents() {
    let (_root, fs) = setup();
    fs.write_text("dir/b.md", "B").unwrap();
    fs.write_text("dir/sub/c.md", "C").unwrap();
    fs.rename("dir", "moved/dir2").unwrap();
    assert_eq!(fs.read_text("moved/dir2/b.md").unwrap(), "B");
    assert_eq!(fs.read_text("moved/dir2/sub/c.md").unwrap(), "C");
    assert_eq!(fs.exists("dir").unwrap(), None);
}

#[test]
fn allows_a_rename_that_only_changes_capitals() {
    let (_root, fs) = setup();
    fs.write_text("work.md", "w").unwrap();
    fs.write_text("work/a.md", "a").unwrap();
    fs.rename("work.md", "Work.md").unwrap();
    fs.rename("work", "Work").unwrap();
    assert_eq!(names(fs.list("").unwrap()), vec!["Work.md:file", "Work:dir"]);
    assert_eq!(fs.read_text("Work.md").unwrap(), "w");
    assert_eq!(fs.read_text("Work/a.md").unwrap(), "a");
}

#[test]
fn refuses_to_rename_onto_something_that_exists() {
    let (_root, fs) = setup();
    fs.write_text("a.md", "A").unwrap();
    fs.write_text("b.md", "B").unwrap();
    fs.write_text("d/x.md", "X").unwrap();
    assert!(fs.rename("a.md", "b.md").is_err());
    assert!(fs.rename("a.md", "d").is_err());
    assert!(fs.rename("d", "b.md").is_err());
    assert_eq!(fs.read_text("a.md").unwrap(), "A");
    assert_eq!(fs.read_text("b.md").unwrap(), "B");
    assert_eq!(fs.read_text("d/x.md").unwrap(), "X");
}

#[test]
fn refuses_to_rename_something_missing() {
    let (_root, fs) = setup();
    assert!(fs.rename("a.md", "b.md").is_err());
}

#[test]
fn removes_a_file_and_leaves_its_folder() {
    let (_root, fs) = setup();
    fs.write_text("d/a.md", "").unwrap();
    fs.remove("d/a.md").unwrap();
    assert_eq!(fs.exists("d/a.md").unwrap(), None);
    assert_eq!(fs.exists("d").unwrap(), Some(EntryKind::Dir));
}

#[test]
fn removes_an_empty_folder() {
    let (_root, fs) = setup();
    fs.write_text("d/a.md", "").unwrap();
    fs.remove("d/a.md").unwrap();
    fs.remove("d").unwrap();
    assert_eq!(fs.exists("d").unwrap(), None);
}

#[test]
fn refuses_to_remove_a_full_folder_or_something_missing() {
    let (_root, fs) = setup();
    fs.write_text("d/a.md", "A").unwrap();
    assert!(fs.remove("d").is_err());
    assert!(fs.remove("nope").is_err());
    assert_eq!(fs.read_text("d/a.md").unwrap(), "A");
}

#[test]
fn rejects_paths_that_leave_the_root() {
    let (root, fs) = setup();
    fs.write_text("a/b.md", "").unwrap();
    let bad = [
        "../x.md", "a/../../x.md", "a/..", "..", "/x.md", "a/", "a//b.md", "a/./b.md", ".", "C:/x.md",
        "a\\b.md", "\\\\server\\x.md",
    ];
    for p in bad {
        assert!(fs.write_text(p, "x").is_err(), "write should fail for {p:?}");
        assert!(fs.read_text(p).is_err(), "read should fail for {p:?}");
        assert!(fs.list(p).is_err(), "list should fail for {p:?}");
        assert!(fs.exists(p).is_err(), "exists should fail for {p:?}");
        assert!(fs.remove(p).is_err(), "remove should fail for {p:?}");
        assert!(fs.rename("a/b.md", p).is_err(), "rename to should fail for {p:?}");
        assert!(fs.rename(p, "a/c.md").is_err(), "rename from should fail for {p:?}");
    }
    assert!(!root.0.parent().unwrap().join("x.md").exists());
    assert_eq!(fs.exists("a/b.md").unwrap(), Some(EntryKind::File));
}

#[test]
fn the_root_itself_is_only_for_list_and_exists() {
    let (_root, fs) = setup();
    fs.write_text("a.md", "").unwrap();
    assert!(fs.write_text("", "x").is_err());
    assert!(fs.read_text("").is_err());
    assert!(fs.remove("").is_err());
    assert!(fs.rename("", "b").is_err());
    assert!(fs.rename("a.md", "").is_err());
}

#[test]
fn works_with_paths_longer_than_260_characters() {
    let (root, fs) = setup();
    let segment = "một thư mục có tên rất dài để thử đường dẫn";
    let mut dir = String::new();
    while root.0.join(&dir).to_string_lossy().chars().count() < 320 {
        if !dir.is_empty() {
            dir.push('/');
        }
        dir.push_str(segment);
    }
    let file = format!("{dir}/Ghi chú.md");
    assert!(root.0.join(&file).to_string_lossy().chars().count() > 300);

    fs.write_text(&file, "long").unwrap();
    assert_eq!(fs.read_text(&file).unwrap(), "long");
    assert_eq!(fs.exists(&file).unwrap(), Some(EntryKind::File));
    assert_eq!(names(fs.list(&dir).unwrap()), vec!["Ghi chú.md:file"]);

    let renamed = format!("{dir}/Ghi chú mới.md");
    fs.rename(&file, &renamed).unwrap();
    assert_eq!(fs.read_text(&renamed).unwrap(), "long");

    fs.write_text(&renamed, "overwritten").unwrap();
    assert_eq!(names(fs.list(&dir).unwrap()), vec!["Ghi chú mới.md:file"]);

    fs.remove(&renamed).unwrap();
    assert_eq!(fs.list(&dir).unwrap(), vec![]);
    fs.remove(&dir).unwrap();
    assert_eq!(fs.exists(&dir).unwrap(), None);
}

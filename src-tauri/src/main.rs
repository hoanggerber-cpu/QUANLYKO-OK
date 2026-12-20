#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::{fs, io::Write, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State};

struct ArchiveLock(Mutex<()>);
fn err(e: impl std::fmt::Display) -> String { e.to_string() }
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(err)?;
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}
fn db(app: &AppHandle) -> Result<Connection, String> {
    let conn = Connection::open(data_dir(app)?.join("quanlykho.sqlite3")).map_err(err)?;
    conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS originals (hash TEXT PRIMARY KEY, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS recovery_snapshots (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, snapshot TEXT NOT NULL);").map_err(err)?;
    Ok(conn)
}
#[tauri::command]
async fn archive_original(app: AppHandle, state: State<'_, ArchiveLock>, hash: String, mime: String, encoded: String) -> Result<(), String> {
    let _guard = state.0.lock().map_err(err)?;
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()) || !mime.starts_with("image/") {
        return Err("Invalid original image identifier".into());
    }
    let bytes = STANDARD.decode(encoded).map_err(err)?;
    if bytes.is_empty() || format!("{:x}", Sha256::digest(&bytes)) != hash {
        return Err("Original image checksum mismatch".into());
    }
    let ext = match mime.as_str() {
        "image/jpeg" => "jpg", "image/png" => "png", "image/webp" => "webp",
        "image/gif" => "gif", "image/tiff" => "tiff", "image/svg+xml" => "svg",
        "image/bmp" => "bmp", "image/heic" => "heic", "image/avif" => "avif", _ => "img",
    };
    let dir = data_dir(&app)?.join("Originals");
    fs::create_dir_all(&dir).map_err(err)?;
    let conn = db(&app)?;
    let previous: Option<String> = conn.query_row("SELECT filename FROM originals WHERE hash=?1", [&hash], |r| r.get(0)).optional().map_err(err)?;
    let filename = previous.unwrap_or_else(|| format!("{hash}.{ext}"));
    let target = dir.join(&filename);
    if target.exists() {
        let saved = fs::read(&target).map_err(err)?;
        if format!("{:x}", Sha256::digest(&saved)) != hash {
            return Err("Existing original is damaged; please preserve and inspect it.".into());
        }
    } else {
        let temp = dir.join(format!("{hash}.part"));
        let mut file = fs::File::create(&temp).map_err(err)?;
        file.write_all(&bytes).map_err(err)?;
        file.sync_all().map_err(err)?;
        fs::rename(&temp, &target).map_err(err)?;
        fs::File::open(&dir).and_then(|d| d.sync_all()).map_err(err)?;
    }
    conn.execute("INSERT OR IGNORE INTO originals(hash,filename,mime,size) VALUES(?1,?2,?3,?4)", params![hash, filename, mime, bytes.len() as i64]).map_err(err)?;
    Ok(())
}
#[tauri::command]
async fn mirror_ledger(app: AppHandle, state: State<'_, ArchiveLock>, snapshot: String) -> Result<(), String> {
    let _guard = state.0.lock().map_err(err)?;
    let mut conn = db(&app)?;
    let tx = conn.transaction().map_err(err)?;
    let last: Option<String> = tx.query_row("SELECT snapshot FROM recovery_snapshots ORDER BY id DESC LIMIT 1", [], |r| r.get(0)).optional().map_err(err)?;
    if last.as_ref() != Some(&snapshot) {
        tx.execute("INSERT INTO recovery_snapshots(snapshot) VALUES(?1)", [&snapshot]).map_err(err)?;
        // Keep 20 recovery snapshots; never delete originals or the active ledger.
        tx.execute("DELETE FROM recovery_snapshots WHERE id NOT IN (SELECT id FROM recovery_snapshots ORDER BY id DESC LIMIT 20)", []).map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(())
}
fn main() {
    tauri::Builder::default()
        .manage(ArchiveLock(Mutex::new(())))
        .invoke_handler(tauri::generate_handler![archive_original, mirror_ledger])
        .run(tauri::generate_context!())
        .expect("error running QUANLYKHO");
}

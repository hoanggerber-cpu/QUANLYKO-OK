# QUANLYKHO macOS — local archive preview

This is the first step toward local-first; the web tracking service and existing Supabase schema remain unchanged. The SQLite database currently stores a recovery snapshot of business localStorage (last 20 distinct versions), not the authoritative transaction engine. Pending IndexedDB journals, finance outboxes and browser sessions still require separate migration. Do not remove the browser app until the migration and recovery tests pass.

## Try safely
- In the existing web app, finish pending sync, export the existing full backup, and keep a separate copy. Never clear website data. Existing cloud images are NOT deleted.
- Build desktop via the macOS Desktop Preview workflow, or on a Mac with Node 22, Xcode command-line tools and Rust installed: npm ci; cargo install tauri-cli --version '^2' --locked; cargo tauri icon src-tauri/app-icon.svg; cargo tauri build --bundles dmg.
- The unsigned preview installer may require an approved local installation; notarization is not configured.
- First login requires Supabase. The desktop has a separate WebKit profile; do not expect unsynced browser-only data to be present automatically.
- Verify desktop against customer tracking links and data counts before using it as the primary app. Existing backup import replaces data: only use on a test copy, never mix files from different owners.

## Data locations
Tauri app data directory on macOS is normally ~/Library/Application Support/vn.quanlykho.desktop/.
Originals/ holds content-addressed original bytes. quanlykho.sqlite3 holds the archive index and recovery snapshots; back up the entire directory with the app closed. The desktop archive is not a substitute for independent backups.
New customer previews are written to order-images/previews/v1/ without overwriting original storage paths. Exact preview retries verify the existing file checksum. Original hash in the preview path identifies the corresponding local original. The browser fallback stores originals in IndexedDB; it is vulnerable to browser data eviction/deletion. Existing remote images are unchanged.
The preview targets ~160 KiB, up to 1600 pixels, with fallback encoding for WebKit. Original file content is never changed.

## Remaining work
- Implement an authoritative SQLite ledger and durable outboxes for payments, edits and inventory; deliberate migration/restore validation.
- Verify old image downloads and links, then archive and optionally compress old storage objects with rollback. Do not delete images solely because they are not referenced by currently loaded orders.
- Verify macOS builds, authentication, offline mode, restart recovery, public image visibility, disk-full handling, and all financial invariants.

mod conversations;
mod meetings;
mod messages;
mod migrations;
mod profile;
mod projects;
mod providers;
mod settings;

use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::error::AppError;

pub(crate) use conversations::DEFAULT_TITLE;
pub use conversations::{Conversation, ModelChange};
pub use meetings::Meeting;
pub use messages::Message;
pub use profile::{Profile, ProfileNote};
pub use projects::{Project, ProjectPreview};
pub use settings::{Settings, SettingsPatch};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page<T> {
    pub items: Vec<T>,
    pub next_cursor: Option<String>,
}

enum DbSlot {
    Pending,
    Ready(Arc<Database>),
    Failed,
}

/// Opened after the bubble is shown. Commands wait until the slot is ready.
pub struct DbGate {
    inner: Mutex<DbSlot>,
    cv: Condvar,
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl DbGate {
    pub fn pending() -> Self {
        Self {
            inner: Mutex::new(DbSlot::Pending),
            cv: Condvar::new(),
        }
    }

    pub fn try_get(&self) -> Option<Arc<Database>> {
        let slot = self.inner.lock().ok()?;
        match &*slot {
            DbSlot::Ready(db) => Some(Arc::clone(db)),
            _ => None,
        }
    }

    pub fn wait(&self) -> Result<Arc<Database>, AppError> {
        let mut slot = self.inner.lock().map_err(|_| AppError::Database)?;
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            match &*slot {
                DbSlot::Ready(db) => return Ok(Arc::clone(db)),
                DbSlot::Failed => return Err(AppError::Database),
                DbSlot::Pending => {
                    let now = Instant::now();
                    if now >= deadline {
                        return Err(AppError::Database);
                    }
                    let (guard, result) = self
                        .cv
                        .wait_timeout(slot, deadline - now)
                        .map_err(|_| AppError::Database)?;
                    slot = guard;
                    if result.timed_out() && matches!(*slot, DbSlot::Pending) {
                        return Err(AppError::Database);
                    }
                }
            }
        }
    }

    fn set_ready(&self, db: Database) {
        if let Ok(mut slot) = self.inner.lock() {
            *slot = DbSlot::Ready(Arc::new(db));
            self.cv.notify_all();
        }
    }

    fn set_failed(&self) {
        if let Ok(mut slot) = self.inner.lock() {
            *slot = DbSlot::Failed;
            self.cv.notify_all();
        }
    }
}

impl Database {
    pub fn open(path: &std::path::Path) -> Result<Self, AppError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| {
                eprintln!("database directory: {error}");
                AppError::Database
            })?;
        }
        let conn = Connection::open(path).map_err(db_err)?;
        conn.busy_timeout(Duration::from_secs(2)).map_err(db_err)?;
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(db_err)?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(db_err)?;
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(db_err)?;
        migrations::migrate(&conn)?;
        messages::recover_interrupted(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub(crate) fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, AppError> {
        self.conn.lock().map_err(|_| AppError::Database)
    }

    pub fn conversation_count(&self) -> Result<u64, AppError> {
        let conn = self.lock()?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM conversations", [], |row| row.get(0))
            .map_err(db_err)?;
        Ok(u64::try_from(count.max(0)).unwrap_or(0))
    }

    pub fn migration_version(&self) -> Result<i64, AppError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |row| row.get(0),
        )
        .map_err(db_err)
    }

    pub fn storage_info(&self, path: &std::path::Path) -> Result<StorageInfo, AppError> {
        Ok(StorageInfo {
            path: path.display().to_string(),
            bytes: database_bytes(path),
            conversation_count: self.conversation_count()?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    pub path: String,
    pub bytes: u64,
    pub conversation_count: u64,
}

fn database_bytes(path: &std::path::Path) -> u64 {
    let mut total = file_len(path);
    if let Some(name) = path.file_name().and_then(|name| name.to_str()) {
        total += file_len(&path.with_file_name(format!("{name}-wal")));
        total += file_len(&path.with_file_name(format!("{name}-shm")));
    }
    total
}

fn file_len(path: &std::path::Path) -> u64 {
    std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0)
}

/// Opens the database on a background thread so the first bubble paint is not waiting on it.
pub fn start(app: AppHandle) {
    std::thread::Builder::new()
        .name("paa-db".to_string())
        .spawn(move || open_and_publish(app))
        .expect("database thread");
}

fn open_and_publish(app: AppHandle) {
    if let Ok(path) = sqlite_path(&app)
        && let Some(root) = path.parent().and_then(|dir| dir.parent())
    {
        crate::security::set_log_file(root.join("logs").join("paa.log"));
    }
    let opened: Result<(Database, Settings), AppError> = (|| {
        let path = sqlite_path(&app)?;
        let db = Database::open(&path)?;
        let settings = db.settings()?;
        Ok((db, settings))
    })();
    match opened {
        Ok((db, settings)) => {
            app.state::<DbGate>().set_ready(db);
            let wake_enabled = settings.wake_enabled;
            let app_for_ui = app.clone();
            let _ = app.run_on_main_thread(move || {
                crate::windows::restore_settings(&app_for_ui, &settings);
            });
            if wake_enabled {
                let wake_app = app.clone();
                let _ = std::thread::Builder::new()
                    .name("paa-wake-boot".to_string())
                    .spawn(move || {
                        if wake_app
                            .state::<crate::wake::WakeHub>()
                            .set_enabled(&wake_app, true)
                            .is_err()
                            && let Ok(db) = wake_app.state::<DbGate>().wait()
                        {
                            let _ = db.update_settings(&SettingsPatch {
                                wake_enabled: Some(false),
                                ..SettingsPatch::default()
                            });
                        }
                    });
            }
        }
        Err(error) => {
            eprintln!("database failed to open: {error}");
            app.state::<DbGate>().set_failed();
        }
    }
}

pub(crate) fn sqlite_path(app: &AppHandle) -> Result<PathBuf, AppError> {
    let root = app.path().data_dir().map_err(|error| {
        crate::security::record(&format!("app data directory: {error}"));
        AppError::Database
    })?;
    Ok(root.join("PAA").join("data").join("paa.sqlite"))
}

pub(crate) fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

/// A timestamp strictly after `stamp`. Used so a reply cannot share the user's clock value.
pub(crate) fn after(stamp: &str) -> String {
    let fresh = now();
    let Ok(parsed) = chrono::DateTime::parse_from_rfc3339(stamp) else {
        return fresh;
    };
    let bumped = (parsed + chrono::Duration::milliseconds(1))
        .to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    if fresh.as_str() > bumped.as_str() {
        fresh
    } else {
        bumped
    }
}

pub(crate) fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub(crate) fn db_err(error: rusqlite::Error) -> AppError {
    crate::security::record(&format!("sqlite: {error}"));
    AppError::Database
}

#[cfg(test)]
pub(crate) struct TempDb {
    database: Option<Arc<Database>>,
    dir: PathBuf,
}

#[cfg(test)]
impl TempDb {
    pub(crate) fn open() -> Self {
        let dir = std::env::temp_dir().join(format!("paa-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let database = Database::open(&dir.join("paa.sqlite")).unwrap();
        Self {
            database: Some(Arc::new(database)),
            dir,
        }
    }

    pub(crate) fn db(&self) -> &Database {
        self.database.as_ref().expect("database")
    }

    pub(crate) fn shared(&self) -> Arc<Database> {
        Arc::clone(self.database.as_ref().expect("database"))
    }

    pub(crate) fn path(&self) -> PathBuf {
        self.dir.join("paa.sqlite")
    }

    pub(crate) fn reopen(&mut self) {
        let path = self.dir.join("paa.sqlite");
        self.database.take();
        self.database = Some(Arc::new(Database::open(&path).unwrap()));
    }
}

#[cfg(test)]
impl Drop for TempDb {
    fn drop(&mut self) {
        self.database.take();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[cfg(test)]
mod tests {
    use super::TempDb;

    #[test]
    fn open_enables_wal_and_foreign_keys() {
        let temp = TempDb::open();
        let conn = temp.db().lock().unwrap();
        let journal: String = conn
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        let foreign_keys: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .unwrap();
        assert_eq!(journal.to_lowercase(), "wal");
        assert_eq!(foreign_keys, 1);
    }

    #[test]
    fn storage_info_counts_conversations_and_hides_message_text() {
        let temp = TempDb::open();
        let conversation = temp
            .db()
            .insert_conversation(
                "openai",
                Some("Chat"),
                "gpt-4o-mini",
                "2026-01-01T00:00:00.000Z",
                "2026-01-01T00:00:00.000Z",
            )
            .unwrap();
        temp.db()
            .insert_message(
                &conversation.id,
                "user",
                "secret-body-not-in-storage",
                "complete",
            )
            .unwrap();
        let info = temp.db().storage_info(&temp.path()).unwrap();
        assert_eq!(info.conversation_count, 1);
        assert!(info.bytes > 0);
        assert_eq!(temp.db().migration_version().unwrap(), 3);
        let json = serde_json::to_string(&info).unwrap();
        assert!(!json.contains("secret-body-not-in-storage"));
        assert!(json.contains("paa.sqlite"));
    }
}

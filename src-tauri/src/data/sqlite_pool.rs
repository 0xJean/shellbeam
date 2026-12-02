use rusqlite::Connection;
use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::ops::{Deref, DerefMut};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const MAX_IDLE_PER_PATH: usize = 4;
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct FileIdentity {
    #[cfg(unix)]
    dev: u64,
    #[cfg(unix)]
    ino: u64,
    #[cfg(not(unix))]
    exists: bool,
}

impl FileIdentity {
    fn from_path(path: &Path) -> Option<Self> {
        let meta = std::fs::metadata(path).ok()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            Some(Self {
                dev: meta.dev(),
                ino: meta.ino(),
            })
        }
        #[cfg(not(unix))]
        {
            let _ = meta;
            Some(Self { exists: true })
        }
    }
}

#[derive(Default)]
struct PathPool {
    identity: Option<FileIdentity>,
    idle: VecDeque<Connection>,
    initialized_schemas: HashSet<&'static str>,
}

#[derive(Default)]
struct PoolState {
    generation: u64,
    entries: HashMap<PathBuf, PathPool>,
}

static SQLITE_POOL: OnceLock<Mutex<PoolState>> = OnceLock::new();

fn pool() -> &'static Mutex<PoolState> {
    SQLITE_POOL.get_or_init(|| Mutex::new(PoolState::default()))
}

fn is_ephemeral_path(path: &Path) -> bool {
    match path.to_str() {
        Some("") | Some(":memory:") => true,
        Some(raw) => raw.starts_with("file::memory:"),
        None => false,
    }
}

fn apply_base_pragmas(conn: &Connection) -> Result<(), String> {
    conn.busy_timeout(BUSY_TIMEOUT)
        .map_err(|err| format!("Configure sqlite busy_timeout failed: {err}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -4000;",
    )
    .map_err(|err| format!("Configure sqlite pragmas failed: {err}"))
}

/// RAII handle to a pooled `rusqlite::Connection`. Returns the connection to the
/// idle pool on drop (rolling back any uncommitted transaction first).
pub(crate) struct PooledConnection {
    path: Option<PathBuf>,
    generation: u64,
    identity: Option<FileIdentity>,
    conn: Option<Connection>,
}

impl Deref for PooledConnection {
    type Target = Connection;

    fn deref(&self) -> &Self::Target {
        self.conn.as_ref().expect("pooled sqlite connection active")
    }
}

impl DerefMut for PooledConnection {
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.conn.as_mut().expect("pooled sqlite connection active")
    }
}

impl Drop for PooledConnection {
    fn drop(&mut self) {
        let Some(conn) = self.conn.take() else {
            return;
        };
        let Some(path) = self.path.take() else {
            return;
        };
        if !conn.is_autocommit() {
            let _ = conn.execute_batch("ROLLBACK");
            if !conn.is_autocommit() {
                return;
            }
        }
        let Ok(mut state) = pool().lock() else {
            return;
        };
        if state.generation != self.generation {
            return;
        }
        let Some(entry) = state.entries.get_mut(&path) else {
            return;
        };
        if entry.identity != self.identity {
            return;
        }
        if entry.idle.len() < MAX_IDLE_PER_PATH {
            entry.idle.push_back(conn);
        }
    }
}

/// Check out a pooled SQLite connection for `path`, applying WAL + performance
/// pragmas once per connection and running `init` once per `(path, schema_tag)`
/// per file generation.
pub(crate) fn open_pooled<F>(
    path: &Path,
    schema_tag: &'static str,
    init: F,
) -> Result<PooledConnection, String>
where
    F: FnOnce(&Connection) -> Result<(), String>,
{
    if is_ephemeral_path(path) {
        let conn = Connection::open(path).map_err(|err| format!("Open sqlite db failed: {err}"))?;
        apply_base_pragmas(&conn)?;
        init(&conn)?;
        return Ok(PooledConnection {
            path: None,
            generation: 0,
            identity: None,
            conn: Some(conn),
        });
    }

    let key = path.to_path_buf();
    let disk_identity = FileIdentity::from_path(path);

    let (generation, mut maybe_conn, already_initialized) = {
        let mut state = pool()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let generation = state.generation;
        let entry = state.entries.entry(key.clone()).or_default();
        if entry.identity != disk_identity {
            entry.idle.clear();
            entry.initialized_schemas.clear();
            entry.identity = disk_identity;
        }
        let conn = entry.idle.pop_front();
        let initialized = disk_identity.is_some() && entry.initialized_schemas.contains(schema_tag);
        (generation, conn, initialized)
    };

    if let Some(ref conn) = maybe_conn {
        if !conn.is_autocommit() {
            maybe_conn = None;
        }
    }

    let conn = match maybe_conn {
        Some(conn) => conn,
        None => {
            let conn =
                Connection::open(path).map_err(|err| format!("Open sqlite db failed: {err}"))?;
            apply_base_pragmas(&conn)?;
            conn
        }
    };

    let post_open_identity = FileIdentity::from_path(path);

    if !already_initialized {
        init(&conn)?;
        let mut state = pool()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if state.generation == generation {
            let entry = state.entries.entry(key.clone()).or_default();
            if entry.identity.is_none() || entry.identity == post_open_identity {
                entry.identity = post_open_identity;
                entry.initialized_schemas.insert(schema_tag);
            }
        }
    }

    Ok(PooledConnection {
        path: Some(key),
        generation,
        identity: post_open_identity,
        conn: Some(conn),
    })
}

/// Quote a SQLite identifier safely for PRAGMA or DDL interpolation.
pub(crate) fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Return all column names declared on `table` via `PRAGMA table_info`.
pub(crate) fn table_columns(db: &Connection, table: &str) -> Result<BTreeSet<String>, String> {
    let mut stmt = db
        .prepare(&format!("PRAGMA table_info({})", quote_ident(table)))
        .map_err(|err| err.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|err| err.to_string())?;
    rows.collect::<Result<_, _>>()
        .map_err(|err| err.to_string())
}

/// Drop all idle pooled connections and clear schema-init caches.
/// Must be called before deleting database files (e.g. `clear_app_data`).
pub(crate) fn invalidate_all() {
    let mut state = pool()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.generation = state.generation.wrapping_add(1);
    state.entries.clear();
}

/// Drop idle pooled connections and schema-init state for a single database path.
#[cfg(test)]
pub(crate) fn invalidate_path(path: &Path) {
    let mut state = pool()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state.entries.remove(path);
}

#[cfg(test)]
pub(crate) fn idle_count_for(path: &Path) -> usize {
    let state = pool()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    state
        .entries
        .get(path)
        .map(|entry| entry.idle.len())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn reuses_pooled_connection_and_runs_schema_init_once() {
        let dir =
            std::env::temp_dir().join(format!("shellbeam-sqlite-pool-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("test.sqlite3");
        let init_calls = AtomicUsize::new(0);

        for i in 0..5 {
            let conn = open_pooled(&db_path, "test_schema", |db| {
                init_calls.fetch_add(1, Ordering::SeqCst);
                db.execute_batch("CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY);")
                    .map_err(|e| e.to_string())
            })
            .unwrap();
            conn.execute("INSERT INTO items (id) VALUES (?1)", [i])
                .unwrap();
        }

        assert_eq!(init_calls.load(Ordering::SeqCst), 1);
        assert_eq!(idle_count_for(&db_path), 1);

        // Concurrent checkouts grow the pool cleanly up to MAX_IDLE_PER_PATH.
        {
            let c1 = open_pooled(&db_path, "test_schema", |_| {
                init_calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            })
            .unwrap();
            let c2 = open_pooled(&db_path, "test_schema", |_| {
                init_calls.fetch_add(1, Ordering::SeqCst);
                Ok(())
            })
            .unwrap();
            let count: i64 = c1
                .query_row("SELECT COUNT(*) FROM items", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 5);
            let count2: i64 = c2
                .query_row("SELECT COUNT(*) FROM items", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count2, 5);
        }
        assert_eq!(init_calls.load(Ordering::SeqCst), 1);
        assert_eq!(idle_count_for(&db_path), 2);

        // Invalidation drops idle handles and forces schema re-init on next open.
        invalidate_path(&db_path);
        assert_eq!(idle_count_for(&db_path), 0);
        let _ = open_pooled(&db_path, "test_schema", |db| {
            init_calls.fetch_add(1, Ordering::SeqCst);
            db.execute_batch("CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY);")
                .map_err(|e| e.to_string())
        })
        .unwrap();
        assert_eq!(init_calls.load(Ordering::SeqCst), 2);

        invalidate_path(&db_path);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn external_file_replacement_reinitializes_schema() {
        let dir =
            std::env::temp_dir().join(format!("shellbeam-sqlite-replace-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("replace.sqlite3");
        let init_calls = AtomicUsize::new(0);

        {
            let conn = open_pooled(&db_path, "replace_schema", |db| {
                init_calls.fetch_add(1, Ordering::SeqCst);
                db.execute_batch("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY);")
                    .map_err(|e| e.to_string())
            })
            .unwrap();
            conn.execute("INSERT INTO kv (k) VALUES ('a')", []).unwrap();
        }
        assert_eq!(init_calls.load(Ordering::SeqCst), 1);

        // Simulate external deletion / recreation of the database file.
        invalidate_path(&db_path);
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(dir.join("replace.sqlite3-wal"));
        let _ = std::fs::remove_file(dir.join("replace.sqlite3-shm"));

        let conn = open_pooled(&db_path, "replace_schema", |db| {
            init_calls.fetch_add(1, Ordering::SeqCst);
            db.execute_batch("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY);")
                .map_err(|e| e.to_string())
        })
        .unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM kv", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
        assert_eq!(init_calls.load(Ordering::SeqCst), 2);

        drop(conn);
        invalidate_path(&db_path);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn memory_connections_are_never_pooled() {
        let c1 = open_pooled(Path::new(":memory:"), "mem_schema", |db| {
            db.execute_batch("CREATE TABLE t (x INTEGER);")
                .map_err(|e| e.to_string())
        })
        .unwrap();
        c1.execute("INSERT INTO t (x) VALUES (1)", []).unwrap();
        drop(c1);

        let c2 = open_pooled(Path::new(":memory:"), "mem_schema", |db| {
            db.execute_batch("CREATE TABLE t (x INTEGER);")
                .map_err(|e| e.to_string())
        })
        .unwrap();
        let count: i64 = c2
            .query_row("SELECT COUNT(*) FROM t", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}

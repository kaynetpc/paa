use rusqlite::Connection;

use crate::error::AppError;

use super::{db_err, now};

const BOOTSTRAP: &str = "
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
);
";

pub(crate) fn migrate(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(BOOTSTRAP).map_err(db_err)?;
    let applied: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM schema_migrations WHERE version = 1",
            [],
            |row| row.get(0),
        )
        .map_err(db_err)?;
    if applied > 0 {
        return Ok(());
    }
    let tx = conn.unchecked_transaction().map_err(db_err)?;
    tx.execute_batch(include_str!("sql/001_initial.sql"))
        .map_err(db_err)?;
    tx.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?1)",
        [now()],
    )
    .map_err(db_err)?;
    tx.commit().map_err(db_err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;

    #[test]
    fn migration_runs_once() {
        let mut temp = TempDb::open();
        assert_eq!(count(&temp), 1);
        let tables = table_names(&temp);
        assert!(tables.contains(&"settings".to_string()));
        assert!(tables.contains(&"providers".to_string()));
        assert!(tables.contains(&"conversations".to_string()));
        assert!(tables.contains(&"messages".to_string()));
        temp.reopen();
        assert_eq!(count(&temp), 1);
    }

    fn count(temp: &TempDb) -> i64 {
        temp.db()
            .lock()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap()
    }

    fn table_names(temp: &TempDb) -> Vec<String> {
        let conn = temp.db().lock().unwrap();
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
            .unwrap();
        let rows = stmt.query_map([], |row| row.get(0)).unwrap();
        rows.collect::<Result<Vec<_>, _>>().unwrap()
    }
}

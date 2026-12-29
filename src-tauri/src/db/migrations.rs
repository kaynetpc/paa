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
    apply(conn, 1, include_str!("sql/001_initial.sql"))?;
    apply(conn, 2, include_str!("sql/002_model_changes.sql"))?;
    apply(conn, 3, include_str!("sql/003_profile.sql"))?;
    apply(conn, 4, include_str!("sql/004_projects.sql"))?;
    apply(conn, 5, include_str!("sql/005_meetings.sql"))?;
    apply(conn, 6, include_str!("sql/006_meeting_segments.sql"))?;
    apply(conn, 7, include_str!("sql/007_message_images.sql"))?;
    apply(conn, 8, include_str!("sql/008_meeting_summary.sql"))?;
    Ok(())
}

fn apply(conn: &Connection, version: i64, sql: &str) -> Result<(), AppError> {
    let applied: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM schema_migrations WHERE version = ?1",
            [version],
            |row| row.get(0),
        )
        .map_err(db_err)?;
    if applied > 0 {
        return Ok(());
    }
    let tx = conn.unchecked_transaction().map_err(db_err)?;
    tx.execute_batch(sql).map_err(db_err)?;
    tx.execute(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
        rusqlite::params![version, now()],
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
        assert_eq!(count(&temp), 8);
        let tables = table_names(&temp);
        assert!(tables.contains(&"settings".to_string()));
        assert!(tables.contains(&"providers".to_string()));
        assert!(tables.contains(&"conversations".to_string()));
        assert!(tables.contains(&"messages".to_string()));
        assert!(tables.contains(&"model_changes".to_string()));
        assert!(tables.contains(&"profile".to_string()));
        assert!(tables.contains(&"profile_documents".to_string()));
        assert!(tables.contains(&"profile_notes".to_string()));
        assert!(tables.contains(&"projects".to_string()));
        assert!(tables.contains(&"meetings".to_string()));
        temp.reopen();
        assert_eq!(count(&temp), 8);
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

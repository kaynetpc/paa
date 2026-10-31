use serde::Serialize;

use crate::error::AppError;

use super::{Database, db_err, new_id, now};

const TRANSCRIPT_LIMIT: usize = 100_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meeting {
    pub id: String,
    pub transcript: String,
    pub created_at: String,
}

impl Database {
    pub fn create_meeting(&self, transcript: &str) -> Result<Meeting, AppError> {
        let transcript = transcript.trim();
        if transcript.is_empty() {
            return Err(AppError::InvalidConfig);
        }
        let transcript: String = transcript.chars().take(TRANSCRIPT_LIMIT).collect();
        let meeting = Meeting {
            id: new_id(),
            transcript,
            created_at: now(),
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO meetings (id, transcript, created_at) VALUES (?1, ?2, ?3)",
            rusqlite::params![meeting.id, meeting.transcript, meeting.created_at],
        )
        .map_err(db_err)?;
        Ok(meeting)
    }

    pub fn list_meetings(&self) -> Result<Vec<Meeting>, AppError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, transcript, created_at FROM meetings ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |row| {
                Ok(Meeting {
                    id: row.get(0)?,
                    transcript: row.get(1)?,
                    created_at: row.get(2)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)
    }

    pub fn delete_meeting(&self, id: &str) -> Result<(), AppError> {
        let id = id.trim();
        if id.is_empty() || id.len() > 80 {
            return Err(AppError::InvalidConfig);
        }
        let conn = self.lock()?;
        let changed = conn
            .execute("DELETE FROM meetings WHERE id = ?1", [id])
            .map_err(db_err)?;
        if changed == 0 {
            Err(AppError::InvalidConfig)
        } else {
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;

    #[test]
    fn a_new_database_has_no_meetings_and_delete_removes_the_transcript() {
        let temp = TempDb::open();
        assert!(temp.db().list_meetings().unwrap().is_empty());
        let meeting = temp.db().create_meeting("Standup notes").unwrap();
        assert_eq!(temp.db().list_meetings().unwrap().len(), 1);
        temp.db().delete_meeting(&meeting.id).unwrap();
        let left = temp.db().list_meetings().unwrap();
        assert!(left.is_empty());
        assert!(temp.db().delete_meeting(&meeting.id).is_err());
        let dir = temp.path().parent().unwrap().to_path_buf();
        let names = std::fs::read_dir(&dir).unwrap();
        for entry in names {
            let name = entry.unwrap().file_name();
            let name = name.to_string_lossy();
            assert!(!name.ends_with(".webm") && !name.ends_with(".wav") && !name.ends_with(".png"));
        }
    }
}

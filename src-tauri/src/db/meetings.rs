use serde::Serialize;

use crate::error::AppError;

use super::{Database, db_err, new_id, now};

const TRANSCRIPT_LIMIT: usize = 100_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meeting {
    pub id: String,
    pub transcript: String,
    pub summary: Option<String>,
    pub status: String,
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
            summary: None,
            status: "complete".to_string(),
            created_at: now(),
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO meetings (id, transcript, status, created_at) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![meeting.id, meeting.transcript, meeting.status, meeting.created_at],
        )
        .map_err(db_err)?;
        Ok(meeting)
    }

    pub fn start_meeting(&self) -> Result<Meeting, AppError> {
        let meeting = Meeting {
            id: new_id(),
            transcript: String::new(),
            summary: None,
            status: "recording".to_string(),
            created_at: now(),
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO meetings (id, transcript, status, created_at) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![meeting.id, meeting.transcript, meeting.status, meeting.created_at],
        )
        .map_err(db_err)?;
        Ok(meeting)
    }

    pub fn append_meeting_transcript(&self, id: &str, segment: &str) -> Result<(), AppError> {
        let id = id.trim();
        if id.is_empty() || id.len() > 80 {
            return Err(AppError::InvalidConfig);
        }
        let segment = segment.trim();
        if segment.is_empty() {
            return Ok(());
        }
        let conn = self.lock()?;
        let existing: String = conn
            .query_row(
                "SELECT transcript FROM meetings WHERE id = ?1 AND status = 'recording'",
                [id],
                |row| row.get(0),
            )
            .map_err(db_err)?;
        let combined = if existing.is_empty() {
            segment.to_string()
        } else {
            format!("{} {}", existing, segment)
        };
        let combined: String = combined.chars().take(TRANSCRIPT_LIMIT).collect();
        conn.execute(
            "UPDATE meetings SET transcript = ?1 WHERE id = ?2",
            rusqlite::params![combined, id],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub fn finish_meeting_recording(&self, id: &str) -> Result<Meeting, AppError> {
        let id = id.trim();
        if id.is_empty() || id.len() > 80 {
            return Err(AppError::InvalidConfig);
        }
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE meetings SET status = 'complete' WHERE id = ?1 AND status = 'recording'",
                [id],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err(AppError::InvalidConfig);
        }
        let meeting = conn
            .query_row(
                "SELECT id, transcript, summary, status, created_at FROM meetings WHERE id = ?1",
                [id],
                map_meeting,
            )
            .map_err(db_err)?;
        if meeting.transcript.trim().is_empty() {
            conn.execute("DELETE FROM meetings WHERE id = ?1", [id])
                .map_err(db_err)?;
            return Err(AppError::InvalidConfig);
        }
        Ok(meeting)
    }

    pub fn list_meetings(&self) -> Result<Vec<Meeting>, AppError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, transcript, summary, status, created_at FROM meetings WHERE status = 'complete' ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], map_meeting)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)
    }

    pub fn get_meeting(&self, id: &str) -> Result<Meeting, AppError> {
        let id = id.trim();
        if id.is_empty() || id.len() > 80 {
            return Err(AppError::InvalidConfig);
        }
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, transcript, summary, status, created_at FROM meetings WHERE id = ?1",
            [id],
            map_meeting,
        )
        .map_err(db_err)
    }

    pub fn set_meeting_summary(&self, id: &str, summary: &str) -> Result<Meeting, AppError> {
        let id = id.trim();
        if id.is_empty() || id.len() > 80 {
            return Err(AppError::InvalidConfig);
        }
        let conn = self.lock()?;
        conn.execute(
            "UPDATE meetings SET summary = ?1 WHERE id = ?2 AND status = 'complete'",
            rusqlite::params![summary, id],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, transcript, summary, status, created_at FROM meetings WHERE id = ?1",
            [id],
            map_meeting,
        )
        .map_err(db_err)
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

fn map_meeting(row: &rusqlite::Row<'_>) -> rusqlite::Result<Meeting> {
    Ok(Meeting {
        id: row.get(0)?,
        transcript: row.get(1)?,
        summary: row.get(2)?,
        status: row.get(3)?,
        created_at: row.get(4)?,
    })
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;

    #[test]
    fn a_new_database_has_no_meetings_and_delete_removes_the_transcript() {
        let temp = TempDb::open();
        assert!(temp.db().list_meetings().unwrap().is_empty());
        let meeting = temp.db().create_meeting("Standup notes").unwrap();
        assert_eq!(meeting.status, "complete");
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

    #[test]
    fn a_recording_accumulates_segments_and_finishes() {
        let temp = TempDb::open();
        let meeting = temp.db().start_meeting().unwrap();
        assert_eq!(meeting.status, "recording");
        assert!(meeting.transcript.is_empty());
        assert!(temp.db().list_meetings().unwrap().is_empty());

        temp.db()
            .append_meeting_transcript(&meeting.id, "Hello everyone.")
            .unwrap();
        temp.db()
            .append_meeting_transcript(&meeting.id, "Let's discuss the roadmap.")
            .unwrap();

        let finished = temp.db().finish_meeting_recording(&meeting.id).unwrap();
        assert_eq!(finished.status, "complete");
        assert!(finished.transcript.contains("Hello everyone."));
        assert!(finished.transcript.contains("roadmap"));

        let listed = temp.db().list_meetings().unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, meeting.id);
    }

    #[test]
    fn an_empty_recording_is_discarded_on_finish() {
        let temp = TempDb::open();
        let meeting = temp.db().start_meeting().unwrap();
        assert!(temp.db().finish_meeting_recording(&meeting.id).is_err());
        assert!(temp.db().list_meetings().unwrap().is_empty());
    }
}

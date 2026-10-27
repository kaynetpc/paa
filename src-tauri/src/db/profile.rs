use rusqlite::OptionalExtension;
use serde::Serialize;

use crate::error::AppError;

use super::{Database, db_err, new_id, now};

const NAME_LIMIT: usize = 80;
const EMAIL_LIMIT: usize = 120;
const ABOUT_LIMIT: usize = 2_000;
const TITLE_LIMIT: usize = 120;
const DOCUMENT_LIMIT: usize = 8_000;
const NOTE_LIMIT: usize = 500;
const NOTE_STORE_LIMIT: i64 = 40;
const PROMPT_ABOUT: usize = 800;
const PROMPT_DOCUMENT: usize = 1_200;
const PROMPT_NOTE: usize = 200;
const PROMPT_NOTES: usize = 8;
const PROMPT_NOTE_BUDGET: usize = 1_200;

const KINDS: [&str; 3] = ["resume", "cv", "portfolio"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub display_name: String,
    pub email: String,
    pub about: String,
    pub updated_at: String,
    pub documents: Vec<ProfileDocument>,
    pub notes: Vec<ProfileNote>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileDocument {
    pub kind: String,
    pub title: String,
    pub body: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileNote {
    pub id: String,
    pub body: String,
    pub created_at: String,
}

impl Database {
    pub fn profile(&self) -> Result<Profile, AppError> {
        let conn = self.lock()?;
        let row = conn
            .query_row(
                "SELECT display_name, email, about, updated_at FROM profile WHERE id = 1",
                [],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                    ))
                },
            )
            .optional()
            .map_err(db_err)?;
        let (display_name, email, about, updated_at) = match row {
            Some(row) => row,
            None => {
                let stamp = now();
                conn.execute(
                    "INSERT INTO profile (id, display_name, email, about, updated_at)
                     VALUES (1, '', '', '', ?1)",
                    [&stamp],
                )
                .map_err(db_err)?;
                (String::new(), String::new(), String::new(), stamp)
            }
        };
        let mut documents = conn
            .prepare("SELECT kind, title, body, updated_at FROM profile_documents ORDER BY kind")
            .map_err(db_err)?
            .query_map([], |row| {
                Ok(ProfileDocument {
                    kind: row.get(0)?,
                    title: row.get(1)?,
                    body: row.get(2)?,
                    updated_at: row.get(3)?,
                })
            })
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        documents.sort_by_key(|document| kind_order(&document.kind));
        let notes = conn
            .prepare(
                "SELECT id, body, created_at FROM profile_notes
                 ORDER BY created_at DESC, id DESC
                 LIMIT ?1",
            )
            .map_err(db_err)?
            .query_map([NOTE_STORE_LIMIT], |row| {
                Ok(ProfileNote {
                    id: row.get(0)?,
                    body: row.get(1)?,
                    created_at: row.get(2)?,
                })
            })
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        Ok(Profile {
            display_name,
            email,
            about,
            updated_at,
            documents,
            notes,
        })
    }

    pub fn save_profile(
        &self,
        display_name: &str,
        email: &str,
        about: &str,
    ) -> Result<Profile, AppError> {
        let display_name = clean_text(display_name, NAME_LIMIT, true)?;
        let email = clean_email(email)?;
        let about = clean_text(about, ABOUT_LIMIT, true)?;
        let stamp = now();
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE profile
                 SET display_name = ?1, email = ?2, about = ?3, updated_at = ?4
                 WHERE id = 1",
                rusqlite::params![display_name, email, about, stamp],
            )
            .map_err(db_err)?;
        if changed == 0 {
            conn.execute(
                "INSERT INTO profile (id, display_name, email, about, updated_at)
                 VALUES (1, ?1, ?2, ?3, ?4)",
                rusqlite::params![display_name, email, about, stamp],
            )
            .map_err(db_err)?;
        }
        drop(conn);
        self.profile()
    }

    pub fn apply_profile_update(
        &self,
        display_name: &str,
        email: &str,
        about: &str,
        cv: &str,
    ) -> Result<Profile, AppError> {
        let incoming_name = display_name.trim();
        let incoming_email = email.trim();
        let incoming_about = about.trim();
        let incoming_cv = cv.trim();
        if incoming_name.is_empty()
            && incoming_email.is_empty()
            && incoming_about.is_empty()
            && incoming_cv.is_empty()
        {
            return Err(AppError::InvalidConfig);
        }
        let current = self.profile()?;
        let display_name = if incoming_name.is_empty() {
            current.display_name
        } else {
            incoming_name.to_string()
        };
        let email = if incoming_email.is_empty() {
            current.email
        } else {
            incoming_email.to_string()
        };
        let about = if incoming_about.is_empty() {
            current.about
        } else {
            incoming_about.to_string()
        };
        self.save_profile(&display_name, &email, &about)?;
        if !incoming_cv.is_empty() {
            self.set_document("cv", "CV", incoming_cv)?;
        }
        self.profile()
    }

    pub fn set_document(&self, kind: &str, title: &str, body: &str) -> Result<Profile, AppError> {
        let kind = clean_kind(kind)?;
        let title = clean_text(title, TITLE_LIMIT, true)?;
        let title = if title.is_empty() {
            kind_label(&kind).to_string()
        } else {
            title
        };
        let body = clean_text(body, DOCUMENT_LIMIT, false)?;
        let stamp = now();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO profile_documents (kind, title, body, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(kind) DO UPDATE SET
               title = excluded.title,
               body = excluded.body,
               updated_at = excluded.updated_at",
            rusqlite::params![kind, title, body, stamp],
        )
        .map_err(db_err)?;
        drop(conn);
        self.profile()
    }

    pub fn clear_document(&self, kind: &str) -> Result<Profile, AppError> {
        let kind = clean_kind(kind)?;
        let conn = self.lock()?;
        conn.execute("DELETE FROM profile_documents WHERE kind = ?1", [kind])
            .map_err(db_err)?;
        drop(conn);
        self.profile()
    }

    pub fn add_note(
        &self,
        body: &str,
        source_conversation_id: Option<&str>,
    ) -> Result<ProfileNote, AppError> {
        let body = clean_text(body, NOTE_LIMIT, false)?;
        let source = match source_conversation_id {
            Some(id) if !id.trim().is_empty() => Some(clean_text(id, 80, false)?),
            _ => None,
        };
        let note = ProfileNote {
            id: new_id(),
            body,
            created_at: now(),
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO profile_notes (id, body, source_conversation_id, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![note.id, note.body, source, note.created_at],
        )
        .map_err(db_err)?;
        conn.execute(
            "DELETE FROM profile_notes
             WHERE id NOT IN (
               SELECT id FROM profile_notes
               ORDER BY created_at DESC, id DESC
               LIMIT ?1
             )",
            [NOTE_STORE_LIMIT],
        )
        .map_err(db_err)?;
        Ok(note)
    }

    pub fn delete_note(&self, id: &str) -> Result<(), AppError> {
        let id = clean_text(id, 80, false)?;
        let conn = self.lock()?;
        let changed = conn
            .execute("DELETE FROM profile_notes WHERE id = ?1", [id])
            .map_err(db_err)?;
        if changed == 0 {
            Err(AppError::InvalidConfig)
        } else {
            Ok(())
        }
    }

    /// Text placed in the prompt when this conversation uses the profile.
    /// Empty profile content and opted-out chats produce no block.
    pub fn prompt_block_for(&self, conversation_id: &str) -> Result<Option<String>, AppError> {
        let uses = self.conversation_uses_profile(conversation_id)?;
        if !uses {
            return Ok(None);
        }
        let block = render_block(&self.profile()?);
        if block.is_empty() {
            Ok(None)
        } else {
            Ok(Some(block))
        }
    }

    fn conversation_uses_profile(&self, id: &str) -> Result<bool, AppError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT use_profile FROM conversations WHERE id = ?1",
            [id],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(db_err)?
        .map(|value| value != 0)
        .ok_or(AppError::InvalidConfig)
    }
}

fn render_block(profile: &Profile) -> String {
    let mut lines = Vec::new();
    if !profile.display_name.is_empty() {
        lines.push(format!("Name: {}", profile.display_name));
    }
    if !profile.email.is_empty() {
        lines.push(format!("Email: {}", profile.email));
    }
    let about = clip(&profile.about, PROMPT_ABOUT);
    if !about.is_empty() {
        lines.push(format!("About:\n{about}"));
    }
    for document in &profile.documents {
        let body = clip(&document.body, PROMPT_DOCUMENT);
        if body.is_empty() {
            continue;
        }
        lines.push(format!(
            "{} — {}:\n{body}",
            kind_label(&document.kind),
            document.title
        ));
    }
    let mut note_lines = Vec::new();
    let mut used = 0usize;
    for note in profile.notes.iter().take(PROMPT_NOTES) {
        let body = clip(&note.body, PROMPT_NOTE);
        if body.is_empty() {
            continue;
        }
        let size = body.chars().count();
        if used.saturating_add(size) > PROMPT_NOTE_BUDGET {
            break;
        }
        used += size;
        note_lines.push(format!("- {body}"));
    }
    if !note_lines.is_empty() {
        lines.push(format!("Saved ideas:\n{}", note_lines.join("\n")));
    }
    lines.join("\n\n")
}

fn kind_order(kind: &str) -> usize {
    KINDS
        .iter()
        .position(|item| *item == kind)
        .unwrap_or(KINDS.len())
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "resume" => "Resume",
        "cv" => "CV",
        "portfolio" => "Portfolio",
        _ => "Document",
    }
}

fn clean_kind(kind: &str) -> Result<String, AppError> {
    let kind = kind.trim();
    if KINDS.contains(&kind) {
        Ok(kind.to_string())
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn clean_email(email: &str) -> Result<String, AppError> {
    let email = clean_text(email, EMAIL_LIMIT, true)?;
    if email.is_empty() {
        return Ok(email);
    }
    let at = email.matches('@').count();
    if at == 1 && !email.contains(' ') && !email.starts_with('@') && !email.ends_with('@') {
        Ok(email)
    } else {
        Err(AppError::InvalidConfig)
    }
}

fn clean_text(value: &str, limit: usize, allow_empty: bool) -> Result<String, AppError> {
    let trimmed = value.trim();
    if trimmed.chars().any(bad_control) || trimmed.chars().count() > limit {
        return Err(AppError::InvalidConfig);
    }
    if trimmed.is_empty() && !allow_empty {
        return Err(AppError::InvalidConfig);
    }
    Ok(trimmed.to_string())
}

fn bad_control(ch: char) -> bool {
    let code = u32::from(ch);
    (code < 32 && ch != '\n' && ch != '\t') || code == 127
}

fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;

    #[test]
    fn the_prompt_block_keeps_profile_facts_and_saved_ideas() {
        let temp = TempDb::open();
        temp.db()
            .save_profile("Ada Lovelace", "ada@example.com", "Writes notes.")
            .unwrap();
        temp.db()
            .set_document("resume", "Notes", "Built analytical engines.")
            .unwrap();
        temp.db()
            .add_note("Remember the difference engine.", None)
            .unwrap();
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
        let block = temp
            .db()
            .prompt_block_for(&conversation.id)
            .unwrap()
            .unwrap();
        assert!(block.contains("Ada Lovelace"));
        assert!(block.contains("ada@example.com"));
        assert!(block.contains("analytical engines"));
        assert!(block.contains("difference engine"));
        let info = temp.db().storage_info(&temp.path()).unwrap();
        let json = serde_json::to_string(&info).unwrap();
        assert!(!json.contains("Ada Lovelace"));
        assert!(!json.contains("analytical engines"));
    }

    #[test]
    fn an_opted_out_chat_and_a_blank_profile_add_no_block() {
        let temp = TempDb::open();
        temp.db()
            .save_profile("Ada Lovelace", "ada@example.com", "")
            .unwrap();
        let private = temp
            .db()
            .create_conversation(Some("Private"), false)
            .unwrap();
        assert!(!private.use_profile);
        assert!(temp.db().prompt_block_for(&private.id).unwrap().is_none());
        let open = temp.db().create_conversation(Some("Open"), true).unwrap();
        assert!(open.use_profile);
        assert!(
            temp.db()
                .prompt_block_for(&open.id)
                .unwrap()
                .unwrap()
                .contains("Ada Lovelace")
        );
        temp.db().save_profile("", "", "").unwrap();
        temp.db().clear_document("resume").unwrap();
        assert!(temp.db().prompt_block_for(&open.id).unwrap().is_none());
        assert!(temp.db().save_profile("Ada", "not-an-email", "").is_err());
        assert!(temp.db().set_document("secret", "Title", "body").is_err());
        assert!(temp.db().add_note("   ", None).is_err());
    }

    #[test]
    fn deleting_a_note_removes_it_from_the_profile() {
        let temp = TempDb::open();
        let note = temp.db().add_note("Keep this idea.", None).unwrap();
        temp.db().delete_note(&note.id).unwrap();
        assert!(temp.db().profile().unwrap().notes.is_empty());
        assert!(temp.db().delete_note(&note.id).is_err());
    }

    #[test]
    fn an_update_keeps_blank_fields_and_stores_a_cv() {
        let temp = TempDb::open();
        temp.db()
            .save_profile("Ada Lovelace", "ada@example.com", "Writes notes.")
            .unwrap();
        let profile = temp
            .db()
            .apply_profile_update("", "", "Engineer", "Built engines.")
            .unwrap();
        assert_eq!(profile.display_name, "Ada Lovelace");
        assert_eq!(profile.email, "ada@example.com");
        assert_eq!(profile.about, "Engineer");
        assert_eq!(profile.documents[0].kind, "cv");
        assert!(profile.documents[0].body.contains("Built engines"));
        assert!(temp.db().apply_profile_update("", "", "", "").is_err());
    }
}

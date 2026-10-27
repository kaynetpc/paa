use rusqlite::OptionalExtension;
use serde::Serialize;

use crate::error::AppError;

use super::{Database, Page, db_err, new_id, now};
pub(crate) const DEFAULT_TITLE: &str = "New conversation";
const TITLE_LIMIT: usize = 120;
const DEFAULT_PAGE: u32 = 30;
const MAX_PAGE: u32 = 100;
const CURSOR_SEP: char = '\u{1f}';

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: String,
    pub title: String,
    pub provider_id: String,
    pub model: String,
    pub created_at: String,
    pub updated_at: String,
    pub use_profile: bool,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
}

const CONVERSATION_COLUMNS: &str = "\
c.id, c.title, c.provider_id, c.model, c.created_at, c.updated_at, c.use_profile, c.project_id, p.name";
const CONVERSATION_FROM: &str = "\
conversations c LEFT JOIN projects p ON p.id = c.project_id";

impl Database {
    pub fn create_conversation(
        &self,
        title: Option<&str>,
        use_profile: bool,
    ) -> Result<Conversation, AppError> {
        let provider_id = self.settings()?.active_provider;
        let model = self.provider_default_model(&provider_id)?;
        let stamp = now();
        let conversation = self.insert_conversation(&provider_id, title, &model, &stamp, &stamp)?;
        if use_profile {
            return Ok(conversation);
        }
        self.set_use_profile(&conversation.id, false)
    }

    pub(crate) fn insert_conversation(
        &self,
        provider_id: &str,
        title: Option<&str>,
        model: &str,
        created_at: &str,
        updated_at: &str,
    ) -> Result<Conversation, AppError> {
        let conversation = Conversation {
            id: new_id(),
            title: clean_title(title, true)?,
            provider_id: provider_id.to_string(),
            model: model.to_string(),
            created_at: created_at.to_string(),
            updated_at: updated_at.to_string(),
            use_profile: true,
            project_id: None,
            project_name: None,
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO conversations (id, title, provider_id, model, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            rusqlite::params![
                conversation.id,
                conversation.title,
                conversation.provider_id,
                conversation.model,
                conversation.created_at,
                conversation.updated_at,
            ],
        )
        .map_err(db_err)?;
        Ok(conversation)
    }

    pub fn list_conversations(
        &self,
        cursor: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Page<Conversation>, AppError> {
        let limit = page_limit(limit)?;
        let (stamp, id) = cursor_parts(cursor)?;
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(&format!(
                "SELECT {CONVERSATION_COLUMNS}
                 FROM {CONVERSATION_FROM}
                 WHERE (?1 IS NULL OR c.updated_at < ?1 OR (c.updated_at = ?1 AND c.id < ?2))
                 ORDER BY c.updated_at DESC, c.id DESC
                 LIMIT ?3",
            ))
            .map_err(db_err)?;
        let mut items = stmt
            .query_map(
                rusqlite::params![stamp, id, i64::from(limit) + 1],
                map_conversation,
            )
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        Ok(page_from(&mut items, limit, |item| {
            cursor_of(&item.updated_at, &item.id)
        }))
    }

    pub fn get_conversation(&self, id: &str) -> Result<Conversation, AppError> {
        require_id(id)?;
        let conn = self.lock()?;
        conn.query_row(
            &format!("SELECT {CONVERSATION_COLUMNS} FROM {CONVERSATION_FROM} WHERE c.id = ?1"),
            [id],
            map_conversation,
        )
        .optional()
        .map_err(db_err)?
        .ok_or(AppError::InvalidConfig)
    }

    pub fn rename_conversation(&self, id: &str, title: &str) -> Result<Conversation, AppError> {
        require_id(id)?;
        let title = clean_title(Some(title), false)?;
        let stamp = now();
        let changed = {
            let conn = self.lock()?;
            conn.execute(
                "UPDATE conversations SET title = ?1, updated_at = ?2 WHERE id = ?3",
                rusqlite::params![title, stamp, id],
            )
            .map_err(db_err)?
        };
        if changed == 0 {
            return Err(AppError::InvalidConfig);
        }
        self.get_conversation(id)
    }

    pub fn delete_conversation(&self, id: &str) -> Result<(), AppError> {
        require_id(id)?;
        let conn = self.lock()?;
        let changed = conn
            .execute("DELETE FROM conversations WHERE id = ?1", [id])
            .map_err(db_err)?;
        if changed == 0 {
            Err(AppError::InvalidConfig)
        } else {
            Ok(())
        }
    }

    pub fn set_use_profile(&self, id: &str, use_profile: bool) -> Result<Conversation, AppError> {
        require_id(id)?;
        let changed = {
            let conn = self.lock()?;
            conn.execute(
                "UPDATE conversations SET use_profile = ?1 WHERE id = ?2",
                rusqlite::params![i64::from(use_profile), id],
            )
            .map_err(db_err)?
        };
        if changed == 0 {
            return Err(AppError::InvalidConfig);
        }
        self.get_conversation(id)
    }

    pub fn touch_conversation(&self, id: &str) -> Result<(), AppError> {
        require_id(id)?;
        let changed = {
            let conn = self.lock()?;
            conn.execute(
                "UPDATE conversations SET updated_at = ?1 WHERE id = ?2",
                rusqlite::params![now(), id],
            )
            .map_err(db_err)?
        };
        if changed == 0 {
            Err(AppError::InvalidConfig)
        } else {
            Ok(())
        }
    }

    pub fn set_conversation_model(&self, id: &str, model: &str) -> Result<Conversation, AppError> {
        require_id(id)?;
        let model = clean_model(model)?;
        let current = self.get_conversation(id)?;
        if current.model == model {
            return Ok(current);
        }
        let stamp = now();
        let change_id = new_id();
        {
            let conn = self.lock()?;
            let tx = conn.unchecked_transaction().map_err(db_err)?;
            let changed = tx
                .execute(
                    "UPDATE conversations SET model = ?1, updated_at = ?2 WHERE id = ?3",
                    rusqlite::params![model, stamp, id],
                )
                .map_err(db_err)?;
            if changed == 0 {
                return Err(AppError::InvalidConfig);
            }
            tx.execute(
                "INSERT INTO model_changes (id, conversation_id, model, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![change_id, id, model, stamp],
            )
            .map_err(db_err)?;
            tx.commit().map_err(db_err)?;
        }
        self.get_conversation(id)
    }

    pub fn set_conversation_provider(
        &self,
        id: &str,
        provider_id: &str,
        model: &str,
    ) -> Result<Conversation, AppError> {
        require_id(id)?;
        let Some(choice) = crate::catalog::find(provider_id) else {
            return Err(AppError::InvalidConfig);
        };
        let model = clean_model(model)?;
        let current = self.get_conversation(id)?;
        if current.provider_id == provider_id && current.model == model {
            return Ok(current);
        }
        let stamp = now();
        let noted = if current.provider_id == provider_id {
            model.clone()
        } else {
            format!("{} · {model}", choice.name)
        };
        let change_id = new_id();
        {
            let conn = self.lock()?;
            let tx = conn.unchecked_transaction().map_err(db_err)?;
            let changed = tx
                .execute(
                    "UPDATE conversations
                     SET provider_id = ?1, model = ?2, updated_at = ?3
                     WHERE id = ?4",
                    rusqlite::params![provider_id, model, stamp, id],
                )
                .map_err(db_err)?;
            if changed == 0 {
                return Err(AppError::InvalidConfig);
            }
            tx.execute(
                "INSERT INTO model_changes (id, conversation_id, model, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![change_id, id, noted, stamp],
            )
            .map_err(db_err)?;
            tx.commit().map_err(db_err)?;
        }
        self.get_conversation(id)
    }

    pub fn list_model_changes(&self, conversation_id: &str) -> Result<Vec<ModelChange>, AppError> {
        require_id(conversation_id)?;
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, conversation_id, model, created_at
                 FROM model_changes
                 WHERE conversation_id = ?1
                 ORDER BY created_at, id",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map([conversation_id], |row| {
                Ok(ModelChange {
                    id: row.get(0)?,
                    conversation_id: row.get(1)?,
                    model: row.get(2)?,
                    created_at: row.get(3)?,
                })
            })
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)
    }
}

fn map_conversation(row: &rusqlite::Row<'_>) -> rusqlite::Result<Conversation> {
    Ok(Conversation {
        id: row.get(0)?,
        title: row.get(1)?,
        provider_id: row.get(2)?,
        model: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        use_profile: row.get::<_, i64>(6)? != 0,
        project_id: row.get(7)?,
        project_name: row.get(8)?,
    })
}

pub(crate) fn page_limit(limit: Option<u32>) -> Result<u32, AppError> {
    match limit {
        None => Ok(DEFAULT_PAGE),
        Some(limit) if (1..=MAX_PAGE).contains(&limit) => Ok(limit),
        Some(_) => Err(AppError::InvalidConfig),
    }
}

pub(crate) fn cursor_parts(
    cursor: Option<&str>,
) -> Result<(Option<String>, Option<String>), AppError> {
    let Some(cursor) = cursor else {
        return Ok((None, None));
    };
    let (stamp, id) = cursor
        .split_once(CURSOR_SEP)
        .ok_or(AppError::InvalidConfig)?;
    if stamp.is_empty() || id.is_empty() {
        return Err(AppError::InvalidConfig);
    }
    Ok((Some(stamp.to_string()), Some(id.to_string())))
}

pub(crate) fn cursor_of(stamp: &str, id: &str) -> String {
    format!("{stamp}{CURSOR_SEP}{id}")
}

pub(crate) fn page_from<T>(
    items: &mut Vec<T>,
    limit: u32,
    cursor: impl Fn(&T) -> String,
) -> Page<T> {
    let next_cursor = if items.len() > limit as usize {
        items.pop();
        items.last().map(cursor)
    } else {
        None
    };
    Page {
        items: std::mem::take(items),
        next_cursor,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelChange {
    pub id: String,
    pub conversation_id: String,
    pub model: String,
    pub created_at: String,
}

fn clean_model(model: &str) -> Result<String, AppError> {
    let model = model.trim();
    if model.is_empty() || model.chars().count() > 128 || model.chars().any(char::is_control) {
        Err(AppError::InvalidConfig)
    } else {
        Ok(model.to_string())
    }
}

pub(crate) fn require_id(id: &str) -> Result<(), AppError> {
    if id.trim().is_empty() {
        Err(AppError::InvalidConfig)
    } else {
        Ok(())
    }
}

fn clean_title(title: Option<&str>, default_when_empty: bool) -> Result<String, AppError> {
    let trimmed = title.unwrap_or("").trim();
    if trimmed.is_empty() {
        return if default_when_empty {
            Ok(DEFAULT_TITLE.to_string())
        } else {
            Err(AppError::InvalidConfig)
        };
    }
    if trimmed.chars().count() > TITLE_LIMIT {
        Err(AppError::InvalidConfig)
    } else {
        Ok(trimmed.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;

    #[test]
    fn conversations_survive_reopen_and_list_newest_first() {
        let mut temp = TempDb::open();
        temp.db()
            .insert_conversation(
                "openai",
                Some(" oldest "),
                "",
                "2026-01-01T00:00:00.000Z",
                "2026-01-01T00:00:00.000Z",
            )
            .unwrap();
        temp.db()
            .insert_conversation(
                "openai",
                Some("middle"),
                "",
                "2026-01-02T00:00:00.000Z",
                "2026-01-02T00:00:00.000Z",
            )
            .unwrap();
        let newest = temp
            .db()
            .insert_conversation(
                "openai",
                Some("newest"),
                "",
                "2026-01-03T00:00:00.000Z",
                "2026-01-03T00:00:00.000Z",
            )
            .unwrap();

        let page = temp.db().list_conversations(None, Some(2)).unwrap();
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].title, "newest");
        assert!(page.next_cursor.is_some());
        let rest = temp
            .db()
            .list_conversations(page.next_cursor.as_deref(), Some(2))
            .unwrap();
        assert_eq!(rest.items.len(), 1);
        assert_eq!(rest.items[0].title, "oldest");
        assert!(rest.next_cursor.is_none());

        let renamed = temp
            .db()
            .rename_conversation(&newest.id, "renamed")
            .unwrap();
        assert_eq!(renamed.title, "renamed");
        temp.reopen();
        let stored = temp.db().get_conversation(&newest.id).unwrap();
        assert_eq!(stored.title, "renamed");
        assert_eq!(
            temp.db().create_conversation(None, true).unwrap().title,
            "New conversation"
        );
    }

    #[test]
    fn bad_pages_and_missing_rows_are_rejected() {
        let temp = TempDb::open();
        assert!(temp.db().list_conversations(Some("nope"), None).is_err());
        assert!(temp.db().list_conversations(None, Some(0)).is_err());
        assert!(temp.db().get_conversation("missing").is_err());
        assert!(temp.db().rename_conversation("missing", "title").is_err());
        assert!(temp.db().delete_conversation("missing").is_err());
        assert!(
            temp.db()
                .create_conversation(Some(&"x".repeat(121)), true)
                .is_err()
        );
    }

    #[test]
    fn a_model_change_keeps_its_timestamp_and_the_earlier_message() {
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
            .insert_message(&conversation.id, "user", "hello", "complete")
            .unwrap();
        let updated = temp
            .db()
            .set_conversation_model(&conversation.id, "gpt-4o")
            .unwrap();
        assert_eq!(updated.model, "gpt-4o");
        let changes = temp.db().list_model_changes(&conversation.id).unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].model, "gpt-4o");
        assert!(changes[0].created_at.contains('T'));
        let again = temp
            .db()
            .set_conversation_model(&conversation.id, "gpt-4o")
            .unwrap();
        assert_eq!(again.model, "gpt-4o");
        assert_eq!(
            temp.db()
                .list_model_changes(&conversation.id)
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            temp.db()
                .list_messages(&conversation.id, None, None)
                .unwrap()
                .items[0]
                .content,
            "hello"
        );
        assert!(
            temp.db()
                .set_conversation_model(&conversation.id, " ")
                .is_err()
        );
        temp.db().delete_conversation(&conversation.id).unwrap();
        assert!(
            temp.db()
                .list_model_changes(&conversation.id)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn a_chat_can_move_to_another_provider() {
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
        let updated = temp
            .db()
            .set_conversation_provider(&conversation.id, "anthropic", "claude-haiku")
            .unwrap();
        assert_eq!(updated.provider_id, "anthropic");
        assert_eq!(updated.model, "claude-haiku");
        let changes = temp.db().list_model_changes(&conversation.id).unwrap();
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].model, "Anthropic (Claude) · claude-haiku");
        let again = temp
            .db()
            .set_conversation_provider(&conversation.id, "anthropic", "claude-haiku")
            .unwrap();
        assert_eq!(again.provider_id, "anthropic");
        assert_eq!(
            temp.db()
                .list_model_changes(&conversation.id)
                .unwrap()
                .len(),
            1
        );
        assert!(
            temp.db()
                .set_conversation_provider(&conversation.id, "missing", "claude-haiku")
                .is_err()
        );
    }
}

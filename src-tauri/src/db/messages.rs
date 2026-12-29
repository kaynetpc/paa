use rusqlite::Connection;
use serde::Serialize;

use crate::error::AppError;

use super::conversations::{cursor_parts, page_from, page_limit};
use super::{Database, Page, db_err, now};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub status: String,
    pub error_code: Option<String>,
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
    pub image: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

struct MessageDraft<'a> {
    conversation_id: &'a str,
    role: &'a str,
    content: &'a str,
    status: &'a str,
    error_code: Option<&'a str>,
    created_at: &'a str,
    updated_at: &'a str,
}

impl Database {
    pub fn list_messages(
        &self,
        conversation_id: &str,
        cursor: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Page<Message>, AppError> {
        if conversation_id.trim().is_empty() {
            return Err(AppError::InvalidConfig);
        }
        let limit = page_limit(limit)?;
        let (stamp, id) = cursor_parts(cursor)?;
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, conversation_id, role, content, status, error_code,
                        prompt_tokens, completion_tokens, image, created_at, updated_at
                 FROM messages
                 WHERE conversation_id = ?1
                   AND (?2 IS NULL OR created_at < ?2 OR (created_at = ?2 AND id < ?3))
                 ORDER BY created_at DESC, id DESC
                 LIMIT ?4",
            )
            .map_err(db_err)?;
        let mut items = stmt
            .query_map(
                rusqlite::params![conversation_id, stamp, id, i64::from(limit) + 1],
                map_message,
            )
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        Ok(page_from(&mut items, limit, |item| {
            super::conversations::cursor_of(&item.created_at, &item.id)
        }))
    }

    pub fn insert_message(
        &self,
        conversation_id: &str,
        role: &str,
        content: &str,
        status: &str,
    ) -> Result<Message, AppError> {
        let stamp = now();
        self.insert_message_row(MessageDraft {
            conversation_id,
            role,
            content,
            status,
            error_code: None,
            created_at: &stamp,
            updated_at: &stamp,
        })
    }

    pub fn insert_message_after(
        &self,
        conversation_id: &str,
        role: &str,
        content: &str,
        status: &str,
        after_stamp: &str,
    ) -> Result<Message, AppError> {
        let stamp = super::after(after_stamp);
        self.insert_message_row(MessageDraft {
            conversation_id,
            role,
            content,
            status,
            error_code: None,
            created_at: &stamp,
            updated_at: &stamp,
        })
    }

    pub fn finish_message(
        &self,
        id: &str,
        content: &str,
        status: &str,
        error_code: Option<&str>,
        prompt_tokens: Option<i64>,
        completion_tokens: Option<i64>,
    ) -> Result<(), AppError> {
        if id.trim().is_empty() || status == "streaming" {
            return Err(AppError::InvalidConfig);
        }
        require_status(status)?;
        let stamp = now();
        let changed = {
            let conn = self.lock()?;
            conn.execute(
                "UPDATE messages
                 SET content = ?1, status = ?2, error_code = ?3,
                     prompt_tokens = ?4, completion_tokens = ?5, updated_at = ?6
                 WHERE id = ?7",
                rusqlite::params![
                    content,
                    status,
                    error_code,
                    prompt_tokens,
                    completion_tokens,
                    stamp,
                    id,
                ],
            )
            .map_err(db_err)?
        };
        if changed == 0 {
            Err(AppError::InvalidConfig)
        } else {
            Ok(())
        }
    }

    pub fn set_message_image(&self, id: &str, image: &str) -> Result<(), AppError> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE messages SET image = ?1 WHERE id = ?2",
            rusqlite::params![image, id],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub fn complete_messages(&self, conversation_id: &str) -> Result<Vec<Message>, AppError> {
        if conversation_id.trim().is_empty() {
            return Err(AppError::InvalidConfig);
        }
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, conversation_id, role, content, status, error_code,
                        prompt_tokens, completion_tokens, image, created_at, updated_at
                 FROM messages
                 WHERE conversation_id = ?1 AND status = 'complete'
                 ORDER BY created_at ASC, id ASC",
            )
            .map_err(db_err)?;
        let mut messages = stmt
            .query_map(rusqlite::params![conversation_id], map_message)
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        messages.sort_by(message_order);
        Ok(messages)
    }

    fn insert_message_row(&self, draft: MessageDraft<'_>) -> Result<Message, AppError> {
        if draft.conversation_id.trim().is_empty() {
            return Err(AppError::InvalidConfig);
        }
        require_role(draft.role)?;
        require_status(draft.status)?;
        let message = Message {
            id: super::new_id(),
            conversation_id: draft.conversation_id.to_string(),
            role: draft.role.to_string(),
            content: draft.content.to_string(),
            status: draft.status.to_string(),
            error_code: draft.error_code.map(str::to_string),
            prompt_tokens: None,
            completion_tokens: None,
            image: None,
            created_at: draft.created_at.to_string(),
            updated_at: draft.updated_at.to_string(),
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO messages (
                id, conversation_id, role, content, status, error_code,
                prompt_tokens, completion_tokens, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, ?7, ?8)",
            rusqlite::params![
                message.id,
                message.conversation_id,
                message.role,
                message.content,
                message.status,
                message.error_code,
                message.created_at,
                message.updated_at,
            ],
        )
        .map_err(db_err)?;
        Ok(message)
    }

    #[cfg(test)]
    pub(crate) fn insert_message_at(
        &self,
        conversation_id: &str,
        role: &str,
        content: &str,
        status: &str,
        error_code: Option<&str>,
        created_at: &str,
    ) -> Result<Message, AppError> {
        self.insert_message_row(MessageDraft {
            conversation_id,
            role,
            content,
            status,
            error_code,
            created_at,
            updated_at: created_at,
        })
    }
}

pub(crate) fn recover_interrupted(conn: &Connection) -> Result<(), AppError> {
    conn.execute(
        "UPDATE messages
         SET status = 'failed', error_code = 'INTERRUPTED', updated_at = ?1
         WHERE status = 'streaming'",
        [now()],
    )
    .map_err(db_err)?;
    Ok(())
}

fn map_message(row: &rusqlite::Row<'_>) -> rusqlite::Result<Message> {
    Ok(Message {
        id: row.get(0)?,
        conversation_id: row.get(1)?,
        role: row.get(2)?,
        content: row.get(3)?,
        status: row.get(4)?,
        error_code: row.get(5)?,
        prompt_tokens: row.get(6)?,
        completion_tokens: row.get(7)?,
        image: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

fn message_order(left: &Message, right: &Message) -> std::cmp::Ordering {
    left.created_at
        .cmp(&right.created_at)
        .then_with(|| role_place(&left.role).cmp(&role_place(&right.role)))
        .then_with(|| left.id.cmp(&right.id))
}

fn role_place(role: &str) -> u8 {
    match role {
        "user" => 0,
        "assistant" => 1,
        _ => 2,
    }
}

fn require_role(role: &str) -> Result<(), AppError> {
    match role {
        "user" | "assistant" => Ok(()),
        _ => Err(AppError::InvalidConfig),
    }
}

fn require_status(status: &str) -> Result<(), AppError> {
    match status {
        "complete" | "streaming" | "failed" | "cancelled" => Ok(()),
        _ => Err(AppError::InvalidConfig),
    }
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;

    #[test]
    fn delete_removes_messages_and_restart_marks_streaming_failed() {
        let mut temp = TempDb::open();
        let conversation = temp.db().create_conversation(Some("Chat"), true).unwrap();
        let older = temp
            .db()
            .insert_message_at(
                &conversation.id,
                "user",
                "earlier",
                "complete",
                None,
                "2026-01-01T00:00:00.000Z",
            )
            .unwrap();
        temp.db()
            .insert_message_at(
                &conversation.id,
                "assistant",
                "partial",
                "streaming",
                None,
                "2026-01-02T00:00:00.000Z",
            )
            .unwrap();
        temp.db()
            .insert_message_at(
                &conversation.id,
                "user",
                "Hello",
                "complete",
                None,
                "2026-01-03T00:00:00.000Z",
            )
            .unwrap();

        let page = temp
            .db()
            .list_messages(&conversation.id, None, Some(1))
            .unwrap();
        assert_eq!(page.items.len(), 1);
        assert_eq!(page.items[0].content, "Hello");
        assert!(page.next_cursor.is_some());

        temp.reopen();
        let page = temp
            .db()
            .list_messages(&conversation.id, None, None)
            .unwrap();
        let interrupted = page
            .items
            .iter()
            .find(|item| item.content == "partial")
            .unwrap();
        assert_eq!(interrupted.status, "failed");
        assert_eq!(interrupted.error_code.as_deref(), Some("INTERRUPTED"));
        let kept = page.items.iter().find(|item| item.id == older.id).unwrap();
        assert_eq!(kept.status, "complete");
        assert_eq!(kept.error_code, None);

        temp.db().delete_conversation(&conversation.id).unwrap();
        let page = temp
            .db()
            .list_messages(&conversation.id, None, None)
            .unwrap();
        assert!(page.items.is_empty());
        temp.reopen();
        assert!(temp.db().get_conversation(&conversation.id).is_err());
        assert!(
            temp.db()
                .list_messages(&conversation.id, None, None)
                .unwrap()
                .items
                .is_empty()
        );
    }

    #[test]
    fn a_reply_saved_in_the_same_millisecond_stays_after_the_user_message() {
        let temp = TempDb::open();
        let conversation = temp.db().create_conversation(Some("Chat"), true).unwrap();
        let stamp = "2026-10-27T12:57:00.000Z";
        temp.db()
            .insert_message_at(
                &conversation.id,
                "assistant",
                "Got it",
                "complete",
                None,
                stamp,
            )
            .unwrap();
        temp.db()
            .insert_message_at(&conversation.id, "user", "okay", "complete", None, stamp)
            .unwrap();
        let history = temp.db().complete_messages(&conversation.id).unwrap();
        assert_eq!(history[0].content, "okay");
        assert_eq!(history[1].content, "Got it");

        let user = temp
            .db()
            .insert_message(&conversation.id, "user", "next", "complete")
            .unwrap();
        let reply = temp
            .db()
            .insert_message_after(
                &conversation.id,
                "assistant",
                "",
                "streaming",
                &user.created_at,
            )
            .unwrap();
        assert!(reply.created_at > user.created_at);
    }
}

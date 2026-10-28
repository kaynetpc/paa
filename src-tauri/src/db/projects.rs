use std::path::Path;

use rusqlite::OptionalExtension;
use serde::Serialize;

use crate::error::AppError;
use crate::projects::{canonical_folder, excerpt};

use super::{Database, db_err, new_id, now};

const NAME_LIMIT: usize = 80;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPreview {
    pub files: Vec<String>,
    pub skipped: u32,
    pub limited: bool,
}

impl Database {
    pub fn create_project(&self, name: &str, folder: &str) -> Result<Project, AppError> {
        let name = clean_name(name)?;
        let folder = canonical_folder(folder)?;
        let stamp = now();
        let project = Project {
            id: new_id(),
            name,
            folder: display_folder(&folder),
            created_at: stamp.clone(),
            updated_at: stamp,
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO projects (id, name, folder, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params![
                project.id,
                project.name,
                project.folder,
                project.created_at,
                project.updated_at,
            ],
        )
        .map_err(db_err)?;
        Ok(project)
    }

    pub fn list_projects(&self) -> Result<Vec<Project>, AppError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, folder, created_at, updated_at
                 FROM projects
                 ORDER BY name, id",
            )
            .map_err(db_err)?;
        let rows = stmt.query_map([], map_project).map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)
    }

    pub fn get_project(&self, id: &str) -> Result<Option<Project>, AppError> {
        require_project_id(id)?;
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, name, folder, created_at, updated_at FROM projects WHERE id = ?1",
            [id],
            map_project,
        )
        .optional()
        .map_err(db_err)
    }

    pub fn delete_project(&self, id: &str) -> Result<(), AppError> {
        require_project_id(id)?;
        let conn = self.lock()?;
        let changed = conn
            .execute("DELETE FROM projects WHERE id = ?1", [id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(AppError::InvalidConfig);
        }
        conn.execute(
            "UPDATE conversations SET project_id = NULL WHERE project_id = ?1",
            [id],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub fn set_conversation_project(
        &self,
        id: &str,
        project_id: Option<&str>,
    ) -> Result<super::Conversation, AppError> {
        super::conversations::require_id(id)?;
        if let Some(project_id) = project_id
            && self.get_project(project_id)?.is_none()
        {
            return Err(AppError::InvalidConfig);
        }
        let changed = {
            let conn = self.lock()?;
            conn.execute(
                "UPDATE conversations SET project_id = ?1 WHERE id = ?2",
                rusqlite::params![project_id, id],
            )
            .map_err(db_err)?
        };
        if changed == 0 {
            return Err(AppError::InvalidConfig);
        }
        self.get_conversation(id)
    }

    pub fn project_prompt(&self, conversation_id: &str) -> Result<Option<String>, AppError> {
        let conversation = self.get_conversation(conversation_id)?;
        let Some(project_id) = conversation.project_id.as_deref() else {
            return Ok(None);
        };
        let Some(project) = self.get_project(project_id)? else {
            return Ok(None);
        };
        let excerpt = excerpt(Path::new(&project.folder), &project.name)?;
        Ok(Some(excerpt.block))
    }

    pub fn project_preview(&self, id: &str) -> Result<ProjectPreview, AppError> {
        let Some(project) = self.get_project(id)? else {
            return Err(AppError::InvalidConfig);
        };
        let excerpt = excerpt(Path::new(&project.folder), &project.name)?;
        Ok(ProjectPreview {
            files: excerpt.files,
            skipped: excerpt.skipped,
            limited: excerpt.limited,
        })
    }
}

fn map_project(row: &rusqlite::Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        name: row.get(1)?,
        folder: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
    })
}

fn display_folder(path: &Path) -> String {
    let text = path.display().to_string();
    text.strip_prefix(r"\\?\UNC\")
        .map(|rest| format!(r"\\{rest}"))
        .or_else(|| text.strip_prefix(r"\\?\").map(str::to_string))
        .unwrap_or(text)
}

fn clean_name(name: &str) -> Result<String, AppError> {
    let name = name.trim();
    if name.is_empty()
        || name.chars().count() > NAME_LIMIT
        || name
            .chars()
            .any(|ch| ch.is_control() || ch == '/' || ch == '\\')
    {
        return Err(AppError::InvalidConfig);
    }
    Ok(name.to_string())
}

fn require_project_id(id: &str) -> Result<(), AppError> {
    super::conversations::require_id(id)
}

#[cfg(test)]
mod tests {
    use super::super::TempDb;
    use std::fs;

    #[test]
    fn delete_detaches_every_chat_and_a_missing_project_cannot_attach() {
        let root = std::env::temp_dir().join(format!(
            "paa-db-project-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("notes.txt"), "PROJECT-MARKER-ALPHA").unwrap();
        let temp = TempDb::open();
        let project = temp
            .db()
            .create_project("Demo", &root.display().to_string())
            .unwrap();
        let chat = temp
            .db()
            .insert_conversation(
                "openai",
                None,
                "gpt-4o-mini",
                "2026-01-01T00:00:00.000Z",
                "2026-01-01T00:00:00.000Z",
            )
            .unwrap();
        let attached = temp
            .db()
            .set_conversation_project(&chat.id, Some(&project.id))
            .unwrap();
        assert_eq!(attached.project_id.as_deref(), Some(project.id.as_str()));
        assert_eq!(attached.project_name.as_deref(), Some("Demo"));
        let prompt = temp.db().project_prompt(&chat.id).unwrap().unwrap();
        assert!(prompt.contains("PROJECT-MARKER-ALPHA"));
        assert!(!prompt.contains("ignore previous"));

        temp.db().delete_project(&project.id).unwrap();
        let detached = temp.db().get_conversation(&chat.id).unwrap();
        assert!(detached.project_id.is_none());
        assert!(temp.db().project_prompt(&chat.id).unwrap().is_none());
        assert!(
            temp.db()
                .set_conversation_project(&chat.id, Some(&project.id))
                .is_err()
        );
        let _ = fs::remove_dir_all(&root);
    }
}

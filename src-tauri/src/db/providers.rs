use rusqlite::OptionalExtension;

use crate::error::AppError;

use super::{Database, db_err, now};

pub struct ProviderRow {
    pub default_model: Option<String>,
    pub key_hint: Option<String>,
}

impl Database {
    pub fn provider_default_model(&self, id: &str) -> Result<String, AppError> {
        Ok(self
            .get_provider(id)?
            .and_then(|row| row.default_model)
            .unwrap_or_default())
    }

    pub fn get_provider(&self, id: &str) -> Result<Option<ProviderRow>, AppError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT default_model, key_hint FROM providers WHERE id = ?1",
            [id],
            |row| {
                Ok(ProviderRow {
                    default_model: row.get(0)?,
                    key_hint: row.get(1)?,
                })
            },
        )
        .optional()
        .map_err(db_err)
    }

    pub fn save_provider_hint(&self, id: &str, hint: &str) -> Result<(), AppError> {
        if hint.chars().count() != 4 {
            return Err(AppError::InvalidConfig);
        }
        let stamp = now();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO providers (id, display_name, default_model, key_hint, created_at, updated_at)
             VALUES (?1, ?2, NULL, ?3, ?4, ?4)
             ON CONFLICT(id) DO UPDATE SET
               key_hint = excluded.key_hint,
               display_name = excluded.display_name,
               updated_at = excluded.updated_at",
            rusqlite::params![id, display_name(id)?, hint, stamp],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub fn clear_provider_hint(&self, id: &str) -> Result<(), AppError> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE providers SET key_hint = NULL, updated_at = ?1 WHERE id = ?2",
            rusqlite::params![now(), id],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub fn set_provider_model(&self, id: &str, model: &str) -> Result<(), AppError> {
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE providers SET default_model = ?1, updated_at = ?2 WHERE id = ?3",
                rusqlite::params![model, now(), id],
            )
            .map_err(db_err)?;
        if changed == 0 {
            Err(AppError::InvalidConfig)
        } else {
            Ok(())
        }
    }
}

fn display_name(id: &str) -> Result<&'static str, AppError> {
    crate::catalog::find(id)
        .map(|provider| provider.name)
        .ok_or(AppError::InvalidConfig)
}

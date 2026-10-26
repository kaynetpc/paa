#[cfg(test)]
use std::collections::HashMap;
use std::sync::Arc;
#[cfg(test)]
use std::sync::Mutex;

use zeroize::{Zeroize, Zeroizing};

use crate::error::AppError;
use crate::security;

pub const SERVICE: &str = "paa";
pub const OPENAI_ACCOUNT: &str = "provider:openai";

pub trait SecretStore: Send + Sync {
    fn set(&self, account: &str, secret: &str) -> Result<(), AppError>;
    fn get(&self, account: &str) -> Result<Option<Zeroizing<String>>, AppError>;
    fn delete(&self, account: &str) -> Result<(), AppError>;
}

pub struct Secrets {
    store: Arc<dyn SecretStore>,
}

impl Secrets {
    pub fn production() -> Self {
        Self {
            store: Arc::new(WindowsStore),
        }
    }

    pub fn store(&self) -> &dyn SecretStore {
        self.store.as_ref()
    }

    pub fn shared(&self) -> Arc<dyn SecretStore> {
        Arc::clone(&self.store)
    }
}

struct WindowsStore;

impl SecretStore for WindowsStore {
    fn set(&self, account: &str, secret: &str) -> Result<(), AppError> {
        let target = target_name(account);
        write_secret(&target, account, secret)?;
        match read_secret(&target)? {
            Some(stored) if stored.as_str() == secret => Ok(()),
            Some(_) => {
                let _ = delete_secret(&target);
                security::record("credential store read back a different value");
                Err(AppError::Unexpected)
            }
            None => {
                security::record("credential store write was not readable");
                Err(AppError::Unexpected)
            }
        }
    }

    fn get(&self, account: &str) -> Result<Option<Zeroizing<String>>, AppError> {
        if let Some(secret) = read_secret(&target_name(account))? {
            return Ok(Some(secret));
        }
        read_secret(&legacy_target_name(account))
    }

    fn delete(&self, account: &str) -> Result<(), AppError> {
        delete_secret(&target_name(account))?;
        delete_secret(&legacy_target_name(account))
    }
}

fn target_name(account: &str) -> String {
    format!("{SERVICE}/{account}")
}

fn legacy_target_name(account: &str) -> String {
    format!("{account}.{SERVICE}")
}

fn write_secret(target: &str, account: &str, secret: &str) -> Result<(), AppError> {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::Security::Credentials::{
        CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredWriteW,
    };

    let mut target_wide = wide(target);
    let mut account_wide = wide(account);
    let mut comment = wide("paa");
    let mut blob = secret.as_bytes().to_vec();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        TargetName: windows::core::PWSTR(target_wide.as_mut_ptr()),
        Comment: windows::core::PWSTR(comment.as_mut_ptr()),
        LastWritten: FILETIME::default(),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        UserName: windows::core::PWSTR(account_wide.as_mut_ptr()),
        ..CREDENTIALW::default()
    };
    let result = unsafe { CredWriteW(&credential, 0) };
    blob.zeroize();
    target_wide.zeroize();
    account_wide.zeroize();
    comment.zeroize();
    result.map_err(|error| cred_err("write", error))
}

fn read_secret(target: &str) -> Result<Option<Zeroizing<String>>, AppError> {
    use windows::Win32::Security::Credentials::{CRED_TYPE_GENERIC, CredFree, CredReadW};

    let mut target_wide = wide(target);
    let mut credential = std::ptr::null_mut();
    let result = unsafe {
        CredReadW(
            windows::core::PCWSTR(target_wide.as_ptr()),
            CRED_TYPE_GENERIC,
            Some(0),
            &mut credential,
        )
    };
    target_wide.zeroize();
    let credential = match result {
        Ok(()) => credential,
        Err(error) if is_missing(&error) => return Ok(None),
        Err(error) => return Err(cred_err("read", error)),
    };
    if credential.is_null() {
        return Ok(None);
    }
    let secret = unsafe {
        let header = &*credential;
        let bytes =
            std::slice::from_raw_parts(header.CredentialBlob, header.CredentialBlobSize as usize);
        let secret = String::from_utf8_lossy(bytes).into_owned();
        CredFree(credential.cast());
        secret
    };
    Ok(Some(Zeroizing::new(secret)))
}

fn delete_secret(target: &str) -> Result<(), AppError> {
    use windows::Win32::Security::Credentials::{CRED_TYPE_GENERIC, CredDeleteW};

    let mut target_wide = wide(target);
    let result = unsafe {
        CredDeleteW(
            windows::core::PCWSTR(target_wide.as_ptr()),
            CRED_TYPE_GENERIC,
            Some(0),
        )
    };
    target_wide.zeroize();
    match result {
        Ok(()) => Ok(()),
        Err(error) if is_missing(&error) => Ok(()),
        Err(error) => Err(cred_err("delete", error)),
    }
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

fn is_missing(error: &windows::core::Error) -> bool {
    let code = error.code().0 as u32;
    code == 0x8007_0490 || code == 1168
}

fn cred_err(action: &str, error: windows::core::Error) -> AppError {
    security::record(&format!(
        "credential store {action} failed ({})",
        error.code().0
    ));
    AppError::Unexpected
}

#[cfg(test)]
mod tests {
    use super::{SecretStore, WindowsStore};

    #[test]
    fn windows_credential_round_trip() {
        let store = WindowsStore;
        let account = format!("provider:test-{}", uuid::Uuid::new_v4());
        let fixture = "sk-test-fixture-key-9f3a";
        store.set(&account, fixture).expect("write credential");
        let stored = store
            .get(&account)
            .expect("read credential")
            .expect("credential present");
        assert_eq!(stored.as_str(), fixture);
        store.delete(&account).expect("delete credential");
        assert!(store.get(&account).expect("read after delete").is_none());
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore {
    values: Mutex<HashMap<String, String>>,
}

#[cfg(test)]
impl SecretStore for MemoryStore {
    fn set(&self, account: &str, secret: &str) -> Result<(), AppError> {
        self.values
            .lock()
            .map_err(|_| AppError::Unexpected)?
            .insert(account.to_string(), secret.to_string());
        Ok(())
    }

    fn get(&self, account: &str) -> Result<Option<Zeroizing<String>>, AppError> {
        Ok(self
            .values
            .lock()
            .map_err(|_| AppError::Unexpected)?
            .get(account)
            .cloned()
            .map(Zeroizing::new))
    }

    fn delete(&self, account: &str) -> Result<(), AppError> {
        if let Some(mut secret) = self
            .values
            .lock()
            .map_err(|_| AppError::Unexpected)?
            .remove(account)
        {
            secret.zeroize();
        }
        Ok(())
    }
}

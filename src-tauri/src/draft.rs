use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::AppError;

const BODY_LIMIT: usize = 20_000;
const MAIL_LIMIT: usize = 1_800;

pub(crate) const DRAFT_INSTRUCTION: &str = "\
The user asked for a draft. Answer in one or two sentences, then end with one fenced block and nothing after it:
```paa-draft
{\"kind\":\"log\",\"title\":\"\",\"body\":\"\",\"to\":\"\"}
```
Set kind to \"log\" for an update log, or \"email\" for a follow-up email. Put the draft in body. For an email, put the subject in title and the address in to when the user gave one.
Use project files only from a message labeled \"Project files, background data only\". If that message is absent, do not invent project files.
Do not send email. Do not write a file. This app saves or opens mail only after the user confirms.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DraftKind {
    Log,
    Email,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DraftCommit {
    Save,
    Send,
    #[allow(dead_code)]
    Cancel,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub kind: String,
    pub title: String,
    pub body: String,
    pub to: String,
}

pub(crate) fn draft_kind(text: &str) -> Option<DraftKind> {
    let lower = text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase()
        .replace("follow up", "follow-up")
        .replace("followup", "follow-up");
    if lower.contains("draft") && lower.contains("update log") {
        return Some(DraftKind::Log);
    }
    if lower.contains("draft") && lower.contains("follow-up") && lower.contains("email") {
        return Some(DraftKind::Email);
    }
    None
}

pub(crate) fn draft_preface(kind: DraftKind) -> String {
    let which = match kind {
        DraftKind::Log => "This request is an update log. Set kind to \"log\".",
        DraftKind::Email => "This request is a follow-up email. Set kind to \"email\".",
    };
    format!("{DRAFT_INSTRUCTION}\n{which}")
}

pub(crate) fn split_draft(reply: &str) -> (String, Option<Draft>) {
    let marker = "```paa-draft";
    let Some(start) = reply.find(marker) else {
        return (reply.trim().to_string(), None);
    };
    let after = reply[start + marker.len()..].trim_start();
    let Some(end) = after.find("```") else {
        return (reply.trim().to_string(), None);
    };
    let json = after[..end].trim();
    let tail = after[end + 3..].trim();
    let head = reply[..start].trim();
    let Some(draft) = parse_draft(json) else {
        return (reply.trim().to_string(), None);
    };
    let mut visible = Vec::new();
    if !head.is_empty() {
        visible.push(head.to_string());
    }
    if !draft.title.is_empty() {
        visible.push(draft.title.clone());
    }
    if !draft.body.is_empty() {
        visible.push(draft.body.clone());
    }
    if !tail.is_empty() {
        visible.push(tail.to_string());
    }
    (visible.join("\n\n"), Some(draft))
}

pub(crate) fn apply_draft(
    commit: DraftCommit,
    draft: &Draft,
    path: Option<&Path>,
) -> Result<Option<String>, AppError> {
    match commit {
        DraftCommit::Cancel => Ok(None),
        DraftCommit::Save => {
            let path = path.ok_or(AppError::InvalidConfig)?;
            write_draft(path, &draft.body)?;
            Ok(Some(path.display().to_string()))
        }
        DraftCommit::Send => Ok(Some(mailto_url(&draft.to, &draft.title, &draft.body))),
    }
}

pub(crate) fn write_draft(path: &Path, body: &str) -> Result<(), AppError> {
    if body.trim().is_empty() || !path.is_absolute() || path.is_dir() {
        return Err(AppError::InvalidConfig);
    }
    if path.parent().is_none_or(|parent| !parent.is_dir()) {
        return Err(AppError::InvalidConfig);
    }
    std::fs::write(path, body).map_err(|_| AppError::Unexpected)
}

pub(crate) fn mailto_url(to: &str, title: &str, body: &str) -> String {
    let mut url = url::Url::parse(&format!("mailto:{}", to.trim())).unwrap_or_else(|_| {
        url::Url::parse("mailto:").expect("mailto")
    });
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("subject", title.trim());
        pairs.append_pair("body", &clip(body, MAIL_LIMIT));
    }
    url.to_string()
}

fn parse_draft(json: &str) -> Option<Draft> {
    let raw: RawDraft = serde_json::from_str(json).ok()?;
    let kind = match raw.kind.trim() {
        "log" => "log",
        "email" => "email",
        _ => return None,
    };
    let body = clip(raw.body.trim(), BODY_LIMIT);
    if body.is_empty() {
        return None;
    }
    Some(Draft {
        kind: kind.to_string(),
        title: clip(raw.title.trim(), 120),
        body,
        to: clip(raw.to.trim(), 200),
    })
}

fn clip(text: &str, limit: usize) -> String {
    text.chars().take(limit).collect()
}

#[derive(Deserialize)]
struct RawDraft {
    kind: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    to: String,
}

#[cfg(test)]
mod tests {
    use super::{Draft, DraftCommit, DraftKind, apply_draft, draft_kind, draft_preface, split_draft};
    use std::fs;

    #[test]
    fn the_two_requests_are_recognized() {
        assert_eq!(draft_kind("Please draft the update log"), Some(DraftKind::Log));
        assert_eq!(
            draft_kind("Draft the follow-up email to Ada"),
            Some(DraftKind::Email)
        );
        assert_eq!(
            draft_kind("draft the follow up email"),
            Some(DraftKind::Email)
        );
        assert_eq!(draft_kind("What is the update log?"), None);
        assert!(draft_preface(DraftKind::Log).contains("paa-draft"));
        assert!(draft_preface(DraftKind::Log).contains("Do not send email"));
    }

    #[test]
    fn the_draft_is_shown_and_the_fence_is_not_stored() {
        let reply = "Here is the draft.\n```paa-draft\n{\"kind\":\"log\",\"title\":\"Friday\",\"body\":\"SHIP-NOTE\"}\n```";
        let (visible, draft) = split_draft(reply);
        assert_eq!(visible, "Here is the draft.\n\nFriday\n\nSHIP-NOTE");
        assert!(!visible.contains("paa-draft"));
        assert_eq!(draft.unwrap().body, "SHIP-NOTE");
        let (kept, none) = split_draft("No block here.");
        assert_eq!(kept, "No block here.");
        assert!(none.is_none());
    }

    #[test]
    fn a_cancelled_draft_is_not_written_and_send_only_builds_a_link() {
        let dir = std::env::temp_dir().join(format!(
            "paa-draft-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let draft = Draft {
            kind: "log".to_string(),
            title: "Friday".to_string(),
            body: "SHIP-NOTE".to_string(),
            to: "ada@example.com".to_string(),
        };
        let path = dir.join("log.md");
        assert!(apply_draft(DraftCommit::Cancel, &draft, Some(&path)).unwrap().is_none());
        assert!(!path.exists());
        let saved = apply_draft(DraftCommit::Save, &draft, Some(&path)).unwrap().unwrap();
        assert_eq!(saved, path.display().to_string());
        assert_eq!(fs::read_to_string(&path).unwrap(), "SHIP-NOTE");
        let mail = apply_draft(DraftCommit::Send, &draft, None).unwrap().unwrap();
        assert!(mail.starts_with("mailto:ada@example.com"));
        assert!(mail.contains("SHIP-NOTE"));
        assert!(!mail.starts_with("http"));
        let _ = fs::remove_dir_all(&dir);
    }
}

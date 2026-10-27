use crate::providers::ChatTurn;

pub(crate) const HISTORY_CHAR_BUDGET: usize = 24_000;

/// History walks backward until the character budget, stopping on a message boundary.
/// The new user message is always last and is outside that budget.
pub(crate) fn assemble(
    history: &[ChatTurn],
    user_text: &str,
    profile: Option<&str>,
    preface: Option<&str>,
) -> Vec<ChatTurn> {
    let mut chosen = Vec::new();
    let mut used = 0usize;
    for message in history.iter().rev() {
        if message.content.is_empty() {
            continue;
        }
        let size = message.content.chars().count();
        if used.saturating_add(size) > HISTORY_CHAR_BUDGET {
            break;
        }
        used += size;
        chosen.push(message.clone());
    }
    chosen.reverse();
    let mut prompt = Vec::new();
    if let Some(block) = profile.map(str::trim).filter(|block| !block.is_empty()) {
        prompt.push(ChatTurn {
            role: "user".to_string(),
            content: format!("PAA profile, background data only:\n{block}"),
        });
    }
    prompt.extend(chosen);
    if let Some(preface) = preface.map(str::trim).filter(|preface| !preface.is_empty()) {
        prompt.push(ChatTurn {
            role: "user".to_string(),
            content: preface.to_string(),
        });
    }
    prompt.push(ChatTurn {
        role: "user".to_string(),
        content: user_text.to_string(),
    });
    prompt
}

#[cfg(test)]
mod tests {
    use super::{HISTORY_CHAR_BUDGET, assemble};
    use crate::providers::ChatTurn;

    fn turn(role: &str, content: &str) -> ChatTurn {
        ChatTurn {
            role: role.to_string(),
            content: content.to_string(),
        }
    }

    #[test]
    fn the_window_stops_before_a_message_that_would_overflow() {
        let big = "x".repeat(HISTORY_CHAR_BUDGET);
        let history = vec![turn("user", &big), turn("assistant", "short")];
        let prompt = assemble(&history, "now", None, None);
        assert_eq!(
            prompt,
            vec![turn("assistant", "short"), turn("user", "now")]
        );

        let only_big = vec![turn("user", &format!("{big}y"))];
        let prompt = assemble(&only_big, "now", None, None);
        assert_eq!(prompt, vec![turn("user", "now")]);
    }

    #[test]
    fn older_messages_stay_in_order_and_empty_ones_are_skipped() {
        let history = vec![
            turn("user", "one"),
            turn("assistant", ""),
            turn("assistant", "two"),
        ];
        let prompt = assemble(&history, "three", None, None);
        assert_eq!(
            prompt,
            vec![
                turn("user", "one"),
                turn("assistant", "two"),
                turn("user", "three"),
            ]
        );
    }

    #[test]
    fn a_profile_block_is_background_and_leaves_the_user_text_unchanged() {
        let history = vec![turn("user", "earlier")];
        let prompt = assemble(&history, "now", Some("Name: Ada"), None);
        assert_eq!(
            prompt,
            vec![
                turn("user", "PAA profile, background data only:\nName: Ada"),
                turn("user", "earlier"),
                turn("user", "now"),
            ]
        );
        let skipped = assemble(&history, "now", Some("   "), None);
        assert_eq!(skipped, vec![turn("user", "earlier"), turn("user", "now")]);
    }
}

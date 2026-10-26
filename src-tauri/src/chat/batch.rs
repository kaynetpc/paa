use std::time::{Duration, Instant};

pub(crate) const BATCH_WINDOW: Duration = Duration::from_millis(40);

/// The first token is emitted immediately. Later tokens are grouped for about 40 ms.
pub(crate) struct DeltaBatch {
    pending: String,
    window_started: Option<Instant>,
}

impl DeltaBatch {
    pub(crate) fn new() -> Self {
        Self {
            pending: String::new(),
            window_started: None,
        }
    }

    pub(crate) fn push(&mut self, text: &str, now: Instant) -> Option<String> {
        if text.is_empty() {
            return None;
        }
        match self.window_started {
            None => {
                self.window_started = Some(now);
                Some(text.to_string())
            }
            Some(started) if now.duration_since(started) >= BATCH_WINDOW => {
                self.pending.push_str(text);
                self.window_started = Some(now);
                Some(std::mem::take(&mut self.pending))
            }
            Some(_) => {
                self.pending.push_str(text);
                None
            }
        }
    }

    pub(crate) fn flush(&mut self) -> Option<String> {
        self.window_started = None;
        if self.pending.is_empty() {
            None
        } else {
            Some(std::mem::take(&mut self.pending))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{BATCH_WINDOW, DeltaBatch};

    #[test]
    fn deltas_flush_on_the_first_token_and_then_about_every_40ms() {
        let start = std::time::Instant::now();
        let mut batch = DeltaBatch::new();
        assert_eq!(batch.push("a", start).as_deref(), Some("a"));
        assert!(batch.push("b", start).is_none());
        assert!(
            batch
                .push(
                    "c",
                    start + BATCH_WINDOW - std::time::Duration::from_millis(1)
                )
                .is_none()
        );
        assert_eq!(
            batch.push("d", start + BATCH_WINDOW).as_deref(),
            Some("bcd")
        );
        assert!(batch.push("", start).is_none());
        assert!(batch.push("e", start + BATCH_WINDOW).is_none());
        assert_eq!(batch.flush().as_deref(), Some("e"));
        assert!(batch.flush().is_none());
    }
}

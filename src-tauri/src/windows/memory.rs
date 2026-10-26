use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Process-local shell geometry. Phase 2 replaces this with settings.
pub struct ShellMemory {
    bubble: Mutex<Point>,
    panel_gate: Mutex<()>,
    quitting: AtomicBool,
}

impl Default for ShellMemory {
    fn default() -> Self {
        Self {
            bubble: Mutex::new(Point { x: 0.0, y: 0.0 }),
            panel_gate: Mutex::new(()),
            quitting: AtomicBool::new(false),
        }
    }
}

impl ShellMemory {
    pub fn bubble(&self) -> Point {
        *self.bubble.lock().expect("bubble position")
    }

    pub fn set_bubble(&self, point: Point) {
        *self.bubble.lock().expect("bubble position") = point;
    }

    pub fn lock_panel_creation(&self) -> std::sync::MutexGuard<'_, ()> {
        self.panel_gate.lock().expect("panel creation")
    }

    pub fn set_quitting(&self) {
        self.quitting.store(true, Ordering::SeqCst);
    }

    pub fn is_quitting(&self) -> bool {
        self.quitting.load(Ordering::SeqCst)
    }
}

#[cfg(test)]
mod tests {
    use super::{Point, ShellMemory};

    #[test]
    fn bubble_position_stays_in_memory() {
        let memory = ShellMemory::default();
        let point = Point { x: 12.0, y: 40.0 };
        memory.set_bubble(point);
        assert_eq!(memory.bubble(), point);
        assert!(!memory.is_quitting());
        memory.set_quitting();
        assert!(memory.is_quitting());
    }
}

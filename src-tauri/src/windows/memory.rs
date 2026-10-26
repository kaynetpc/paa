use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Live shell geometry. Bubble position and panel size are also stored in settings.
pub struct ShellMemory {
    bubble: Mutex<Point>,
    panel_size: Mutex<Option<(f64, f64)>>,
    panel_gate: Mutex<()>,
    quitting: AtomicBool,
}

impl Default for ShellMemory {
    fn default() -> Self {
        Self {
            bubble: Mutex::new(Point { x: 0.0, y: 0.0 }),
            panel_size: Mutex::new(None),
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

    pub fn remember_panel_size(&self, width: f64, height: f64) -> bool {
        let next = (width.round(), height.round());
        let mut slot = self.panel_size.lock().expect("panel size");
        if *slot == Some(next) {
            return false;
        }
        *slot = Some(next);
        true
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

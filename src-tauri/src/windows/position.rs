use super::memory::Point;

pub const BUBBLE_SIZE: f64 = 56.0;
pub const PANEL_WIDTH: f64 = 380.0;
pub const PANEL_HEIGHT: f64 = 560.0;

const MARGIN: f64 = 16.0;
const GAP: f64 = 12.0;

pub fn bubble_origin(
    work_x: i32,
    work_y: i32,
    work_width: u32,
    work_height: u32,
    scale: f64,
) -> Point {
    let scale = if scale > 0.0 { scale } else { 1.0 };
    let width = f64::from(work_width) / scale;
    let height = f64::from(work_height) / scale;
    Point {
        x: f64::from(work_x) / scale + width - BUBBLE_SIZE - MARGIN,
        y: f64::from(work_y) / scale + height - BUBBLE_SIZE - MARGIN,
    }
}

pub fn panel_origin(bubble: Point, work: Point, work_width: f64, work_height: f64) -> Point {
    let mut x = bubble.x - PANEL_WIDTH - GAP;
    let mut y = bubble.y + BUBBLE_SIZE - PANEL_HEIGHT;
    let max_x = work.x + work_width - PANEL_WIDTH;
    let max_y = work.y + work_height - PANEL_HEIGHT;
    x = x.clamp(work.x, max_x.max(work.x));
    y = y.clamp(work.y, max_y.max(work.y));
    Point { x, y }
}

#[cfg(test)]
mod tests {
    use super::{BUBBLE_SIZE, PANEL_HEIGHT, PANEL_WIDTH, bubble_origin, panel_origin};
    use crate::windows::memory::Point;

    #[test]
    fn bubble_sits_inside_the_work_area() {
        let origin = bubble_origin(0, 0, 1920, 1080, 1.0);
        assert_eq!(
            origin,
            Point {
                x: 1848.0,
                y: 1008.0
            }
        );
        assert!(origin.x + BUBBLE_SIZE <= 1920.0);
        assert!(origin.y + BUBBLE_SIZE <= 1080.0);
    }

    #[test]
    fn bubble_origin_uses_logical_pixels() {
        let origin = bubble_origin(0, 0, 3840, 2160, 2.0);
        assert_eq!(
            origin,
            Point {
                x: 1848.0,
                y: 1008.0
            }
        );
    }

    #[test]
    fn panel_opens_beside_the_bubble() {
        let bubble = Point {
            x: 1848.0,
            y: 1008.0,
        };
        let origin = panel_origin(bubble, Point { x: 0.0, y: 0.0 }, 1920.0, 1080.0);
        assert_eq!(
            origin,
            Point {
                x: 1848.0 - PANEL_WIDTH - 12.0,
                y: 1008.0 + BUBBLE_SIZE - PANEL_HEIGHT,
            }
        );
    }

    #[test]
    fn panel_stays_inside_a_tight_work_area() {
        let origin = panel_origin(
            Point { x: 10.0, y: 10.0 },
            Point { x: 0.0, y: 0.0 },
            1920.0,
            1080.0,
        );
        assert_eq!(origin, Point { x: 0.0, y: 0.0 });
    }
}

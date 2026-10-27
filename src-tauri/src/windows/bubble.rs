use tauri::{
    AppHandle, LogicalPosition, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

use super::BUBBLE_LABEL;
use super::memory::{Point, ShellMemory};
use super::position::{BUBBLE_SIZE, bubble_origin};

pub fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, BUBBLE_LABEL, WebviewUrl::App("index.html".into()))
        .title("PAA")
        .inner_size(BUBBLE_SIZE, BUBBLE_SIZE)
        .min_inner_size(BUBBLE_SIZE, BUBBLE_SIZE)
        .max_inner_size(BUBBLE_SIZE, BUBBLE_SIZE)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .devtools(cfg!(debug_assertions))
        .build()?;

    let origin = default_origin(&window);
    remember(app, origin);
    let tracked = window.clone();
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(position) => {
            let scale = tracked.scale_factor().unwrap_or(1.0);
            let logical = position.to_logical::<f64>(scale);
            remember(
                &handle,
                Point {
                    x: logical.x,
                    y: logical.y,
                },
            );
        }
        WindowEvent::CloseRequested { api, .. } if !handle.state::<ShellMemory>().is_quitting() => {
            api.prevent_close();
        }
        _ => {}
    });

    window.set_position(LogicalPosition::new(origin.x, origin.y))?;
    window.set_size(tauri::LogicalSize::new(BUBBLE_SIZE, BUBBLE_SIZE))?;
    window.show()?;
    window.set_skip_taskbar(true)?;
    Ok(window)
}

fn default_origin(window: &WebviewWindow) -> Point {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return Point { x: 24.0, y: 24.0 };
    };
    let area = monitor.work_area();
    bubble_origin(
        area.position.x,
        area.position.y,
        area.size.width,
        area.size.height,
        monitor.scale_factor(),
    )
}

fn remember(app: &AppHandle, point: Point) {
    let memory = app.state::<ShellMemory>();
    let previous = memory.bubble();
    memory.set_bubble(point);
    if (previous.x - point.x).abs() < 1.0 && (previous.y - point.y).abs() < 1.0 {
        return;
    }
    let Some(db) = app.state::<crate::db::DbGate>().try_get() else {
        return;
    };
    if db.set_bubble_position(point.x, point.y).is_err() {
        eprintln!("failed to save the bubble position");
    }
}

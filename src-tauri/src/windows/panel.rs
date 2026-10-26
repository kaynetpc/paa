use tauri::{
    AppHandle, LogicalPosition, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

use super::memory::{Point, ShellMemory};
use super::position::{PANEL_HEIGHT, PANEL_WIDTH, panel_origin};
use super::{BUBBLE_LABEL, PANEL_LABEL};

pub fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, PANEL_LABEL, WebviewUrl::App("index.html".into()))
        .title("PAA")
        .inner_size(PANEL_WIDTH, PANEL_HEIGHT)
        .resizable(true)
        .minimizable(true)
        .visible(false)
        .build()?;

    let tracked = window.clone();
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            if handle.state::<ShellMemory>().is_quitting() {
                return;
            }
            api.prevent_close();
            let _ = tracked.hide();
        }
        WindowEvent::Resized(_) => {
            if handle.state::<ShellMemory>().is_quitting() {
                return;
            }
            if tracked.is_minimized().unwrap_or(false) {
                let _ = tracked.unminimize();
                let _ = tracked.hide();
            }
        }
        _ => {}
    });

    if let Some(origin) = panel_position(app) {
        window.set_position(LogicalPosition::new(origin.x, origin.y))?;
    }
    window.show()?;
    window.set_focus()?;
    Ok(window)
}

fn panel_position(app: &AppHandle) -> Option<Point> {
    let bubble = app.get_webview_window(BUBBLE_LABEL)?;
    let monitor = bubble
        .current_monitor()
        .ok()
        .flatten()
        .or(bubble.primary_monitor().ok().flatten())?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    Some(panel_origin(
        app.state::<ShellMemory>().bubble(),
        Point {
            x: f64::from(area.position.x) / scale,
            y: f64::from(area.position.y) / scale,
        },
        f64::from(area.size.width) / scale,
        f64::from(area.size.height) / scale,
    ))
}

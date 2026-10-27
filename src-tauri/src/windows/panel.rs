use tauri::{
    AppHandle, LogicalPosition, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

use super::memory::{Point, ShellMemory};
use super::position::{PANEL_HEIGHT, PANEL_WIDTH, panel_origin};
use super::{BUBBLE_LABEL, PANEL_LABEL};

pub fn create(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let (width, height) = saved_size(app);
    let window = WebviewWindowBuilder::new(app, PANEL_LABEL, WebviewUrl::App("index.html".into()))
        .title("PAA")
        .inner_size(width, height)
        .resizable(true)
        .minimizable(true)
        .visible(false)
        .devtools(cfg!(debug_assertions))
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
        WindowEvent::Resized(size) => {
            if handle.state::<ShellMemory>().is_quitting() {
                return;
            }
            if tracked.is_minimized().unwrap_or(false) {
                let _ = tracked.unminimize();
                let _ = tracked.hide();
                return;
            }
            if size.width == 0 || size.height == 0 {
                return;
            }
            let scale = tracked.scale_factor().unwrap_or(1.0);
            let logical = size.to_logical::<f64>(scale);
            save_size(&handle, logical.width, logical.height);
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

fn saved_size(app: &AppHandle) -> (f64, f64) {
    app.state::<crate::db::DbGate>()
        .try_get()
        .and_then(|db| db.settings().ok())
        .and_then(|settings| settings.panel_width.zip(settings.panel_height))
        .unwrap_or((PANEL_WIDTH, PANEL_HEIGHT))
}

fn save_size(app: &AppHandle, width: f64, height: f64) {
    if !(200.0..=4000.0).contains(&width) || !(200.0..=4000.0).contains(&height) {
        return;
    }
    let Some(db) = app.state::<crate::db::DbGate>().try_get() else {
        return;
    };
    if !app
        .state::<ShellMemory>()
        .remember_panel_size(width, height)
    {
        return;
    }
    if db.set_panel_size(width, height).is_err() {
        eprintln!("failed to save the panel size");
    }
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

mod bubble;
mod memory;
mod panel;
mod position;
mod shortcuts;
mod tray;

use tauri::{AppHandle, LogicalPosition, Manager};

use memory::Point;

pub use memory::ShellMemory;
pub use shortcuts::plugin as shortcut_plugin;

const BUBBLE_LABEL: &str = "bubble";
const PANEL_LABEL: &str = "panel";

pub fn start(app: &AppHandle) -> tauri::Result<()> {
    if let Ok(root) = app.path().data_dir() {
        crate::security::set_log_file(root.join("PAA").join("logs").join("paa.log"));
    }
    let started = std::time::Instant::now();
    bubble::create(app)?;
    crate::security::record(&format!(
        "bubble visible in {}ms",
        started.elapsed().as_millis()
    ));
    tray::create(app)?;
    Ok(())
}

pub fn summon(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(BUBBLE_LABEL) {
        let _ = window.show();
    }
    open_panel(app);
}

pub fn focus_running(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(BUBBLE_LABEL) {
        let _ = window.show();
    }
    if let Some(panel) = app.get_webview_window(PANEL_LABEL)
        && panel.is_visible().unwrap_or(false)
    {
        let _ = panel.unminimize();
        let _ = panel.show();
        let _ = panel.set_focus();
        return;
    }
    if let Some(window) = app.get_webview_window(BUBBLE_LABEL) {
        let _ = window.set_focus();
    }
}

pub fn open_panel(app: &AppHandle) {
    let started = std::time::Instant::now();
    if show_panel(app) {
        crate::security::record(&format!(
            "panel shown in {}ms",
            started.elapsed().as_millis()
        ));
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let memory = app.state::<ShellMemory>();
        let _gate = memory.lock_panel_creation();
        if show_panel(&app) {
            crate::security::record(&format!(
                "panel shown in {}ms",
                started.elapsed().as_millis()
            ));
            return;
        }
        match panel::create(&app) {
            Ok(_) => crate::security::record(&format!(
                "panel shown in {}ms",
                started.elapsed().as_millis()
            )),
            Err(error) => eprintln!("failed to open the panel: {error}"),
        }
    });
}

pub fn hide_panel(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(PANEL_LABEL) {
        let _ = panel.hide();
    }
}

pub fn restore_settings(app: &AppHandle, settings: &crate::db::Settings) {
    if let (Some(x), Some(y)) = (settings.bubble_x, settings.bubble_y)
        && let Some(window) = app.get_webview_window(BUBBLE_LABEL)
    {
        app.state::<ShellMemory>().set_bubble(Point { x, y });
        let _ = window.set_position(LogicalPosition::new(x, y));
    }
    if let Some((width, height)) = settings.panel_width.zip(settings.panel_height)
        && let Some(panel) = app.get_webview_window(PANEL_LABEL)
    {
        let _ = panel.set_size(tauri::LogicalSize::new(width, height));
    }
    shortcuts::apply_saved(app, &settings.shortcut);
}

pub fn quit(app: &AppHandle) {
    app.state::<ShellMemory>().set_quitting();
    app.exit(0);
}

fn show_panel(app: &AppHandle) -> bool {
    let Some(panel) = app.get_webview_window(PANEL_LABEL) else {
        return false;
    };
    let _ = panel.unminimize();
    let _ = panel.show();
    let _ = panel.set_focus();
    true
}

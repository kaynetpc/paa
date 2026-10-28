use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::AppError;

/// The only phrase the listener accepts. Change this string to rename it later.
pub const WAKE_PHRASE: &str = "Hey PAA";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WakePhase {
    Off,
    Waiting,
    Hearing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WakeEvent {
    Enable,
    Disable,
    Phrase,
    UtteranceDone,
}

pub fn matches_phrase(heard: &str, phrase: &str) -> bool {
    let heard = normalize(heard);
    let phrase = normalize(phrase);
    !phrase.is_empty() && heard.contains(&phrase)
}

pub fn step(phase: WakePhase, event: WakeEvent) -> WakePhase {
    match event {
        WakeEvent::Disable => WakePhase::Off,
        WakeEvent::Enable if phase == WakePhase::Off => WakePhase::Waiting,
        WakeEvent::Phrase if phase == WakePhase::Waiting => WakePhase::Hearing,
        WakeEvent::UtteranceDone if phase == WakePhase::Hearing => WakePhase::Waiting,
        _ => phase,
    }
}

fn normalize(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn phase_name(phase: WakePhase) -> &'static str {
    match phase {
        WakePhase::Off => "off",
        WakePhase::Waiting => "waiting",
        WakePhase::Hearing => "hearing",
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WakeStatus {
    pub phase: String,
    pub phrase: String,
    pub pending: bool,
}

enum Cmd {
    Start(Sender<Result<(), ()>>),
    Pause,
    Resume,
    Stop,
}

struct Engine {
    tx: Sender<Cmd>,
    _thread: JoinHandle<()>,
}

pub struct WakeHub {
    inner: Mutex<Hub>,
}

struct Hub {
    phase: WakePhase,
    pending: bool,
    paused: bool,
    engine: Option<Engine>,
}

impl Default for WakeHub {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Hub {
                phase: WakePhase::Off,
                pending: false,
                paused: false,
                engine: None,
            }),
        }
    }
}

impl WakeHub {
    pub fn status(&self) -> WakeStatus {
        let hub = self.inner.lock().expect("wake");
        WakeStatus {
            phase: phase_name(hub.phase).to_string(),
            phrase: WAKE_PHRASE.to_string(),
            pending: hub.pending,
        }
    }

    pub fn begin(&self) -> bool {
        let mut hub = self.inner.lock().expect("wake");
        if !hub.pending {
            return false;
        }
        hub.pending = false;
        true
    }

    pub fn set_enabled(&self, app: &AppHandle, enabled: bool) -> Result<(), AppError> {
        if enabled {
            self.start(app)
        } else {
            self.stop(app);
            Ok(())
        }
    }

    pub fn suspend(&self) {
        let mut hub = self.inner.lock().expect("wake");
        if hub.phase != WakePhase::Waiting {
            return;
        }
        hub.paused = true;
        if let Some(engine) = &hub.engine {
            let _ = engine.tx.send(Cmd::Pause);
        }
    }

    pub fn resume(&self, app: &AppHandle) {
        let mut hub = self.inner.lock().expect("wake");
        if hub.phase == WakePhase::Hearing {
            let next = step(hub.phase, WakeEvent::UtteranceDone);
            hub.phase = next;
            hub.pending = false;
            hub.paused = false;
            if let Some(engine) = &hub.engine {
                let _ = engine.tx.send(Cmd::Resume);
            }
            drop(hub);
            emit_state(app, WakePhase::Waiting, false);
            return;
        }
        if hub.phase == WakePhase::Waiting && hub.paused {
            hub.paused = false;
            if let Some(engine) = &hub.engine {
                let _ = engine.tx.send(Cmd::Resume);
            }
        }
    }

    fn start(&self, app: &AppHandle) -> Result<(), AppError> {
        let (reply_tx, reply_rx) = mpsc::channel();
        {
            let mut hub = self.inner.lock().expect("wake");
            if step(hub.phase, WakeEvent::Enable) != WakePhase::Waiting
                || hub.phase != WakePhase::Off
            {
                return Ok(());
            }
            let engine = hub.engine.get_or_insert_with(|| spawn_engine(app.clone()));
            engine
                .tx
                .send(Cmd::Start(reply_tx))
                .map_err(|_| AppError::WakeUnavailable)?;
            hub.phase = WakePhase::Waiting;
        }
        let started = reply_rx
            .recv_timeout(Duration::from_secs(20))
            .map_err(|_| AppError::WakeUnavailable)?;
        if started.is_err() {
            let mut hub = self.inner.lock().expect("wake");
            hub.phase = WakePhase::Off;
            hub.pending = false;
            hub.paused = false;
            let _ = app.emit("wake://failed", ());
            return Err(AppError::WakeUnavailable);
        }
        emit_state(app, WakePhase::Waiting, false);
        Ok(())
    }

    fn stop(&self, app: &AppHandle) {
        let mut hub = self.inner.lock().expect("wake");
        hub.phase = step(hub.phase, WakeEvent::Disable);
        hub.pending = false;
        hub.paused = false;
        if let Some(engine) = &hub.engine {
            let _ = engine.tx.send(Cmd::Stop);
        }
        drop(hub);
        emit_state(app, WakePhase::Off, false);
    }

    fn hear(&self, app: &AppHandle) {
        let mut hub = self.inner.lock().expect("wake");
        let next = step(hub.phase, WakeEvent::Phrase);
        if next != WakePhase::Hearing {
            return;
        }
        hub.phase = WakePhase::Hearing;
        hub.pending = true;
        hub.paused = true;
        if let Some(engine) = &hub.engine {
            let _ = engine.tx.send(Cmd::Pause);
        }
        drop(hub);
        emit_state(app, WakePhase::Hearing, true);
        let _ = app.emit("wake://heard", ());
        crate::windows::open_panel(app);
    }
}

fn emit_state(app: &AppHandle, phase: WakePhase, pending: bool) {
    let _ = app.emit(
        "wake://state",
        serde_json::json!({
            "phase": phase_name(phase),
            "phrase": WAKE_PHRASE,
            "pending": pending,
        }),
    );
}

fn spawn_engine(app: AppHandle) -> Engine {
    let (tx, rx) = mpsc::channel();
    let thread = thread::Builder::new()
        .name("paa-wake".to_string())
        .spawn(move || engine_loop(app, rx))
        .expect("wake thread");
    Engine {
        tx,
        _thread: thread,
    }
}

fn engine_loop(app: AppHandle, rx: Receiver<Cmd>) {
    let _apartment = sta_init();
    let mut session: Option<wake_os::Session> = None;
    loop {
        while let Ok(cmd) = rx.try_recv() {
            match cmd {
                Cmd::Start(reply) => {
                    wake_os::stop(&mut session);
                    match wake_os::start() {
                        Ok(next) => {
                            session = Some(next);
                            let _ = reply.send(Ok(()));
                        }
                        Err(()) => {
                            session = None;
                            let _ = reply.send(Err(()));
                        }
                    }
                }
                Cmd::Pause => wake_os::pause(&session),
                Cmd::Resume => wake_os::resume(&session),
                Cmd::Stop => wake_os::stop(&mut session),
            }
        }
        if let Some(active) = &session
            && active.take_phrase()
        {
            let hub = app.state::<WakeHub>();
            hub.hear(&app);
        }
        wake_os::pump();
        thread::sleep(Duration::from_millis(30));
    }
}

fn sta_init() -> StaGuard {
    StaGuard(wake_os::init_apartment())
}

struct StaGuard(bool);

impl Drop for StaGuard {
    fn drop(&mut self) {
        if self.0 {
            wake_os::leave_apartment();
        }
    }
}

#[cfg(windows)]
mod wake_os {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    use windows::Foundation::TypedEventHandler;
    use windows::Media::SpeechRecognition::{
        SpeechContinuousRecognitionResultGeneratedEventArgs, SpeechContinuousRecognitionSession,
        SpeechRecognitionConfidence, SpeechRecognitionConstraintProbability,
        SpeechRecognitionListConstraint, SpeechRecognitionResultStatus, SpeechRecognizer,
    };
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, MSG, PM_REMOVE, PeekMessageW, TranslateMessage,
    };
    use windows::core::HSTRING;
    use windows_collections::IIterable;

    use super::{WAKE_PHRASE, matches_phrase};

    pub struct Session {
        _recognizer: SpeechRecognizer,
        session: SpeechContinuousRecognitionSession,
        heard: Arc<AtomicBool>,
        _token: i64,
    }

    impl Session {
        pub fn take_phrase(&self) -> bool {
            self.heard.swap(false, Ordering::SeqCst)
        }
    }

    pub fn init_apartment() -> bool {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() }
    }

    pub fn leave_apartment() {
        unsafe { CoUninitialize() }
    }

    pub fn pump() {
        unsafe {
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    }

    pub fn start() -> Result<Session, ()> {
        let recognizer = SpeechRecognizer::new().map_err(|_| ())?;
        let commands = IIterable::from(vec![HSTRING::from(WAKE_PHRASE)]);
        let constraint = SpeechRecognitionListConstraint::Create(&commands).map_err(|_| ())?;
        let _ = constraint.SetProbability(SpeechRecognitionConstraintProbability::Max);
        let constraints = recognizer.Constraints().map_err(|_| ())?;
        let _ = constraints.Clear();
        constraints.Append(&constraint).map_err(|_| ())?;
        let compiled = recognizer
            .CompileConstraintsAsync()
            .map_err(|_| ())?
            .join()
            .map_err(|_| ())?;
        if compiled.Status().map_err(|_| ())? != SpeechRecognitionResultStatus::Success {
            return Err(());
        }
        let session = recognizer.ContinuousRecognitionSession().map_err(|_| ())?;
        let heard = Arc::new(AtomicBool::new(false));
        let flag = heard.clone();
        let handler = TypedEventHandler::<
            SpeechContinuousRecognitionSession,
            SpeechContinuousRecognitionResultGeneratedEventArgs,
        >::new(move |_, args| {
            let Some(args) = args.as_ref() else {
                return Ok(());
            };
            let Ok(result) = args.Result() else {
                return Ok(());
            };
            let Ok(text) = result.Text() else {
                return Ok(());
            };
            let confidence = result
                .Confidence()
                .unwrap_or(SpeechRecognitionConfidence::Rejected);
            if confidence == SpeechRecognitionConfidence::Rejected
                || confidence == SpeechRecognitionConfidence::Low
            {
                return Ok(());
            }
            if matches_phrase(&text.to_string(), WAKE_PHRASE) {
                flag.store(true, Ordering::SeqCst);
            }
            Ok(())
        });
        let token = session.ResultGenerated(&handler).map_err(|_| ())?;
        session
            .StartAsync()
            .map_err(|_| ())?
            .join()
            .map_err(|_| ())?;
        Ok(Session {
            _recognizer: recognizer,
            session,
            heard,
            _token: token,
        })
    }

    pub fn pause(session: &Option<Session>) {
        if let Some(session) = session
            && let Ok(action) = session.session.PauseAsync()
        {
            let _ = action.join();
        }
    }

    pub fn resume(session: &Option<Session>) {
        if let Some(session) = session {
            let _ = session.session.Resume();
        }
    }

    pub fn stop(session: &mut Option<Session>) {
        if let Some(session) = session.take()
            && let Ok(action) = session.session.StopAsync()
        {
            let _ = action.join();
        }
    }
}

#[cfg(not(windows))]
mod wake_os {
    pub struct Session;

    impl Session {
        pub fn take_phrase(&self) -> bool {
            false
        }
    }

    pub fn init_apartment() -> bool {
        false
    }

    pub fn leave_apartment() {}

    pub fn pump() {}

    pub fn start() -> Result<Session, ()> {
        Err(())
    }

    pub fn pause(_session: &Option<Session>) {}

    pub fn resume(_session: &Option<Session>) {}

    pub fn stop(_session: &mut Option<Session>) {}
}

#[cfg(test)]
mod tests {
    use super::{WAKE_PHRASE, WakeEvent, WakePhase, matches_phrase, step};

    #[test]
    fn the_listener_is_off_until_enabled() {
        assert_eq!(step(WakePhase::Off, WakeEvent::Phrase), WakePhase::Off);
        assert_eq!(step(WakePhase::Off, WakeEvent::Enable), WakePhase::Waiting);
        assert_eq!(step(WakePhase::Waiting, WakeEvent::Disable), WakePhase::Off);
    }

    #[test]
    fn one_phrase_starts_one_utterance_then_waits_again() {
        let waiting = step(WakePhase::Off, WakeEvent::Enable);
        let hearing = step(waiting, WakeEvent::Phrase);
        assert_eq!(hearing, WakePhase::Hearing);
        assert_eq!(step(hearing, WakeEvent::Phrase), WakePhase::Hearing);
        assert_eq!(step(hearing, WakeEvent::UtteranceDone), WakePhase::Waiting);
        assert_eq!(step(WakePhase::Hearing, WakeEvent::Disable), WakePhase::Off);
    }

    #[test]
    fn the_phrase_can_be_renamed_without_changing_the_match() {
        assert!(matches_phrase("hey paa", WAKE_PHRASE));
        assert!(matches_phrase("  Hey   PAA  ", "Hey PAA"));
        assert!(!matches_phrase("hey there", WAKE_PHRASE));
        assert!(matches_phrase("okay computer", "Okay computer"));
        assert!(!matches_phrase("hello", "Okay computer"));
    }
}

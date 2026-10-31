#[cfg(test)]
mod tests {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    enum MeetingPhase {
        Off,
        Recording,
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum MeetingEvent {
        Start,
        Stop,
    }

    fn next_phase(phase: MeetingPhase, event: MeetingEvent) -> MeetingPhase {
        match (phase, event) {
            (_, MeetingEvent::Stop) => MeetingPhase::Off,
            (MeetingPhase::Off, MeetingEvent::Start)
            | (MeetingPhase::Recording, MeetingEvent::Start) => MeetingPhase::Recording,
        }
    }

    #[test]
    fn recording_stays_off_until_the_user_starts_it() {
        assert_eq!(next_phase(MeetingPhase::Off, MeetingEvent::Stop), MeetingPhase::Off);
        assert_eq!(
            next_phase(MeetingPhase::Off, MeetingEvent::Start),
            MeetingPhase::Recording
        );
        assert_eq!(
            next_phase(MeetingPhase::Recording, MeetingEvent::Stop),
            MeetingPhase::Off
        );
    }
}

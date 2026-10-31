/// <reference types="vitest/globals" />
import { nextMeetingPhase, recordingLabel } from "./meeting";

test("recording stays off until the user starts it", () => {
  expect(nextMeetingPhase("off", "stop")).toBe("off");
  expect(recordingLabel("off")).toBeNull();
  expect(nextMeetingPhase("off", "start")).toBe("recording");
  expect(recordingLabel("recording")).toBe("Recording");
  expect(nextMeetingPhase("recording", "stop")).toBe("off");
});

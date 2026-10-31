/// <reference types="vitest/globals" />
import { nextMeetingPhase, meetingPreview, recordingLabel } from "./meeting";

test("recording stays off until the user starts it", () => {
  expect(nextMeetingPhase("off", "stop")).toBe("off");
  expect(recordingLabel("off")).toBeNull();
  expect(nextMeetingPhase("off", "start")).toBe("recording");
  expect(recordingLabel("recording")).toBe("Recording a meeting");
  expect(recordingLabel("saving")).toBe("Saving the transcript");
  expect(nextMeetingPhase("recording", "stop")).toBe("off");
});

test("a meeting note stays short until it is opened", () => {
  expect(meetingPreview("Hello there.")).toEqual({ text: "Hello there.", truncated: false });
  const long = "word ".repeat(40);
  const preview = meetingPreview(long);
  expect(preview.truncated).toBe(true);
  expect(preview.text.endsWith("…")).toBe(true);
  expect(preview.text.length).toBeLessThanOrEqual(140);
});

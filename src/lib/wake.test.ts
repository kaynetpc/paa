/// <reference types="vitest/globals" />
import { listeningLabel, nextCapture, startCapture } from "./wake";

test("the listener stays quiet until the switch is on", () => {
  expect(listeningLabel("off", "Hey PAA")).toBeNull();
  expect(listeningLabel("waiting", "Hey PAA")).toBe("Listening for Hey PAA");
  expect(listeningLabel("hearing", "Okay computer")).toBe("Listening for Okay computer");
});

test("one utterance stops after a pause, silence, or the time limit", () => {
  let step = nextCapture(startCapture(0), 0, 1_000);
  expect(step.stop).toBe(false);
  step = nextCapture(step.state, 0.05, 1_200);
  expect(step.stop).toBe(false);
  step = nextCapture(step.state, 0.01, 2_000);
  expect(step.stop).toBe(false);
  step = nextCapture(step.state, 0.01, 3_200);
  expect(step.stop).toBe(true);

  const quiet = startCapture(0);
  expect(nextCapture(quiet, 0, 3_999).stop).toBe(false);
  expect(nextCapture(quiet, 0, 4_000).stop).toBe(true);
  expect(nextCapture(startCapture(0), 0.2, 12_000).stop).toBe(true);
});

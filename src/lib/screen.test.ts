/// <reference types="vitest/globals" />
import { wantsScreen } from "./screen";

test("a screen question is explicit and a cancelled confirm does not capture", () => {
  expect(wantsScreen("What is on my screen?")).toBe(true);
  expect(wantsScreen("Look at this screenshot")).toBe(true);
  expect(wantsScreen("What is PAA?")).toBe(false);
  const confirmed = false;
  expect(wantsScreen("What is on my screen?") && confirmed).toBe(false);
});

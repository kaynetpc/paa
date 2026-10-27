/// <reference types="vitest/globals" />
import { listKey } from "./keys";

const labels = ["Claude", "Gemini", "Groq"];

test("arrows, home, and end move through a list", () => {
  expect(listKey("ArrowDown", 0, labels, "").index).toBe(1);
  expect(listKey("ArrowDown", 2, labels, "").index).toBe(2);
  expect(listKey("ArrowUp", 0, labels, "").index).toBe(0);
  expect(listKey("Home", 2, labels, "").index).toBe(0);
  expect(listKey("End", 0, labels, "").index).toBe(2);
});

test("enter chooses and escape closes without choosing", () => {
  const chosen = listKey("Enter", 1, labels, "");
  expect(chosen.choose).toBe(true);
  expect(chosen.close).toBe(true);
  const closed = listKey("Escape", 1, labels, "g");
  expect(closed.choose).toBe(false);
  expect(closed.close).toBe(true);
  expect(closed.query).toBe("");
});

test("typing jumps to the matching label", () => {
  const first = listKey("g", 0, labels, "");
  expect(first.index).toBe(1);
  expect(first.query).toBe("g");
  const next = listKey("r", 1, labels, "g");
  expect(next.index).toBe(2);
  expect(next.query).toBe("gr");
});

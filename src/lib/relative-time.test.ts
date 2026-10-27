/// <reference types="vitest/globals" />
import { relativeTime } from "./relative-time";

const now = Date.parse("2026-10-27T12:00:00.000Z");

test("relative time uses short units", () => {
  expect(relativeTime("2026-10-27T11:59:30.000Z", now)).toBe("now");
  expect(relativeTime("2026-10-27T11:58:00.000Z", now)).toBe("2min");
  expect(relativeTime("2026-10-27T06:00:00.000Z", now)).toBe("6hr");
  expect(relativeTime("2026-10-20T12:00:00.000Z", now)).toBe("7d");
  expect(relativeTime("2026-08-27T12:00:00.000Z", now)).toBe("2m");
});

/// <reference types="vitest/globals" />
import { conversationBucket, relativeTime } from "./relative-time";

const now = Date.parse("2026-10-27T12:00:00.000Z");

test("relative time uses readable units", () => {
  expect(relativeTime("2026-10-27T11:59:30.000Z", now)).toBe("Just now");
  expect(relativeTime("2026-10-27T11:58:00.000Z", now)).toBe("2 min ago");
  expect(relativeTime("2026-10-27T06:00:00.000Z", now)).toBe("6 h ago");
  expect(relativeTime("2026-10-20T12:00:00.000Z", now)).toBe(
    new Date("2026-10-20T12:00:00.000Z").toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    }),
  );
  expect(relativeTime("2026-08-27T12:00:00.000Z", now)).toBe(
    new Date("2026-08-27T12:00:00.000Z").toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    }),
  );
});

test("conversations group by local calendar day", () => {
  const localNow = new Date(2026, 9, 27, 13, 0).getTime();
  expect(conversationBucket(new Date(2026, 9, 27, 8, 0).toISOString(), localNow)).toBe("Today");
  expect(conversationBucket(new Date(2026, 9, 26, 18, 0).toISOString(), localNow)).toBe("Yesterday");
  expect(conversationBucket(new Date(2026, 9, 24, 9, 0).toISOString(), localNow)).toBe("This week");
  expect(conversationBucket(new Date(2026, 9, 1, 9, 0).toISOString(), localNow)).toBe("Earlier");
});

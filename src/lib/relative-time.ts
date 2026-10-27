export type ConversationBucket = "Today" | "Yesterday" | "This week" | "Earlier";

const BUCKETS: ConversationBucket[] = ["Today", "Yesterday", "This week", "Earlier"];

export function conversationBuckets(): ConversationBucket[] {
  return BUCKETS;
}

export function conversationBucket(iso: string, now = Date.now()): ConversationBucket {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) {
    return "Earlier";
  }
  const days = calendarDays(then, now);
  if (days <= 0) {
    return "Today";
  }
  if (days === 1) {
    return "Yesterday";
  }
  if (days < 7) {
    return "This week";
  }
  return "Earlier";
}

export function relativeTime(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) {
    return "";
  }
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  if (seconds < 60) {
    return "Just now";
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return minutes === 1 ? "1 min ago" : `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return hours === 1 ? "1 h ago" : `${hours} h ago`;
  }
  const days = calendarDays(then, now);
  if (days <= 1) {
    return "Yesterday";
  }
  if (days < 7) {
    return `${days} d ago`;
  }
  return new Date(then).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function calendarDays(then: number, now: number): number {
  return Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000);
}

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function exactTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

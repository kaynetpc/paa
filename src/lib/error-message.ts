export function errorMessage(error: unknown): string {
  const value = typeof error === "string" ? parseError(error) : error;
  if (value && typeof value === "object" && "message" in value) {
    const message = value.message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  if (typeof error === "string" && error.trim()) {
    return error;
  }
  return "Something unexpected went wrong.";
}

function parseError(error: string): unknown {
  try {
    return JSON.parse(error) as unknown;
  } catch {
    return error;
  }
}

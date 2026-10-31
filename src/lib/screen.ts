const PHRASES = [
  "on my screen",
  "on the screen",
  "about my screen",
  "about the screen",
  "my screenshot",
  "this screenshot",
  "capture my screen",
  "capture the screen",
];

export function wantsScreen(text: string): boolean {
  const lower = text.trim().toLowerCase().split(/\s+/).join(" ");
  return PHRASES.some((phrase) => lower.includes(phrase));
}

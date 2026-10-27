import type { MouseEvent } from "react";
import { isSafeHttp, renderMarkdown } from "../../lib/markdown";
import { openExternal } from "../../lib/tauri/shell";

export function MarkdownView({ source }: { source: string }) {
  const html = renderMarkdown(source);
  return (
    <div
      className="paa-md"
      onClick={(event) => void onMarkdownClick(event)}
      // renderMarkdown sanitizes untrusted model text before it reaches the DOM.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

async function onMarkdownClick(event: MouseEvent<HTMLDivElement>) {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const copy = target.closest("[data-paa-copy]");
  if (copy instanceof HTMLButtonElement) {
    event.preventDefault();
    const code = copy.parentElement?.querySelector("code")?.textContent ?? "";
    const copied = await writeClipboard(code);
    if (copied) {
      copy.textContent = "Copied";
    }
    return;
  }
  const link = target.closest("a");
  if (!(link instanceof HTMLAnchorElement)) {
    return;
  }
  event.preventDefault();
  const href = link.getAttribute("href") ?? "";
  if (isSafeHttp(href)) {
    await openExternal(href);
  }
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

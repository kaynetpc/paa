export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; text: string; href: string };

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "codeblock"; text: string };

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length === 0) {
      return;
    }
    const text = paragraph.join("\n");
    paragraph = [];
    blocks.push({ type: "paragraph", children: parseInline(text) });
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.startsWith("```")) {
      flush();
      const collected: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").startsWith("```")) {
        collected.push(lines[index] ?? "");
        index += 1;
      }
      blocks.push({ type: "codeblock", text: collected.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

function parseInline(source: string): Inline[] {
  const nodes: Inline[] = [];
  let text = "";
  const pushText = () => {
    if (!text) {
      return;
    }
    nodes.push({ type: "text", text });
    text = "";
  };

  for (let index = 0; index < source.length; ) {
    if (source.startsWith("![", index)) {
      const image = readLink(source, index + 1);
      if (image) {
        text += image.label;
        index = image.end;
        continue;
      }
    }
    if (source[index] === "[") {
      const link = readLink(source, index);
      if (link) {
        pushText();
        if (isSafeHttp(link.href)) {
          nodes.push({ type: "link", text: link.label, href: link.href });
        } else {
          text += link.label;
        }
        index = link.end;
        continue;
      }
    }
    if (source[index] === "`") {
      const end = source.indexOf("`", index + 1);
      if (end > index + 1) {
        pushText();
        nodes.push({ type: "code", text: source.slice(index + 1, end) });
        index = end + 1;
        continue;
      }
    }
    text += source[index];
    index += 1;
  }
  pushText();
  return nodes;
}

function readLink(
  source: string,
  start: number,
): { label: string; href: string; end: number } | null {
  if (source[start] !== "[") {
    return null;
  }
  const labelEnd = source.indexOf("]", start + 1);
  if (labelEnd < 0 || source[labelEnd + 1] !== "(") {
    return null;
  }
  let depth = 1;
  let cursor = labelEnd + 2;
  while (cursor < source.length && depth > 0) {
    const char = source[cursor];
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }
    if (depth === 0) {
      break;
    }
    cursor += 1;
  }
  if (depth !== 0) {
    return null;
  }
  return {
    label: source.slice(start + 1, labelEnd),
    href: source.slice(labelEnd + 2, cursor).trim(),
    end: cursor + 1,
  };
}

function isSafeHttp(href: string): boolean {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

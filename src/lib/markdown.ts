import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import hljs from "highlight.js/lib/core";
import { Marked } from "marked";
import sanitizeHtml from "sanitize-html";

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("py", python);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("rs", rust);
hljs.registerLanguage("json", json);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("css", css);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("go", go);
hljs.registerLanguage("java", java);
hljs.registerLanguage("c", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("c++", cpp);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("md", markdown);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("yml", yaml);

const HIGHLIGHT_LIMIT = 20_000;

const parser = new Marked({ gfm: true, breaks: false });
parser.use({
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    image({ text }) {
      return escapeHtml(text);
    },
    code({ text, lang }) {
      const highlighted = highlightCode(text, lang);
      return `<div class="paa-code"><button type="button" data-paa-copy="true">Copy</button><pre><code class="hljs">${highlighted}</code></pre></div>`;
    },
  },
});

const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "strong",
    "em",
    "del",
    "ul",
    "ol",
    "li",
    "blockquote",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "code",
    "pre",
    "span",
    "a",
    "div",
    "button",
    "hr",
  ],
  allowedAttributes: {
    a: ["href", "rel", "target"],
    code: ["class"],
    span: ["class"],
    div: ["class"],
    button: ["type", "data-paa-copy"],
  },
  allowedClasses: {
    code: [/^hljs(?:-[a-z0-9]+)*$/],
    span: [/^hljs(?:-[a-z0-9]+)*$/],
    div: ["paa-code"],
  },
  allowedSchemes: ["http", "https"],
  allowedSchemesByTag: { a: ["http", "https"] },
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    a: safeAnchor,
  },
};

function safeAnchor(_tagName: string, attribs: sanitizeHtml.Attributes): sanitizeHtml.Tag {
  const href = attribs.href ?? "";
  if (!isSafeHttp(href)) {
    return { tagName: "span", attribs: {} };
  }
  return {
    tagName: "a",
    attribs: {
      href,
      rel: "noopener noreferrer",
      target: "_blank",
    },
  };
}

/** Close an unfinished fence so later tokens are not swallowed while a reply is still streaming. */
export function stabilizeMarkdown(source: string): string {
  const fences = source.match(/^```/gm);
  if ((fences?.length ?? 0) % 2 === 1) {
    return `${source}\n\`\`\``;
  }
  return source;
}

export function isSafeHttp(href: string): boolean {
  if (href.trim() !== href || hasControlOrSpace(href)) {
    return false;
  }
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Render untrusted Markdown to a sanitized HTML fragment. Raw HTML is never kept. */
export function renderMarkdown(source: string): string {
  const html = parser.parse(stabilizeMarkdown(source), { async: false });
  return sanitizeHtml(html, SANITIZE);
}

function highlightCode(text: string, lang: string | undefined): string {
  if (text.length > HIGHLIGHT_LIMIT) {
    return escapeHtml(text);
  }
  const name = lang?.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!name || !/^[a-z0-9+#-]+$/.test(name) || !hljs.getLanguage(name)) {
    return escapeHtml(text);
  }
  try {
    return hljs.highlight(text, { language: name, ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(text);
  }
}

function hasControlOrSpace(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) <= 32) {
      return true;
    }
  }
  return false;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

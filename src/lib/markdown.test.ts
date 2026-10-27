/// <reference types="vitest/globals" />
import { renderMarkdown, stabilizeMarkdown } from "./markdown";

test("renders headings, emphasis, lists, quotes, tables, code, and links", () => {
  const html = renderMarkdown(`### Title

**bold** and *italic*

- one
- two

1. first

> quoted

| A | B |
| - | - |
| 1 | 2 |

Use \`code\` and [docs](https://example.com/docs).

\`\`\`js
const value = 1;
\`\`\`
`);

  expect(html).toContain("<h3");
  expect(html).toContain("Title");
  expect(html).not.toContain("###");
  expect(html).toContain("<strong>bold</strong>");
  expect(html).toContain("<em>italic</em>");
  expect(html).not.toContain("**bold**");
  expect(html).toContain("<ul>");
  expect(html).toContain("<ol>");
  expect(html).toContain("<blockquote>");
  expect(html).toContain("<table>");
  expect(html).toContain("<code>code</code>");
  expect(html).toContain('href="https://example.com/docs"');
  expect(html).toContain('rel="noopener noreferrer"');
  expect(html).toContain("data-paa-copy");
  expect(html).toContain("hljs-keyword");
  expect(html).not.toContain("```");
});

test("a script tag stays text", () => {
  const html = renderMarkdown("See <script>alert(1)</script> now");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain("alert(1)");
});

test("a script inside a code fence stays text", () => {
  const html = renderMarkdown("```\n<script>alert(1)</script>\n```");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain("data-paa-copy");
});

test("javascript, data, and image links are not links", () => {
  for (const source of [
    "[click](javascript:alert(1))",
    "[click](JavaScript:alert(1))",
    "[click](data:text/html,hi)",
    "[click](file:///C:/secret.txt)",
  ]) {
    const html = renderMarkdown(source);
    expect(html.toLowerCase()).not.toContain("javascript:");
    expect(html.toLowerCase()).not.toContain("data:");
    expect(html.toLowerCase()).not.toContain("file:");
    expect(html).not.toContain("<a");
    expect(html).toContain("click");
  }
  const image = renderMarkdown("![alt](https://example.com/a.png)");
  expect(image).not.toContain("<img");
  expect(image).toContain("alt");
});

test("http and https links are kept", () => {
  expect(renderMarkdown("[docs](https://example.com/docs)")).toContain(
    'href="https://example.com/docs"',
  );
  expect(renderMarkdown("[docs](http://example.com)")).toContain('href="http://example.com"');
});

test("an unfinished fence does not swallow the rest of a later closed document", () => {
  const partial = "Hello\n```js\nconst value = 1";
  expect(stabilizeMarkdown(partial).endsWith("```")).toBe(true);
  const html = renderMarkdown(partial);
  expect(html).toContain("Hello");
  expect(html).toContain("const");
  expect(html).toContain("value");
  expect(html).toContain("data-paa-copy");
  expect(html).not.toContain("```");
});

test("malformed and long markdown does not throw", () => {
  expect(() => renderMarkdown("**** ____ [[[")).not.toThrow();
  const long = `${"word ".repeat(20_000)}\n\`\`\`js\n${"x".repeat(30_000)}\n\`\`\``;
  const html = renderMarkdown(long);
  expect(html).toContain("word");
  expect(html).not.toContain("<script");
});

test("rendered markup does not bake in a light or dark color", () => {
  const html = renderMarkdown("**Hello**\n\n```js\nconst value = 1;\n```");
  expect(html).toContain('class="paa-code"');
  expect(html).toContain('class="hljs');
  expect(html).not.toMatch(/style=/);
  expect(html).not.toMatch(/#[0-9A-Fa-f]{3,8}/);
});

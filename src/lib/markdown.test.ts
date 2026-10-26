/// <reference types="vitest/globals" />
import { parseMarkdown } from "./markdown";

test("a script tag stays text", () => {
  expect(parseMarkdown("See <script>alert(1)</script> now")).toEqual([
    {
      type: "paragraph",
      children: [{ type: "text", text: "See <script>alert(1)</script> now" }],
    },
  ]);
});

test("a script inside a code fence stays text", () => {
  expect(parseMarkdown("```\n<script>alert(1)</script>\n```")).toEqual([
    { type: "codeblock", text: "<script>alert(1)</script>" },
  ]);
});

test("javascript and image links are not links", () => {
  expect(parseMarkdown("[click](javascript:alert(1))")).toEqual([
    { type: "paragraph", children: [{ type: "text", text: "click" }] },
  ]);
  expect(parseMarkdown("[click](JavaScript:alert(1))")).toEqual([
    { type: "paragraph", children: [{ type: "text", text: "click" }] },
  ]);
  expect(parseMarkdown("![alt](https://example.com/a.png)")).toEqual([
    { type: "paragraph", children: [{ type: "text", text: "alt" }] },
  ]);
});

test("http and https links are kept", () => {
  expect(parseMarkdown("[docs](https://example.com/docs)")).toEqual([
    {
      type: "paragraph",
      children: [{ type: "link", text: "docs", href: "https://example.com/docs" }],
    },
  ]);
  expect(parseMarkdown("[docs](http://example.com)")).toEqual([
    {
      type: "paragraph",
      children: [{ type: "link", text: "docs", href: "http://example.com" }],
    },
  ]);
});

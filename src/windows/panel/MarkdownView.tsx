import type { Block, Inline } from "../../lib/markdown";
import { parseMarkdown } from "../../lib/markdown";

export function MarkdownView({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  if (blocks.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </div>
  );
}

function BlockView({ block }: { block: Block }) {
  if (block.type === "codeblock") {
    return (
      <pre className="overflow-auto rounded bg-neutral-100 px-2 py-1">
        <code className="select-text whitespace-pre-wrap text-xs">{block.text}</code>
      </pre>
    );
  }
  return (
    <p className="whitespace-pre-wrap">
      {block.children.map((child, index) => (
        <InlineView key={index} node={child} />
      ))}
    </p>
  );
}

function InlineView({ node }: { node: Inline }) {
  if (node.type === "code") {
    return <code className="select-text rounded bg-neutral-100 px-1">{node.text}</code>;
  }
  if (node.type === "link") {
    return (
      <a className="underline" href={node.href} rel="noreferrer" target="_blank">
        {node.text}
      </a>
    );
  }
  return node.text;
}

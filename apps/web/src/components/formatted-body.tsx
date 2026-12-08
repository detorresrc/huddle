import { Fragment } from "react";
import { parseBlocks, parseInline, type Block, type Inline } from "@/lib/format";

function Inlines({ nodes }: { nodes: Inline[] }) {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return <Fragment key={i}>{n.v}</Fragment>;
      case "code":
        return (
          <code key={i} className="rounded bg-black/10 px-1 py-px font-mono text-[0.85em] dark:bg-white/15">
            {n.v}
          </code>
        );
      case "link": {
        const internal = n.href.startsWith("/");
        return (
          <a key={i} href={n.href} className="break-all text-blue-600 underline" target={internal ? undefined : "_blank"} rel="noopener noreferrer">
            {n.v}
          </a>
        );
      }
      case "b":
        return <strong key={i} className="font-semibold"><Inlines nodes={n.c} /></strong>;
      case "i":
        return <em key={i}><Inlines nodes={n.c} /></em>;
      case "s":
        return <del key={i}><Inlines nodes={n.c} /></del>;
    }
  });
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((b, i) => {
    switch (b.type) {
      case "p":
        return <p key={i} className="whitespace-pre-wrap break-words"><Inlines nodes={b.c} /></p>;
      case "code":
        return (
          <pre key={i} className="overflow-x-auto rounded-lg bg-black/5 p-2 font-mono text-xs dark:bg-white/10">
            <code>{b.text}</code>
          </pre>
        );
      case "quote":
        return (
          <blockquote key={i} className="space-y-1 border-l-4 border-black/20 pl-3 opacity-80 dark:border-white/30">
            <Blocks blocks={b.blocks} />
          </blockquote>
        );
      case "ul":
        return (
          <ul key={i} className="list-disc space-y-0.5 pl-5">
            {b.items.map((item, j) => <li key={j} className="break-words"><Inlines nodes={item} /></li>)}
          </ul>
        );
      case "ol":
        return (
          <ol key={i} start={b.start} className="list-decimal space-y-0.5 pl-6">
            {b.items.map((item, j) => <li key={j} className="break-words"><Inlines nodes={item} /></li>)}
          </ol>
        );
    }
  });
}

/** A message body with its formatting applied. */
export function FormattedBody({ body, className = "" }: { body: string; className?: string }) {
  return <div className={`space-y-1 text-sm ${className}`}><Blocks blocks={parseBlocks(body)} /></div>;
}

/** One line of text with inline formatting only (for channel topics). */
export function FormattedInline({ text }: { text: string }) {
  return <Inlines nodes={parseInline(text)} />;
}

import Link from "next/link";
import { isExternalHref, parseMarkdown, type Block, type Inline } from "@/features/cms/markdown";
import { cn } from "@/lib/utils";

function renderInline(nodes: Inline[]): React.ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return n.v;
      case "code":
        return <code key={i} className="rounded-[2px] bg-surface-2 px-1 py-0.5 text-[0.9em]">{n.v}</code>;
      case "strong":
        return <strong key={i}>{renderInline(n.c)}</strong>;
      case "em":
        return <em key={i}>{renderInline(n.c)}</em>;
      case "link": {
        const cls = "text-burgundy underline underline-offset-4 decoration-champagne decoration-2";
        if (isExternalHref(n.href)) return <a key={i} href={n.href} rel="noopener noreferrer nofollow" target="_blank" className={cls}>{renderInline(n.c)}</a>;
        if (n.href.startsWith("/")) return <Link key={i} href={n.href} className={cls}>{renderInline(n.c)}</Link>;
        return <a key={i} href={n.href} className={cls}>{renderInline(n.c)}</a>;
      }
    }
  });
}

function renderBlock(b: Block, i: number): React.ReactNode {
  switch (b.t) {
    case "h2":
      return <h2 key={i} className="mt-10 font-display text-3xl">{renderInline(b.c)}</h2>;
    case "h3":
      return <h3 key={i} className="mt-8 font-display text-2xl">{renderInline(b.c)}</h3>;
    case "p":
      return <p key={i}>{renderInline(b.c)}</p>;
    case "quote":
      return <blockquote key={i} className="border-l-2 border-champagne pl-4 text-muted">{renderInline(b.c)}</blockquote>;
    case "ul":
      return <ul key={i} className="list-disc space-y-1 pl-6">{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ul>;
    case "ol":
      return <ol key={i} className="list-decimal space-y-1 pl-6">{b.items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}</ol>;
    case "code":
      return <pre key={i} className="overflow-x-auto bg-surface-2 p-4 text-sm"><code>{b.v}</code></pre>;
    case "hr":
      return <hr key={i} className="border-border" />;
  }
}

/** Renders markdown-lite as React elements. Input is never interpreted as HTML, so there is no injection surface. */
export function Markdown({ source, className }: { source: string; className?: string }) {
  const blocks = parseMarkdown(source);
  if (blocks.length === 0) return null;
  return <div className={cn("space-y-4 leading-relaxed [&>p]:max-w-prose [&>ul]:max-w-prose [&>ol]:max-w-prose", className)}>{blocks.map(renderBlock)}</div>;
}

import Link from "next/link";
import { cn } from "@/lib/utils";

/** Typographic wordmark only; makes no trademark claim. */
export function Wordmark({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("font-display text-2xl tracking-tight leading-none", className)} aria-label="ElitePropConnect home">
      Elite<span className="italic">Prop</span>Connect
    </Link>
  );
}

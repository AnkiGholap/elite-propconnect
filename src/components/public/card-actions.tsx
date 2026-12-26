"use client";

import { useState } from "react";
import { Heart, Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { COMPARE_MAX, toggleCompare, toggleWishlist, useCompare, useWishlist } from "@/features/public/local-lists";

const btn =
  "inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-medium border border-border-strong bg-surface hover:bg-surface-2 rounded-[var(--radius)] aria-pressed:border-burgundy aria-pressed:text-burgundy";

export function CardActions({ slug, name, className }: { slug: string; name: string; className?: string }) {
  const wishlist = useWishlist();
  const compare = useCompare();
  const [notice, setNotice] = useState("");
  const saved = wishlist.includes(slug);
  const comparing = compare.includes(slug);

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <button type="button" className={btn} aria-pressed={saved} onClick={() => toggleWishlist(slug)} aria-label={`${saved ? "Remove" : "Save"} ${name} ${saved ? "from" : "to"} wishlist`}>
        <Heart size={14} aria-hidden fill={saved ? "currentColor" : "none"} />
        {saved ? "Saved" : "Save"}
      </button>
      <button
        type="button"
        className={btn}
        aria-pressed={comparing}
        aria-label={`${comparing ? "Remove" : "Add"} ${name} ${comparing ? "from" : "to"} comparison`}
        onClick={() => setNotice(toggleCompare(slug) ? "" : `You can compare up to ${COMPARE_MAX} projects. Remove one first.`)}
      >
        {comparing ? <Check size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
        Compare
      </button>
      <span role="status" className="text-xs text-danger basis-full empty:hidden">
        {notice}
      </span>
    </div>
  );
}

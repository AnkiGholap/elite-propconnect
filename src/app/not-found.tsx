import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { SiteFooter } from "@/components/public/site-footer";
import { SiteHeader } from "@/components/public/site-header";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-3xl px-4 py-24 text-center">
        <p className="text-xs uppercase tracking-[0.22em] text-bronze">Error 404</p>
        <h1 className="mt-3 font-display text-5xl">This page is not available</h1>
        <p className="mx-auto mt-4 max-w-md text-muted">The project or page may have been unpublished or moved. Search the current projects instead.</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/projects" className={buttonClass()}>Search projects</Link>
          <Link href="/" className={buttonClass({ variant: "outline" })}>Home</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

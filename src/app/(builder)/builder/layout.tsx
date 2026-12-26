import type { Metadata } from "next";
import Link from "next/link";
import { BuilderShell } from "@/components/builder/shell";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/status";
import { requireBuilder } from "@/server/auth/session";
import { ForbiddenError } from "@/server/permissions";
import { builderAttentionCount, builderScope } from "@/server/services/builder-portal";

export const metadata: Metadata = { title: { default: "Builder workspace", template: "%s · Builder workspace" }, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function BuilderLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireBuilder();
  let shell: { name: string; attention: number } | null = null;
  try {
    const scope = await builderScope(actor);
    shell = { name: scope.builderNames.join(", "), attention: await builderAttentionCount(actor) };
  } catch (e) {
    if (!(e instanceof ForbiddenError)) throw e;
  }
  if (!shell) {
    return (
      <main id="main" tabIndex={-1} className="mx-auto max-w-xl px-4 py-20">
        <EmptyState
          title="Your builder access is not active"
          body="Your organisation is currently inactive on ElitePropConnect. Contact your relationship manager to restore access."
          action={<Link href="/" className={buttonClass({ variant: "outline" })}>Back to the site</Link>}
        />
      </main>
    );
  }
  return (
    <BuilderShell builderName={shell.name} attention={shell.attention}>
      {children}
    </BuilderShell>
  );
}

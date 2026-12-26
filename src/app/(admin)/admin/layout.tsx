import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { getActor } from "@/server/auth/session";
import { can, isStaff } from "@/server/permissions";
import { AdminShell } from "@/components/admin/shell";
import { ADMIN_NAV } from "@/components/admin/nav";
import { roleLabel } from "@/components/admin/roles";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · ElitePropConnect" }, robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor();
  if (!actor) redirect("/login?next=/admin");
  if (!isStaff(actor)) redirect("/forbidden");
  if (!actor.mfa && process.env.REQUIRE_STAFF_MFA !== "false") redirect("/account/security?mfa=required");

  const user = await db.user.findUnique({ where: { id: actor.userId }, select: { name: true } });
  const groups = ADMIN_NAV.map((g) => ({ ...g, items: g.items.filter((i) => (i.anyOf ? i.anyOf.some((p) => can(actor, p)) : !i.permission || can(actor, i.permission))) })).filter((g) => g.items.length > 0);

  return (
    <AdminShell groups={groups} userName={user?.name ?? "Staff"} roleLabel={roleLabel(actor.roles)}>
      {children}
    </AdminShell>
  );
}

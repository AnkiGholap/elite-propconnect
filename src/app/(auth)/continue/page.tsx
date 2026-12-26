import { redirect } from "next/navigation";
import { getActor } from "@/server/auth/session";
import { isStaff } from "@/server/permissions";
import { safeNext } from "../_lib/safe-next";

export const dynamic = "force-dynamic";

export default async function ContinuePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const next = safeNext((await searchParams).next, "");
  if (next && next !== "/continue") redirect(next);
  if (isStaff(actor)) redirect("/admin");
  if (actor.roles.includes("BUILDER_USER")) redirect("/builder");
  if (actor.partnerId) redirect("/partner");
  redirect("/");
}

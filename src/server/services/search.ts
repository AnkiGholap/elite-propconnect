import "server-only";
import { db } from "@/server/db";
import { can, isStaff, UnauthorizedError, type Actor } from "@/server/permissions";
import { parseSnapshot } from "@/features/partners/projects";
import { leadScope } from "@/server/services/crm-admin";

/**
 * Global admin search. Each section is included only when the actor holds its permission,
 * and lead results are restricted by the same scope as the lead queue (assigned-only roles see only their leads).
 */

export type SearchHit = { id: string; title: string; subtitle: string; href: string };
export type SearchResults = { query: string; projects: SearchHit[]; leads: SearchHit[]; partners: SearchHit[] };

const LIMIT = 8;

export async function globalSearch(actor: Actor | null, raw: string): Promise<SearchResults> {
  if (!actor || !isStaff(actor)) throw new UnauthorizedError();
  const q = raw.trim().slice(0, 80);
  const empty: SearchResults = { query: q, projects: [], leads: [], partners: [] };
  if (q.length < 2) return empty;
  const digits = q.replace(/\D/g, "");

  const projects = can(actor, "project:read")
    ? db.project
        .findMany({
          where: { deletedAt: null, OR: [{ draft: { path: ["name"], string_contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }] },
          select: { id: true, slug: true, status: true, draft: true },
          orderBy: { updatedAt: "desc" },
          take: LIMIT,
        })
        .then((rows) => rows.map((p) => ({ id: p.id, title: parseSnapshot(p.draft)?.name ?? p.slug ?? "Project", subtitle: p.status.toLowerCase(), href: `/admin/projects/${p.id}` })))
    : Promise.resolve([]);

  const leads = can(actor, "lead:read:all") || can(actor, "lead:read:assigned")
    ? db.lead
        .findMany({
          where: {
            AND: [
              leadScope(actor),
              {
                deletedAt: null,
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { email: { contains: q, mode: "insensitive" } },
                  ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
                ],
              },
            ],
          },
          select: { id: true, name: true, status: true, source: true },
          orderBy: { createdAt: "desc" },
          take: LIMIT,
        })
        .then((rows) => rows.map((l) => ({ id: l.id, title: l.name, subtitle: `${l.status.toLowerCase().replace("_", " ")} · ${l.source.toLowerCase().replace("_", " ")}`, href: `/admin/leads/${l.id}` })))
    : Promise.resolve([]);

  const partners = can(actor, "partner:read")
    ? db.partnerProfile
        .findMany({
          where: { OR: [{ companyName: { contains: q, mode: "insensitive" } }, { contactName: { contains: q, mode: "insensitive" } }, { referralCode: q.toUpperCase() }] },
          select: { id: true, companyName: true, status: true, contactName: true },
          orderBy: { updatedAt: "desc" },
          take: LIMIT,
        })
        .then((rows) => rows.map((p) => ({ id: p.id, title: p.companyName, subtitle: `${p.contactName} · ${p.status.toLowerCase().replace("_", " ")}`, href: `/admin/partners/${p.id}` })))
    : Promise.resolve([]);

  const [p, l, pa] = await Promise.all([projects, leads, partners]);
  return { query: q, projects: p, leads: l, partners: pa };
}

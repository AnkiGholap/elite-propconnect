import { z } from "zod";
import { route, json, notFound } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "../../../_lib/guard";
import { revalidatePublicProjects } from "@/features/projects/revalidate";
import { markStaleForProject } from "@/server/services/marketing-posts";
import { approveProject, archiveProject, publishProject, requestChanges, restoreProject, submitForReview } from "@/server/services/projects";

const body = z.object({ note: z.string().trim().max(1000).nullable().default(null) }).default({ note: null });
const ACTIONS = new Set(["submit-review", "request-changes", "approve", "publish", "archive", "restore"]);

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const { id, action } = await params;
  if (!ACTIONS.has(action!)) throw notFound("Action");
  const { note } = await readJson(req, body);
  const ctx = ctxOf(req, requestId);
  switch (action) {
    case "submit-review":
      return json(await submitForReview(actor, id!, note, ctx));
    case "request-changes":
      await requestChanges(actor, id!, note ?? "", ctx);
      return json({ ok: true });
    case "approve":
      return json(await approveProject(actor, id!, note, ctx));
    case "publish": {
      const r = await publishProject(actor, id!, ctx);
      revalidatePublicProjects([r.slug, r.previousSlug]);
      await markStaleForProject(id!).catch(() => undefined);
      return json(r);
    }
    case "archive": {
      const r = await archiveProject(actor, id!, note, ctx);
      if (r.wasLive) revalidatePublicProjects([r.slug]);
      await markStaleForProject(id!).catch(() => undefined);
      return json({ ok: true });
    }
    default:
      await restoreProject(actor, id!, ctx);
      return json({ ok: true });
  }
});

import { route, json, HttpError, notFound } from "@/server/security/api";
import { apiActor, ctxOf, pageParam, readJson } from "../../_lib/guard";
import { z } from "zod";
import { KIND_ROUTE } from "@/features/cms/schema";
import { createEntity, listEntities } from "@/server/services/cms";

const STATUSES = ["DRAFT", "IN_REVIEW", "PUBLISHED", "ARCHIVED"] as const;

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  const kind = KIND_ROUTE[(await params).kind!];
  if (!kind) throw notFound("Content type");
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  if (status && !(STATUSES as readonly string[]).includes(status)) throw new HttpError(422, "validation_error", "Invalid status");
  return json(await listEntities(actor, kind, { q: url.searchParams.get("q") ?? undefined, status: (status as (typeof STATUSES)[number] | null) ?? undefined, page: pageParam(url) }));
});

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const kind = KIND_ROUTE[(await params).kind!];
  if (!kind) throw notFound("Content type");
  return json(await createEntity(actor, kind, await readJson(req, z.unknown()), ctxOf(req, requestId)), { status: 201 });
});

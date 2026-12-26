import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { getTicketStaff, replyTicketStaff, updateTicketStaff } from "@/server/services/crm-admin";

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  return json(await getTicketStaff(actor, (await params).id!));
});

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await replyTicketStaff(actor, (await params).id!, await readJson(req, z.unknown(), 20_000), ctxOf(req, requestId)), { status: 201 });
});

export const PATCH = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  return json(await updateTicketStaff(actor, (await params).id!, await readJson(req, z.unknown(), 5_000), ctxOf(req, requestId)));
});

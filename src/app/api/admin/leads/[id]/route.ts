import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import { addInternalNote, assignLead, autoAssignLead, extendOwnership, transferOwnership, updateLeadStatusStaff } from "@/server/services/leads";
import { createLeadTask, getLeadAdmin, setTaskDone } from "@/server/services/crm-admin";
import { HttpError } from "@/server/security/api";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), status: z.string(), reason: z.string().optional() }),
  z.object({ action: z.literal("note"), body: z.string() }),
  z.object({ action: z.literal("assign"), assigneeId: z.string().min(1).optional(), auto: z.boolean().optional() }),
  z.object({ action: z.literal("extend"), days: z.number(), reason: z.string() }),
  z.object({ action: z.literal("transfer"), toPartnerId: z.string(), reason: z.string(), lockDays: z.number().optional() }),
  z.object({ action: z.literal("task_create"), title: z.string(), dueAt: z.string().nullable().optional() }),
  z.object({ action: z.literal("task_done"), taskId: z.string().min(1), done: z.boolean() }),
]);

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  return json(await getLeadAdmin(actor, (await params).id!));
});

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const id = (await params).id!;
  const ctx = ctxOf(req, requestId);
  const body = await readJson(req, actionSchema, 20_000);
  switch (body.action) {
    case "status":
      return json(await updateLeadStatusStaff(actor, id, { status: body.status, reason: body.reason ?? "" }, ctx));
    case "note":
      return json(await addInternalNote(actor, id, body.body), { status: 201 });
    case "assign":
      if (!!body.assigneeId === !!body.auto) throw new HttpError(422, "validation_error", "Invalid input", { assigneeId: "Choose an assignee or round-robin" });
      return json(body.auto ? await autoAssignLead(actor, id, ctx) : await assignLead(actor, id, body.assigneeId!, ctx));
    case "extend":
      return json(await extendOwnership(actor, id, { days: body.days, reason: body.reason }, ctx));
    case "transfer":
      return json(await transferOwnership(actor, id, { toPartnerId: body.toPartnerId, reason: body.reason, lockDays: body.lockDays }, ctx));
    case "task_create":
      return json(await createLeadTask(actor, id, { title: body.title, dueAt: body.dueAt ?? null }, ctx), { status: 201 });
    case "task_done":
      return json(await setTaskDone(actor, id, body.taskId, body.done));
  }
});

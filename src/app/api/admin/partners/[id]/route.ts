import { z } from "zod";
import { route, json } from "@/server/security/api";
import { apiActor, ctxOf, readJson } from "@/app/api/admin/_lib/guard";
import {
  approvePartner, getPartnerForReview, reinstatePartner, rejectKycDocument, rejectPartner, requestPartnerChanges, suspendPartner, verifyKycDocument,
} from "@/server/services/partners";
import { assertKycDocOfPartner } from "@/server/services/crm-admin";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reject"), note: z.string() }),
  z.object({ action: z.literal("request_changes"), note: z.string() }),
  z.object({ action: z.literal("suspend"), note: z.string() }),
  z.object({ action: z.literal("reinstate") }),
  z.object({ action: z.literal("verify_kyc"), docId: z.string().min(1) }),
  z.object({ action: z.literal("reject_kyc"), docId: z.string().min(1) }),
]);

export const GET = route(async (req, { params }) => {
  const actor = await apiActor(req);
  return json(await getPartnerForReview(actor, (await params).id!));
});

export const POST = route(async (req, { params, requestId }) => {
  const actor = await apiActor(req);
  const id = (await params).id!;
  const ctx = ctxOf(req, requestId);
  const body = await readJson(req, actionSchema, 10_000);
  switch (body.action) {
    case "approve":
      return json(await approvePartner(actor, id, ctx));
    case "reject":
      return json(await rejectPartner(actor, id, { note: body.note }, ctx));
    case "request_changes":
      return json(await requestPartnerChanges(actor, id, { note: body.note }, ctx));
    case "suspend":
      return json(await suspendPartner(actor, id, { note: body.note }, ctx));
    case "reinstate":
      return json(await reinstatePartner(actor, id, ctx));
    case "verify_kyc":
      await assertKycDocOfPartner(actor, id, body.docId);
      return json(await verifyKycDocument(actor, body.docId, ctx));
    case "reject_kyc":
      await assertKycDocOfPartner(actor, id, body.docId);
      await rejectKycDocument(actor, body.docId, ctx);
      return json({ id: body.docId, status: "REJECTED" });
  }
});

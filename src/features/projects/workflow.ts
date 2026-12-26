import { can, type Actor } from "@/server/permissions";
import type { Permission } from "@/server/permissions/catalogue";

export const STAGES = ["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"] as const;
export type Stage = (typeof STAGES)[number];

export type ActionKey = "save" | "submit" | "requestChanges" | "approve" | "publish" | "archive" | "restore";
/** `permitted` is false when the actor lacks the permission entirely (UI hides the action); otherwise `reason` explains why it is unavailable. */
export type ActionState = { allowed: boolean; permitted: boolean; reason?: string };
export type ActionMap = Record<ActionKey, ActionState>;

export const ACTION_LABEL: Record<ActionKey, string> = {
  save: "Save draft",
  submit: "Submit for review",
  requestChanges: "Request changes",
  approve: "Approve",
  publish: "Publish",
  archive: "Archive",
  restore: "Restore to draft",
};

const ACTION_PERMISSION: Record<ActionKey, Permission> = {
  save: "project:write",
  submit: "project:write",
  requestChanges: "project:review",
  approve: "project:review",
  publish: "project:publish",
  archive: "project:archive",
  restore: "project:archive",
};

export type WorkflowFacts = {
  stage: Stage;
  isLive: boolean;
  dirty: boolean;
  valid: boolean;
  blockers: string[];
  builderActive: boolean;
  submittedById: string | null;
};

/** Single decision point for which workflow actions an actor may take; the service re-checks every one. */
export function availableActions(actor: Actor, f: WorkflowFacts): ActionMap {
  const perm = (p: Permission) => can(actor, p);
  const no = (reason: string): ActionState => ({ allowed: false, permitted: true, reason });
  const yes: ActionState = { allowed: true, permitted: true };

  const editable = f.stage === "DRAFT" || f.stage === "APPROVED" || (f.stage === "PUBLISHED" && f.isLive);
  const save = !perm("project:write") ? no("You cannot edit projects") : editable ? yes : no(`Not editable while ${f.stage.replace("_", " ").toLowerCase()}`);

  const submit = !perm("project:write")
    ? no("You cannot submit projects")
    : !(f.stage === "DRAFT" || (f.stage === "PUBLISHED" && f.dirty))
      ? no(f.stage === "PUBLISHED" ? "No unpublished changes" : "Only drafts can be submitted")
      : !f.valid
        ? no("Resolve validation issues first")
        : yes;

  const requestChanges = !perm("project:review")
    ? no("You cannot review projects")
    : f.stage === "IN_REVIEW" || f.stage === "APPROVED"
      ? yes
      : no("Nothing to review");

  const approve = !perm("project:review")
    ? no("You cannot review projects")
    : f.stage !== "IN_REVIEW"
      ? no("Not awaiting review")
      : f.submittedById === actor.userId
        ? no("The submitter cannot approve their own submission")
        : yes;

  const publish = !perm("project:publish")
    ? no("You cannot publish projects")
    : f.stage !== "APPROVED"
      ? no("Approval required first")
      : f.submittedById === actor.userId
        ? no("The submitter cannot publish their own submission")
        : !f.builderActive
          ? no("Builder is inactive")
          : f.blockers.length > 0
            ? no(`Publish blocked: ${f.blockers[0]}${f.blockers.length > 1 ? ` (+${f.blockers.length - 1} more)` : ""}`)
            : yes;

  const archive = !perm("project:archive") ? no("You cannot archive projects") : f.stage === "ARCHIVED" ? no("Already archived") : yes;
  const restore = !perm("project:archive") ? no("You cannot restore projects") : f.stage === "ARCHIVED" ? yes : no("Not archived");

  const out = { save, submit, requestChanges, approve, publish, archive, restore };
  for (const k of Object.keys(out) as ActionKey[]) out[k] = { ...out[k], permitted: perm(ACTION_PERMISSION[k]) };
  return out;
}

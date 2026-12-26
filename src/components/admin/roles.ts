import type { RoleKey } from "@/generated/prisma/enums";

const LABELS: Record<RoleKey, string> = {
  SUPER_ADMIN: "Super Admin",
  OPERATIONS_ADMIN: "Operations Admin",
  PROJECT_EDITOR: "Project Editor",
  SALES_MANAGER: "Sales Manager",
  SALES_EXECUTIVE: "Sales Executive",
  MARKETING_MANAGER: "Marketing Manager",
  MARKETING_EDITOR: "Marketing Editor",
  FINANCE_APPROVER: "Finance Approver",
  CHANNEL_PARTNER: "Channel Partner",
  BUILDER_USER: "Builder User",
};
const ORDER = Object.keys(LABELS) as RoleKey[];

export function roleLabel(roles: RoleKey[]): string {
  const first = ORDER.find((r) => roles.includes(r));
  return first ? LABELS[first] : "Staff";
}

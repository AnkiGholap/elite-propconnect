import type { RoleKey } from "@/generated/prisma/enums";

export const PERMISSIONS = [
  "project:read", "project:write", "project:review", "project:publish", "project:archive",
  "builder:read", "builder:write",
  "inventory:read", "inventory:write",
  "partner:read", "partner:review", "partner:suspend",
  "lead:read:all", "lead:read:assigned", "lead:write", "lead:assign", "lead:export", "lead:dispute",
  "visit:manage", "booking:manage", "booking:confirm",
  "commission:rule:write", "commission:claim:submit", "commission:claim:approve", "payout:approve",
  "finance:read",
  "cms:write", "cms:publish", "seo:manage",
  "marketing:read", "marketing:draft", "marketing:approve", "marketing:connect", "campaign:activate",
  "user:manage", "settings:manage", "audit:read", "report:read", "support:manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const all = [...PERMISSIONS] as Permission[];

export const ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  SUPER_ADMIN: all,
  OPERATIONS_ADMIN: all.filter(
    (p) => !["commission:claim:approve", "payout:approve", "campaign:activate", "marketing:connect"].includes(p),
  ),
  PROJECT_EDITOR: ["project:read", "project:write", "builder:read", "inventory:read", "inventory:write", "cms:write"],
  SALES_MANAGER: [
    "project:read", "builder:read", "inventory:read", "partner:read", "lead:read:all", "lead:write", "lead:assign",
    "lead:export", "lead:dispute", "visit:manage", "booking:manage", "report:read", "support:manage",
  ],
  SALES_EXECUTIVE: ["project:read", "inventory:read", "lead:read:assigned", "lead:write", "visit:manage", "booking:manage"],
  MARKETING_MANAGER: [
    "project:read", "marketing:read", "marketing:draft", "marketing:approve", "marketing:connect", "campaign:activate",
    "seo:manage", "cms:write", "cms:publish", "report:read",
  ],
  MARKETING_EDITOR: ["project:read", "marketing:read", "marketing:draft", "cms:write"],
  FINANCE_APPROVER: ["finance:read", "commission:claim:approve", "payout:approve", "report:read", "booking:manage"],
  CHANNEL_PARTNER: [],
  BUILDER_USER: [],
};

export const STAFF_ROLES: RoleKey[] = [
  "SUPER_ADMIN", "OPERATIONS_ADMIN", "PROJECT_EDITOR", "SALES_MANAGER", "SALES_EXECUTIVE",
  "MARKETING_MANAGER", "MARKETING_EDITOR", "FINANCE_APPROVER",
];

// Separation of duties: an actor who submitted a resource cannot approve it.
export const SEGREGATED: Permission[] = ["project:publish", "commission:claim:approve", "payout:approve", "marketing:approve", "campaign:activate"];

import type { Permission } from "@/server/permissions/catalogue";

const IMAGES = ["image/jpeg", "image/png", "image/webp"];
const IMAGES_PDF = [...IMAGES, "application/pdf"];
const MB = 1024 * 1024;

export type Purpose = { prefix: string; isPublic: boolean; permission: Permission; allow: string[]; maxBytes: number };

export const PURPOSES = {
  "project-media": { prefix: "project-media", isPublic: true, permission: "project:write", allow: IMAGES, maxBytes: 10 * MB },
  "cms-media": { prefix: "cms-media", isPublic: true, permission: "cms:write", allow: IMAGES, maxBytes: 10 * MB },
  "project-document-public": { prefix: "project-docs", isPublic: true, permission: "project:write", allow: IMAGES_PDF, maxBytes: 20 * MB },
  "project-document-private": { prefix: "project-docs-private", isPublic: false, permission: "project:write", allow: IMAGES_PDF, maxBytes: 20 * MB },
  "rera-evidence": { prefix: "rera-evidence", isPublic: false, permission: "project:write", allow: IMAGES_PDF, maxBytes: 10 * MB },
  "builder-logo": { prefix: "builder-logos", isPublic: true, permission: "builder:write", allow: IMAGES, maxBytes: 2 * MB },
  "builder-evidence": { prefix: "builder-evidence", isPublic: false, permission: "builder:write", allow: IMAGES_PDF, maxBytes: 10 * MB },
} as const satisfies Record<string, Purpose>;
export type PurposeKey = keyof typeof PURPOSES;

/** Permission required to read a private object, by key prefix. Unknown private prefixes are denied. */
export const PRIVATE_READ: Record<string, Permission> = {
  "project-docs-private": "project:read",
  "rera-evidence": "project:read",
  "builder-evidence": "builder:read",
};

export const KEY_PATTERN = /^(public|private)\/([a-z0-9-]+)\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
export const CONTENT_TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

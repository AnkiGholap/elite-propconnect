import type { Permission } from "@/server/permissions/catalogue";

export type NavIcon = "home" | "builders" | "projects" | "inventory";
export type NavItem = { href: string; label: string; icon: NavIcon; permission?: Permission };
export type NavGroup = { label: string; items: NavItem[] };

/** Extend this registry to add sections; entries are filtered by the viewer's permissions on the server. */
export const ADMIN_NAV: NavGroup[] = [
  { label: "Overview", items: [{ href: "/admin", label: "Dashboard", icon: "home" }] },
  {
    label: "Catalogue",
    items: [
      { href: "/admin/projects", label: "Projects", icon: "projects", permission: "project:read" },
      { href: "/admin/builders", label: "Builders", icon: "builders", permission: "builder:read" },
      { href: "/admin/inventory", label: "Inventory", icon: "inventory", permission: "inventory:read" },
    ],
  },
];

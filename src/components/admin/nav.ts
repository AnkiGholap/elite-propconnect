import type { Permission } from "@/server/permissions/catalogue";

export type NavIcon = "home" | "builders" | "projects" | "inventory" | "leads" | "partners" | "disputes" | "support" | "audit" | "settings" | "bell" | "search" | "visits" | "bookings" | "finance" | "reports" | "content" | "seo" | "privacy" | "marketing" | "requests";
export type NavItem = { href: string; label: string; icon: NavIcon; permission?: Permission; anyOf?: Permission[] };
export type NavGroup = { label: string; items: NavItem[] };

/** Extend this registry to add sections; entries are filtered by the viewer's permissions on the server. */
export const ADMIN_NAV: NavGroup[] = [
  { label: "Overview", items: [{ href: "/admin", label: "Dashboard", icon: "home" }] },
  {
    label: "Sales",
    items: [
      { href: "/admin/leads", label: "Leads", icon: "leads", anyOf: ["lead:read:all", "lead:read:assigned"] },
      { href: "/admin/partners", label: "Partners", icon: "partners", permission: "partner:read" },
      { href: "/admin/disputes", label: "Disputes", icon: "disputes", permission: "lead:dispute" },
      { href: "/admin/support", label: "Support", icon: "support", permission: "support:manage" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/admin/visits", label: "Site visits", icon: "visits", permission: "visit:manage" },
      { href: "/admin/bookings", label: "Bookings", icon: "bookings", permission: "booking:manage" },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/admin/finance", label: "Commission claims", icon: "finance", permission: "finance:read" },
      { href: "/admin/finance/rules", label: "Commission rules", icon: "finance", permission: "finance:read" },
      { href: "/admin/finance/payouts", label: "Payout records", icon: "finance", permission: "finance:read" },
      { href: "/admin/reports", label: "Reports", icon: "reports", permission: "report:read" },
    ],
  },
  {
    label: "Catalogue",
    items: [
      { href: "/admin/projects", label: "Projects", icon: "projects", permission: "project:read" },
      { href: "/admin/builders", label: "Builders", icon: "builders", permission: "builder:read" },
      { href: "/admin/builder-requests", label: "Builder requests", icon: "requests", anyOf: ["project:review", "commission:claim:approve"] },
      { href: "/admin/inventory", label: "Inventory", icon: "inventory", permission: "inventory:read" },
    ],
  },
  {
    label: "Marketing",
    items: [
      { href: "/admin/marketing", label: "Studio", icon: "marketing", permission: "marketing:read" },
      { href: "/admin/marketing/content", label: "Content", icon: "marketing", permission: "marketing:read" },
      { href: "/admin/marketing/calendar", label: "Calendar", icon: "marketing", permission: "marketing:read" },
      { href: "/admin/marketing/campaigns", label: "Campaigns", icon: "marketing", permission: "marketing:read" },
      { href: "/admin/marketing/reports", label: "Reports", icon: "marketing", permission: "marketing:read" },
      { href: "/admin/marketing/connections", label: "Connections", icon: "marketing", permission: "marketing:read" },
    ],
  },
  {
    label: "Content and SEO",
    items: [
      { href: "/admin/cms", label: "Content", icon: "content", permission: "cms:write" },
      { href: "/admin/seo", label: "SEO", icon: "seo", permission: "seo:manage" },
      { href: "/admin/privacy", label: "Privacy requests", icon: "privacy", permission: "lead:write" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/notifications", label: "Notifications", icon: "bell" },
      { href: "/admin/search", label: "Search", icon: "search" },
      { href: "/admin/audit", label: "Audit log", icon: "audit", permission: "audit:read" },
      { href: "/admin/settings", label: "Settings", icon: "settings", permission: "settings:manage" },
    ],
  },
];

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Bell, Building2, CalendarCheck, CheckSquare, KeyRound, Wallet, ChevronsLeft, ChevronsRight, LayoutDashboard, LifeBuoy, Link2, LogOut, Menu, UserCircle, Users, X } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/partner", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/partner/projects", label: "Projects", icon: Building2 },
  { href: "/partner/leads", label: "My leads", icon: Users },
  { href: "/partner/visits", label: "Site visits", icon: CalendarCheck },
  { href: "/partner/bookings", label: "Bookings", icon: KeyRound },
  { href: "/partner/commissions", label: "Commissions", icon: Wallet },
  { href: "/partner/tasks", label: "Tasks", icon: CheckSquare },
  { href: "/partner/referrals", label: "Referral links", icon: Link2 },
  { href: "/partner/notifications", label: "Notifications", icon: Bell, badge: true },
  { href: "/partner/support", label: "Support", icon: LifeBuoy },
  { href: "/partner/profile", label: "Profile", icon: UserCircle },
] as const;

const STORE_KEY = "epc.partner.rail";
const railListeners = new Set<() => void>();
const readCollapsed = () => {
  try {
    return localStorage.getItem(STORE_KEY) === "1";
  } catch {
    return false;
  }
};
const subscribeRail = (cb: () => void) => {
  railListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    railListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};
const writeCollapsed = (v: boolean) => {
  try {
    localStorage.setItem(STORE_KEY, v ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
  railListeners.forEach((l) => l());
};

export function SignOutButton({ className, label = "Sign out" }: { className?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={className}
      onClick={async () => {
        setBusy(true);
        try {
          await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin" });
        } finally {
          window.location.replace("/login");
        }
      }}
    >
      <LogOut aria-hidden className="size-5 shrink-0" />
      <span>{label}</span>
    </button>
  );
}

function NavList({ collapsed, unread, onNavigate }: { collapsed: boolean; unread: number; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <ul className="space-y-0.5">
      {NAV.map((n) => {
        const active = "exact" in n && n.exact ? path === n.href : path === n.href || path.startsWith(`${n.href}/`);
        const Icon = n.icon;
        const badge = "badge" in n && n.badge && unread > 0 ? unread : 0;
        return (
          <li key={n.href}>
            <Link
              href={n.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? n.label : undefined}
              className={cn(
                "relative flex min-h-11 items-center gap-3 px-4 text-sm tracking-wide transition-colors",
                active ? "bg-oxblood text-white before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-champagne" : "text-ivory/85 hover:bg-white/10",
                collapsed && "lg:justify-center lg:px-0",
              )}
            >
              <Icon aria-hidden className="size-5 shrink-0" />
              <span className={cn(collapsed && "lg:sr-only")}>{n.label}</span>
              {badge > 0 && (
                <span className={cn("ml-auto min-w-5 rounded-full bg-champagne px-1.5 text-center text-xs font-semibold text-oxblood", collapsed && "lg:absolute lg:right-2 lg:top-1.5 lg:ml-0")}>
                  <span className="sr-only">{badge} unread</span>
                  <span aria-hidden>{badge > 99 ? "99+" : badge}</span>
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function PartnerShell({ children, partnerName, unread }: { children: React.ReactNode; partnerName: string; unread: number }) {
  const collapsed = useSyncExternalStore(subscribeRail, readCollapsed, () => false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const toggle = () => writeCollapsed(!collapsed);

  return (
    <div className="min-h-dvh lg:flex">
      <header data-surface="dark" className="sticky top-0 z-30 flex h-14 items-center justify-between bg-burgundy px-4 text-ivory lg:hidden">
        <Wordmark href="/partner" className="text-xl text-ivory" />
        <button type="button" aria-expanded={open} aria-controls="partner-drawer" onClick={() => setOpen((o) => !o)} className="grid size-11 place-items-center hover:bg-white/10">
          {open ? <X aria-hidden className="size-6" /> : <Menu aria-hidden className="size-6" />}
          <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
        </button>
      </header>

      {open && (
        <div id="partner-drawer" data-surface="dark" className="fixed inset-x-0 bottom-0 top-14 z-20 overflow-y-auto bg-burgundy pb-6 text-ivory lg:hidden">
          <p className="px-4 py-3 text-xs uppercase tracking-widest text-champagne">{partnerName}</p>
          <nav aria-label="Partner workspace">
            <NavList collapsed={false} unread={unread} onNavigate={() => setOpen(false)} />
          </nav>
          <SignOutButton className="flex min-h-11 w-full items-center gap-3 px-4 text-sm text-ivory/85 hover:bg-white/10" />
        </div>
      )}

      <aside
        data-surface="dark"
        className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col bg-burgundy text-ivory transition-[width] duration-200 ease-out lg:flex", collapsed ? "w-16" : "w-60")}
      >
        <div className={cn("flex h-16 items-center border-b border-white/10", collapsed ? "justify-center" : "px-4")}>
          {collapsed ? <span aria-hidden className="font-display text-2xl italic text-champagne">E</span> : <Wordmark href="/partner" className="text-xl text-ivory" />}
        </div>
        {!collapsed && <p className="truncate px-4 py-3 text-xs uppercase tracking-widest text-champagne">{partnerName}</p>}
        <nav aria-label="Partner workspace" className="flex-1 overflow-y-auto py-2">
          <NavList collapsed={collapsed} unread={unread} />
        </nav>
        <div className="border-t border-white/10">
          <SignOutButton label={collapsed ? "Sign out" : "Sign out"} className={cn("flex min-h-11 w-full items-center gap-3 px-4 text-sm text-ivory/85 hover:bg-white/10", collapsed && "justify-center px-0 [&>span]:sr-only")} />
          <button type="button" onClick={toggle} aria-pressed={collapsed} className={cn("flex min-h-11 w-full items-center gap-3 px-4 text-sm text-ivory/70 hover:bg-white/10", collapsed && "justify-center px-0")}>
            {collapsed ? <ChevronsRight aria-hidden className="size-5" /> : <ChevronsLeft aria-hidden className="size-5" />}
            <span className={cn(collapsed && "sr-only")}>{collapsed ? "Expand menu" : "Collapse menu"}</span>
          </button>
        </div>
      </aside>

      <main id="main" tabIndex={-1} className="min-w-0 flex-1 bg-bg">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>
    </div>
  );
}

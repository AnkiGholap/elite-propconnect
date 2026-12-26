"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Building2, CalendarCheck, ChevronsLeft, ChevronsRight, ClipboardList, KeyRound, LayoutDashboard, Layers, Menu, Users, Wallet, X } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { SignOutButton } from "@/components/partner/shell";
import { cn } from "@/lib/utils";

export const BUILDER_NAV = [
  { href: "/builder", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/builder/projects", label: "Projects", icon: Building2 },
  { href: "/builder/inventory", label: "Inventory", icon: Layers },
  { href: "/builder/bookings", label: "Bookings", icon: KeyRound },
  { href: "/builder/visits", label: "Site visits", icon: CalendarCheck },
  { href: "/builder/leads", label: "Referred leads", icon: Users },
  { href: "/builder/commissions", label: "Commissions", icon: Wallet },
  { href: "/builder/requests", label: "My requests", icon: ClipboardList, badge: true },
] as const;

const STORE_KEY = "epc.builder.rail";
const listeners = new Set<() => void>();
const readCollapsed = () => {
  try {
    return localStorage.getItem(STORE_KEY) === "1";
  } catch {
    return false;
  }
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};
const writeCollapsed = (v: boolean) => {
  try {
    localStorage.setItem(STORE_KEY, v ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
};

function NavList({ collapsed, attention, onNavigate }: { collapsed: boolean; attention: number; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <ul className="space-y-0.5">
      {BUILDER_NAV.map((n) => {
        const active = "exact" in n && n.exact ? path === n.href : path === n.href || path.startsWith(`${n.href}/`);
        const Icon = n.icon;
        const badge = "badge" in n && n.badge && attention > 0 ? attention : 0;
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
                  <span className="sr-only">{badge} need attention</span>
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

export function BuilderShell({ children, builderName, attention }: { children: React.ReactNode; builderName: string; attention: number }) {
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-h-dvh lg:flex">
      <header data-surface="dark" className="sticky top-0 z-30 flex h-14 items-center justify-between bg-burgundy px-4 text-ivory lg:hidden">
        <Wordmark href="/builder" className="text-xl text-ivory" />
        <button type="button" aria-expanded={open} aria-controls="builder-drawer" onClick={() => setOpen((o) => !o)} className="grid size-11 place-items-center hover:bg-white/10">
          {open ? <X aria-hidden className="size-6" /> : <Menu aria-hidden className="size-6" />}
          <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
        </button>
      </header>

      {open && (
        <div id="builder-drawer" data-surface="dark" className="fixed inset-x-0 bottom-0 top-14 z-20 overflow-y-auto bg-burgundy pb-6 text-ivory lg:hidden">
          <p className="px-4 py-3 text-xs uppercase tracking-widest text-champagne">{builderName}</p>
          <nav aria-label="Builder workspace">
            <NavList collapsed={false} attention={attention} onNavigate={() => setOpen(false)} />
          </nav>
          <SignOutButton className="flex min-h-11 w-full items-center gap-3 px-4 text-sm text-ivory/85 hover:bg-white/10" />
        </div>
      )}

      <aside data-surface="dark" className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col bg-burgundy text-ivory transition-[width] duration-200 ease-out lg:flex", collapsed ? "w-16" : "w-60")}>
        <div className={cn("flex h-16 items-center border-b border-white/10", collapsed ? "justify-center" : "px-4")}>
          {collapsed ? <span aria-hidden className="font-display text-2xl italic text-champagne">E</span> : <Wordmark href="/builder" className="text-xl text-ivory" />}
        </div>
        {!collapsed && <p className="truncate px-4 py-3 text-xs uppercase tracking-widest text-champagne">{builderName}</p>}
        <nav aria-label="Builder workspace" className="flex-1 overflow-y-auto py-2">
          <NavList collapsed={collapsed} attention={attention} />
        </nav>
        <div className="border-t border-white/10">
          <SignOutButton className={cn("flex min-h-11 w-full items-center gap-3 px-4 text-sm text-ivory/85 hover:bg-white/10", collapsed && "justify-center px-0 [&>span]:sr-only")} />
          <button type="button" onClick={() => writeCollapsed(!collapsed)} aria-pressed={collapsed} className={cn("flex min-h-11 w-full items-center gap-3 px-4 text-sm text-ivory/70 hover:bg-white/10", collapsed && "justify-center px-0")}>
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

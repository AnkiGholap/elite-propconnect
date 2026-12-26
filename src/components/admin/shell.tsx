"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, Building2, ChevronsLeft, ChevronsRight, FolderKanban, Handshake, Home, Layers, Menu, ScrollText, Scale, Search, Settings, LifeBuoy, Users, X, CalendarCheck, KeyRound, Wallet, BarChart3, FileText, SearchCheck, ShieldCheck, Megaphone, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavGroup, NavIcon } from "./nav";

const ICONS: Record<NavIcon, typeof Home> = {
  home: Home, builders: Building2, projects: FolderKanban, inventory: Layers, leads: Users, partners: Handshake,
  disputes: Scale, support: LifeBuoy, audit: ScrollText, settings: Settings, bell: Bell, search: Search, visits: CalendarCheck, bookings: KeyRound, finance: Wallet, reports: BarChart3, content: FileText, seo: SearchCheck, privacy: ShieldCheck, marketing: Megaphone, requests: Inbox,
};
const STORE = "epc:admin-nav-collapsed";

export function AdminShell({ groups, userName, roleLabel, children }: { groups: NavGroup[]; userName: string; roleLabel: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(STORE) === "1");
    } catch {
      /* storage unavailable */
    }
  }, []);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(STORE, next ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  };

  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`));

  const nav = (compact: boolean) => (
    <nav aria-label="Admin" className="flex-1 overflow-y-auto py-4">
      {groups.map((g) => (
        <div key={g.label} className="mb-5">
          <p className={cn("px-5 pb-1.5 text-[11px] uppercase tracking-[0.14em] text-rose", compact && "sr-only")}>{g.label}</p>
          <ul>
            {g.items.map((i) => {
              const Icon = ICONS[i.icon];
              const active = isActive(i.href);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    title={compact ? i.label : undefined}
                    className={cn(
                      "flex min-h-11 items-center gap-3 border-l-2 px-5 text-sm transition-colors hover:bg-white/5",
                      active ? "border-champagne bg-white/10 text-white" : "border-transparent text-ivory/80",
                      compact && "justify-center px-0",
                    )}
                  >
                    <Icon aria-hidden className="size-[18px] shrink-0" />
                    <span className={cn(compact && "sr-only")}>{i.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const account = (compact: boolean) => (
    <div className={cn("border-t border-white/10 p-4 text-xs text-ivory/70", compact && "hidden")}>
      <p className="truncate text-sm text-white">{userName}</p>
      <p className="truncate">{roleLabel}</p>
      <Link href="/account/security" className="mt-2 inline-block underline underline-offset-2 hover:text-white">Account security</Link>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-bg">
      <aside
        data-surface="dark"
        className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col bg-charcoal text-ivory transition-[width] duration-200 lg:flex", collapsed ? "w-16" : "w-60")}
      >
        <div className={cn("flex h-14 items-center border-b border-white/10", collapsed ? "justify-center" : "justify-between pl-5")}>
          {!collapsed && (
            <Link href="/admin" className="font-display text-xl tracking-tight text-white">
              Elite<span className="italic">Prop</span>Connect
            </Link>
          )}
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            aria-pressed={collapsed}
            className="grid size-11 place-items-center text-ivory/80 hover:text-white"
          >
            {collapsed ? <ChevronsRight aria-hidden className="size-4" /> : <ChevronsLeft aria-hidden className="size-4" />}
          </button>
        </div>
        {nav(collapsed)}
        {account(collapsed)}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header data-surface="dark" className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-charcoal px-2 text-ivory lg:hidden">
          <button type="button" onClick={() => setOpenAt(pathname)} aria-label="Open navigation" aria-expanded={open} className="grid size-11 place-items-center">
            <Menu aria-hidden className="size-5" />
          </button>
          <Link href="/admin" className="font-display text-xl text-white">
            Elite<span className="italic">Prop</span>Connect
          </Link>
        </header>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-black/50" onClick={() => setOpenAt(null)} />
            <div data-surface="dark" className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-charcoal text-ivory">
              <div className="flex h-14 items-center justify-between border-b border-white/10 pl-5 pr-1">
                <span className="font-display text-xl text-white">Menu</span>
                <button type="button" onClick={() => setOpenAt(null)} aria-label="Close navigation" className="grid size-11 place-items-center">
                  <X aria-hidden className="size-5" />
                </button>
              </div>
              {nav(false)}
              {account(false)}
            </div>
          </div>
        )}
        <main id="main" className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}

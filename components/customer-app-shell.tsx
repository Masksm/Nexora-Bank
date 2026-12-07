"use client";

import { useEffect, useState, type ReactNode, type MouseEvent } from "react";
import type { SupportedLocale } from "@/lib/locale";
import { pageText } from "@/lib/page-translations";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FloatingSupportButton } from "@/components/floating-support-button";
import {
  Activity, ArrowLeftRight, Bell, Building2, CalendarClock, ChevronRight, Headset,
  CircleHelp, CreditCard, FileText, Home, Menu, PiggyBank,
  Settings2, ShieldCheck, Users, Wallet, X,
} from "lucide-react";

type NavItem = { label: string; href: string; icon: typeof Home };

const primary: NavItem[] = [
  { label: "Home", href: "/dashboard", icon: Home },
  { label: "Activity", href: "/dashboard/analytics", icon: Activity },
  { label: "Transfer", href: "/dashboard/transfers", icon: ArrowLeftRight },
  { label: "Cards", href: "/dashboard/cards", icon: CreditCard },
  { label: "Settings", href: "/dashboard/settings", icon: Settings2 },
];

const more: NavItem[] = [
  { label: "Accounts", href: "/dashboard/accounts", icon: Wallet },
  { label: "Beneficiaries", href: "/dashboard/beneficiaries", icon: Users },
  { label: "Transactions", href: "/dashboard/transactions", icon: FileText },
  { label: "Statements", href: "/dashboard/statements", icon: FileText },

  { label: "Scheduled transfers", href: "/dashboard/scheduled-transfers", icon: CalendarClock },
  { label: "Savings goals", href: "/dashboard/savings", icon: PiggyBank },
  { label: "Notifications", href: "/dashboard/notifications", icon: Bell },
  { label: "Security", href: "/dashboard/security", icon: ShieldCheck },
  { label: "Help centre", href: "/dashboard/help", icon: CircleHelp },
];

function isActive(pathname: string, href: string) {
  return href === "/dashboard" ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

export function CustomerAppShell({ children, locale }: { children: ReactNode; locale: SupportedLocale }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const t = (value: string) => pageText(locale, value);
  useEffect(() => { setMenuOpen(false); setPendingPath(null); }, [pathname, queryString, locale]);

  function handleNavigationClick(event: MouseEvent<HTMLDivElement>) {
    if (pendingPath || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    const destination = new URL(anchor.href, window.location.href);
    if (destination.origin !== window.location.origin || (destination.pathname === pathname && destination.search === (queryString ? `?${queryString}` : ""))) return;
    setPendingPath(destination.pathname + destination.search);
  }

  const navLink = (item: NavItem, compact = false) => {
    const Icon = item.icon;
    const active = isActive(pathname, item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={() => setMenuOpen(false)}
        onMouseEnter={() => router.prefetch(item.href)}
        onTouchStart={() => router.prefetch(item.href)}
        onFocus={() => router.prefetch(item.href)}
        className={`nexora-nav-link${active ? " is-active" : ""}${compact ? " is-compact" : ""}`}
        aria-current={active ? "page" : undefined}
      >
        <Icon size={compact ? 20 : 18} strokeWidth={active ? 2.4 : 1.9} />
        <span>{t(item.label)}</span>
        {compact && <ChevronRight size={15} className="nexora-nav-chevron" />}
      </Link>
    );
  };

  return (
    <div className={`nexora-app${pendingPath ? " is-navigating" : ""}`} onClickCapture={handleNavigationClick} aria-busy={Boolean(pendingPath)}>
      {pendingPath && <div className="nexora-navigation-loading" role="status" aria-live="polite"><span className="nexora-navigation-spinner" /> <span>{t("Loading page…")}</span></div>}
      <aside className="nexora-desktop-rail">
        <Link href="/dashboard" className="nexora-wordmark" aria-label="Nexora Bank home">
          <span className="nexora-brand-mark">N</span>
          <span>NEXORA <b>BANK</b></span>
        </Link>
        <div className="nexora-rail-caption">{t("YOUR BANK")}</div>
        <nav className="nexora-rail-links" aria-label="Customer navigation">
          {primary.map((item) => navLink(item))}
        </nav>
        <div className="nexora-rail-caption nexora-rail-more-caption">{t("MORE SERVICES")}</div>
        <nav className="nexora-rail-links">
          {more.map((item) => navLink(item))}
        </nav>
        <div className="nexora-rail-foot">
          <span className="nexora-secure-dot" />
          <span>{t("Protected Nexora session")}</span>
        </div>
      </aside>

      <div className="nexora-app-column">
        <header className="nexora-mobile-header">
          <Link href="/dashboard" className="nexora-wordmark" aria-label="Nexora Bank home">
            <span className="nexora-brand-mark">N</span>
            <span>NEXORA <b>BANK</b></span>
          </Link>
          <div className="nexora-mobile-actions">
            <Link href="/dashboard/notifications" className="nexora-header-icon" aria-label="Notifications">
              <Bell size={19} />
            </Link>
            <Link href="/dashboard/help" className="nexora-header-icon" aria-label="Customer support" title="Customer support">
              <Headset size={21} />
            </Link>
          </div>
        </header>

        <div className="nexora-page-content">{children}</div>

        <nav className="nexora-bottom-nav" aria-label={t("Main navigation")}>
          {primary.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href);
            return (
              <Link key={item.href} href={item.href} onMouseEnter={() => router.prefetch(item.href)} onTouchStart={() => router.prefetch(item.href)} onFocus={() => router.prefetch(item.href)} className={active ? "is-active" : ""} aria-current={active ? "page" : undefined}>
                <span className="nexora-bottom-icon"><Icon size={20} strokeWidth={active ? 2.4 : 1.8} /></span>
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
          <button type="button" onClick={() => setMenuOpen(true)} aria-label={t("More navigation options")} aria-expanded={menuOpen}>
            <span className="nexora-bottom-icon"><Menu size={20} /></span>
            <span>{t("More")}</span>
          </button>
        </nav>
        <FloatingSupportButton />
      </div>

      {menuOpen && (
        <div className="nexora-menu-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMenuOpen(false); }}>
          <section className="nexora-menu-sheet" role="dialog" aria-modal="true" aria-labelledby="nexora-menu-title">
            <div className="nexora-menu-heading">
              <div><span>{t("EXPLORE NEXORA")}</span><h2 id="nexora-menu-title">{t("More services")}</h2></div>
              <button type="button" onClick={() => setMenuOpen(false)} aria-label={t("Close menu")}><X size={20} /></button>
            </div>
            <div className="nexora-menu-grid">{more.map((item) => navLink(item, true))}</div>
            <Link href="/dashboard/settings" onClick={() => setMenuOpen(false)} className="nexora-menu-settings">
              <Settings2 size={17} /> {t("Account preferences")} <ChevronRight size={15} />
            </Link>
          </section>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bookmark,
  CalendarDays,
  Database,
  Download,
  Home,
  LogOut,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

const NAV_ITEMS = [
  { href: "/", label: "Deck", icon: Home },
  { href: "/bookmarks", label: "Bookmark", icon: Bookmark },
  { href: "/immersion", label: "Immersion", icon: CalendarDays },
  { href: "/browse", label: "Browse", icon: Database },
  { href: "/import", label: "Import", icon: Download },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [pendingBookmarks, setPendingBookmarks] = useState(0);
  const [authEnabled, setAuthEnabled] = useState(false);

  useEffect(() => {
    if (pathname.startsWith("/login")) return;
    let active = true;
    fetch("/api/auth/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.enabled) {
          setAuthEnabled(true);
        }
      })
      .catch(() => {});

    function refreshCount() {
      fetch("/api/inbox?status=pending")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data?.counts) {
            setPendingBookmarks(Number(data.counts.pendingTotal ?? 0));
          }
        })
        .catch(() => {});
    }

    refreshCount();
    window.addEventListener("ngapal:bookmark-added", refreshCount);
    window.addEventListener("ngapal:note-added", refreshCount);
    return () => {
      active = false;
      window.removeEventListener("ngapal:bookmark-added", refreshCount);
      window.removeEventListener("ngapal:note-added", refreshCount);
    };
  }, [pathname]);

  if (pathname.startsWith("/login")) {
    return null;
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      {/* Desktop Top Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--background)]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between md:grid md:grid-cols-[1fr_auto_1fr] gap-4">
          <Link href="/" className="flex items-center gap-2.5 tracking-tight group md:justify-self-start">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-bold font-editorial shadow-xs">
              覚
            </span>
            <span className="text-base font-bold font-editorial tracking-tight">
              Ngapal Jepang
            </span>
          </Link>

          <nav className="hidden md:flex items-center justify-center gap-1 md:justify-self-center">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/" ||
                    pathname.startsWith("/decks") ||
                    pathname.startsWith("/study") ||
                    pathname.startsWith("/learn")
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--surface-muted)] text-[var(--foreground)] font-semibold"
                      : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]/60"
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? "text-[var(--accent)]" : ""}`} />
                  <span>{item.label}</span>
                  {item.href === "/bookmarks" && pendingBookmarks > 0 && (
                    <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-bold tabular-nums leading-none">
                      {pendingBookmarks > 99 ? "99+" : pendingBookmarks}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0 md:justify-self-end">
            {authEnabled && (
              <button
                type="button"
                onClick={handleLogout}
                title="Kunci / Keluar"
                aria-label="Kunci / Keluar"
                className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] flex items-center justify-center text-[var(--muted)] hover:text-rose-500 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              title={
                theme === "dark"
                  ? "Ganti ke Light Mode"
                  : "Ganti ke Dark Mode"
              }
              aria-label={
                theme === "dark"
                  ? "Ganti ke Light Mode"
                  : "Ganti ke Dark Mode"
              }
              className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (Thumb-friendly) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md">
        <div className="grid grid-cols-6 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/" || pathname.startsWith("/decks") || pathname.startsWith("/study")
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                  active
                    ? "text-[var(--accent)] font-semibold"
                    : "text-[var(--muted)]"
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="w-5 h-5" />
                  {item.href === "/bookmarks" && pendingBookmarks > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[9px] font-bold flex items-center justify-center tabular-nums leading-none">
                      {pendingBookmarks > 99 ? "99+" : pendingBookmarks}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}

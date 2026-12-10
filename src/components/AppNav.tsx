"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bookmark,
  CalendarDays,
  Database,
  Download,
  Ellipsis,
  Home,
  LogOut,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { BrandLogo } from "@/components/BrandLogo";
import { NavbarSeasonalAccent } from "@/components/NavbarSeasonalAccent";

const NAV_ITEMS = [
  { href: "/", label: "Koleksi", icon: Home },
  { href: "/bookmarks", label: "Tersimpan", icon: Bookmark },
  { href: "/immersion", label: "Materi", icon: CalendarDays },
  { href: "/browse", label: "Cari", icon: Database },
  { href: "/import", label: "Impor", icon: Download },
  { href: "/settings", label: "Pengaturan", icon: Settings },
];

export function AppNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme, seasonalTheme, performanceMode } = useTheme();
  const canRenderSeasonal = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const hydratedTheme = canRenderSeasonal ? theme : "dark";
  const [pendingBookmarks, setPendingBookmarks] = useState(0);
  const [bookmarkPulse, setBookmarkPulse] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const prevPendingRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [authEnabled, setAuthEnabled] = useState(false);
  const isLoginRoute = pathname.startsWith("/login");
  const sheenRectRef = useRef<DOMRect | null>(null);

  useEffect(() => {
    if (isLoginRoute) return;
    let active = true;
    fetch("/api/auth/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.enabled) {
          setAuthEnabled(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isLoginRoute]);

  useEffect(() => {
    if (isLoginRoute) return;
    let active = true;

    function refreshCount() {
      fetch("/api/inbox?countsOnly=true")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data?.counts) {
            const nextCount = Number(data.counts.pendingTotal ?? 0);
            if (
              prevPendingRef.current !== null &&
              nextCount > prevPendingRef.current
            ) {
              setBookmarkPulse(true);
              if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
              pulseTimerRef.current = setTimeout(() => {
                if (active) setBookmarkPulse(false);
              }, 6000);
            }
            prevPendingRef.current = nextCount;
            setPendingBookmarks(nextCount);
          }
        })
        .catch(() => {});
    }

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("ngapal:inbox-sync");
        channel.onmessage = () => refreshCount();
      }
    } catch {}

    refreshCount();
    const onFocusOrVis = () => {
      if (!document.hidden) refreshCount();
    };
    const onLocalSync = () => {
      refreshCount();
      try {
        channel?.postMessage({ type: "inbox-updated" });
      } catch {}
    };
    window.addEventListener("focus", onFocusOrVis);
    document.addEventListener("visibilitychange", onFocusOrVis);
    window.addEventListener("ngapal:bookmark-added", onLocalSync);
    window.addEventListener("ngapal:note-added", onLocalSync);
    return () => {
      active = false;
      try {
        channel?.close();
      } catch {}
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      window.removeEventListener("focus", onFocusOrVis);
      document.removeEventListener("visibilitychange", onFocusOrVis);
      window.removeEventListener("ngapal:bookmark-added", onLocalSync);
      window.removeEventListener("ngapal:note-added", onLocalSync);
    };
  }, [isLoginRoute]);

  if (isLoginRoute) {
    return null;
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  function handlePointerEnter(e: React.PointerEvent<HTMLElement>) {
    if (performanceMode) return;
    sheenRectRef.current = e.currentTarget.getBoundingClientRect();
  }

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    if (performanceMode) return;
    const rect =
      sheenRectRef.current ?? e.currentTarget.getBoundingClientRect();
    sheenRectRef.current = rect;
    e.currentTarget.style.setProperty("--lg-x", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--lg-y", `${e.clientY - rect.top}px`);
    e.currentTarget.style.setProperty("--lg-active", "1");
  }

  function handlePointerLeave(e: React.PointerEvent<HTMLElement>) {
    sheenRectRef.current = null;
    e.currentTarget.style.setProperty("--lg-active", "0");
  }

  return (
    <>
      {/* Desktop Top Floating Liquid Glass Header */}
      <header className="sticky top-3 z-30 px-3 sm:px-4 pointer-events-none">
        <div className="relative max-w-5xl mx-auto pointer-events-auto">
          <NavbarSeasonalAccent
            seasonalTheme={canRenderSeasonal ? seasonalTheme : "none"}
            layer="back"
            performanceMode={performanceMode}
          />
          <NavbarSeasonalAccent
            seasonalTheme={canRenderSeasonal ? seasonalTheme : "none"}
            layer="front"
            performanceMode={performanceMode}
          />
          <div
            onPointerEnter={handlePointerEnter}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            className="relative liquid-glass px-3 sm:px-4 h-14 rounded-full flex items-center justify-between gap-2 lg:gap-3 overflow-hidden"
          >
            <span aria-hidden="true" className="liquid-glass-sheen" />

          <Link
            href="/"
            aria-label="Ngapal Jepang"
            className="relative z-10 flex items-center pl-0.5 sm:pl-1 shrink-0 group liquid-glass-press"
          >
            <BrandLogo className="h-6 lg:h-7 w-auto transition-transform duration-200 group-hover:scale-[1.02]" />
          </Link>

          <nav
            aria-label="Navigasi utama"
            className="relative z-10 hidden md:flex items-center justify-center gap-0.5 p-1 rounded-full bg-black/[0.04] dark:bg-white/[0.05] border border-black/[0.05] dark:border-white/[0.08] min-w-0"
          >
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
                  aria-current={active ? "page" : undefined}
                  className={`liquid-glass-pill flex items-center gap-1 lg:gap-1.5 px-2 lg:px-3 py-1.5 rounded-full text-[12px] lg:text-[13px] font-medium whitespace-nowrap ${
                    active
                      ? "liquid-glass-pill-active text-[var(--foreground)] font-semibold"
                      : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-white/45 dark:hover:bg-white/10"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 transition-colors ${
                      active ? "text-[var(--accent)]" : ""
                    }`}
                  />
                  <span>{item.label}</span>
                  {item.href === "/bookmarks" && pendingBookmarks > 0 && (
                    <span
                      className={`relative ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums leading-none shadow-xs transition-colors ${
                        bookmarkPulse
                          ? "bg-emerald-500 text-white animate-bounce"
                          : "bg-[var(--accent)] text-[var(--accent-fg)]"
                      }`}
                    >
                      {bookmarkPulse && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-75"
                        />
                      )}
                      <span className="relative">
                        {pendingBookmarks > 99 ? "99+" : pendingBookmarks}
                      </span>
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="relative z-10 flex items-center gap-1.5 shrink-0">
            {authEnabled && (
              <button
                type="button"
                onClick={handleLogout}
                title="Kunci / Keluar"
                aria-label="Kunci / Keluar"
                className="liquid-glass-press w-8 h-8 rounded-full border border-black/[0.08] dark:border-white/[0.14] bg-white/75 dark:bg-white/[0.11] hover:bg-white/95 dark:hover:bg-white/[0.18] flex items-center justify-center text-[var(--muted)] hover:text-rose-500 dark:hover:text-rose-400"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              title={
                hydratedTheme === "dark"
                  ? "Ganti ke mode terang"
                  : "Ganti ke mode gelap"
              }
              aria-label={
                hydratedTheme === "dark"
                  ? "Ganti ke Light Mode"
                  : "Ganti ke Dark Mode"
              }
              className="liquid-glass-press w-8 h-8 rounded-full border border-black/[0.08] dark:border-white/[0.14] bg-white/75 dark:bg-white/[0.11] hover:bg-white/95 dark:hover:bg-white/[0.18] flex items-center justify-center text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              {hydratedTheme === "dark" ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
          </div>
        </div>
      </header>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Navigasi bawah"
        className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-3 z-40"
      >
        <div className="relative">
          <NavbarSeasonalAccent
            seasonalTheme={canRenderSeasonal ? seasonalTheme : "none"}
            layer="back"
            performanceMode={performanceMode}
          />
          <NavbarSeasonalAccent
            seasonalTheme={canRenderSeasonal ? seasonalTheme : "none"}
            layer="front"
            performanceMode={performanceMode}
          />
          {moreOpen && (
            <div
              id="mobile-more-nav"
              className="absolute bottom-full right-0 z-20 mb-2 min-w-48 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-xl"
            >
              {NAV_ITEMS.slice(3).map((item) => {
                const Icon = item.icon;
                const active = pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={
                      "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-[var(--surface-muted)] " +
                      (active ? "text-[var(--accent)]" : "text-[var(--foreground)]")
                    }
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          )}
          <div
            onPointerEnter={handlePointerEnter}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            className="relative overflow-hidden rounded-[28px] liquid-glass"
          >
            <span aria-hidden="true" className="liquid-glass-sheen" />
            <div className="relative z-10 grid h-[68px] grid-cols-4 gap-1 px-1.5 py-1.5">
              {NAV_ITEMS.slice(0, 3).map((item) => {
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
                    onClick={() => setMoreOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={
                      "liquid-glass-pill flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[11px] font-medium " +
                      (active
                        ? "liquid-glass-pill-active text-[var(--accent)] font-semibold"
                        : "text-[var(--muted)] hover:text-[var(--foreground)]")
                    }
                  >
                    <span className="relative inline-flex"><Icon className="h-[19px] w-[19px]" />
                      {item.href === "/bookmarks" && pendingBookmarks > 0 && (
                        <span
                          className={
                            "absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none tabular-nums shadow-xs " +
                            (bookmarkPulse
                              ? "bg-emerald-500 text-white animate-bounce"
                              : "bg-[var(--accent)] text-[var(--accent-fg)]")
                          }
                        >
                          {pendingBookmarks > 99 ? "99+" : pendingBookmarks}
                        </span>
                      )}
                    </span><span>{item.label}</span>
                  </Link>
                );
              })}
              <button
                type="button"
                aria-label="Lainnya"
                aria-haspopup="true"
                aria-expanded={moreOpen}
                aria-controls="mobile-more-nav"
                onClick={() => setMoreOpen((open) => !open)}
                className={
                  "liquid-glass-pill flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[20px] text-[11px] font-medium " +
                  (moreOpen || NAV_ITEMS.slice(3).some((item) => pathname.startsWith(item.href))
                    ? "liquid-glass-pill-active text-[var(--accent)] font-semibold"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]")
                }
              >
                <Ellipsis className="h-[19px] w-[19px]" />
                <span>Lainnya</span>
              </button>
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}

import React, { Suspense } from "react";
import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Serif_JP } from "next/font/google";
import "./globals.css";
import { AppNav } from "@/components/AppNav";
import { ConfirmDialogProvider } from "@/components/ConfirmDialogProvider";
import { FloatingAddButton } from "@/components/FloatingAddButton";
import { FuriganaProvider } from "@/components/FuriganaProvider";
import { SakuraBackdrop } from "@/components/SakuraBackdrop";
import { ThemeProvider } from "@/components/ThemeProvider";
import { TtsProvider } from "@/components/TtsProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const notoSerifJp = Noto_Serif_JP({
  variable: "--font-noto-serif-jp",
  weight: ["500", "700"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Deck - Ngapal Jepang",
    template: "%s - Ngapal Jepang",
  },
  description:
    "Aplikasi flashcard bahasa Jepang yang menggabungkan FSRS fleksibel ala Anki, mode belajar bebas ala Knowt, dan pustaka Bunpou terstruktur.",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('ngapal:theme');var d=t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.add(d?'dark':'light');if(localStorage.getItem('ngapal:perf-mode')==='true'){document.documentElement.classList.add('perf-mode');}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${notoSerifJp.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-[var(--background)] text-[var(--foreground)] relative">
        <ThemeProvider>
          <SakuraBackdrop />
          <FuriganaProvider>
            <TtsProvider>
              <ConfirmDialogProvider>
                <Suspense
                  fallback={
                    <div className="sticky top-3 z-30 px-3 sm:px-4">
                      <div className="max-w-5xl mx-auto h-14 rounded-full liquid-glass" />
                    </div>
                  }
                >
                  <AppNav />
                </Suspense>
                <main className="relative z-10 flex-1 w-full max-w-5xl mx-auto px-4 pt-6 pb-24 md:pb-12">
                  {children}
                </main>
                <Suspense fallback={null}>
                  <FloatingAddButton />
                </Suspense>
              </ConfirmDialogProvider>
            </TtsProvider>
          </FuriganaProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

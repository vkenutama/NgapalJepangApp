export type TermSortKey =
  | "newest"
  | "due_asc"
  | "mastery_asc"
  | "lapses_desc"
  | "oldest"
  | "alpha_asc";

export const TERM_SORT_OPTIONS: { value: TermSortKey; label: string }[] = [
  { value: "newest", label: "Urut: Terbaru" },
  { value: "due_asc", label: "Urut: Due Terdekat" },
  { value: "mastery_asc", label: "Urut: Penguasaan Terburuk" },
  { value: "lapses_desc", label: "Urut: Paling Sering Miss" },
  { value: "oldest", label: "Urut: Terlama" },
  { value: "alpha_asc", label: "Urut: Abjad (A–Z)" },
];

export interface SortableCardMeta {
  state: number;
  due: string;
  reps?: number;
  lapses?: number;
  masteryScore?: number;
  suspended?: boolean;
}

export function isCardDueNow(
  card: SortableCardMeta | undefined,
  now = new Date()
): boolean {
  if (!card || card.suspended || card.state === 0) return false;
  return new Date(card.due).getTime() <= now.getTime();
}

export function isCardWeak(card: SortableCardMeta | undefined): boolean {
  if (!card || card.state === 0) return false;
  return (card.masteryScore ?? 0) < 40 || (card.lapses ?? 0) >= 1;
}

export function formatDueStatus(
  card: SortableCardMeta | undefined,
  now = new Date()
): {
  label: string;
  shortLabel: string | null;
  isDueNow: boolean;
  badgeClass: string;
} {
  if (!card || card.state === 0) {
    return {
      label: "Belum dijadwalkan",
      shortLabel: null,
      isDueNow: false,
      badgeClass:
        "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400",
    };
  }
  if (card.suspended) {
    return {
      label: "Ditunda",
      shortLabel: "Ditunda",
      isDueNow: false,
      badgeClass:
        "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400",
    };
  }

  const diffMs = new Date(card.due).getTime() - now.getTime();
  if (diffMs <= 0) {
    return {
      label: "Due sekarang",
      shortLabel: "Due sekarang",
      isDueNow: true,
      badgeClass:
        "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    };
  }

  const diffMins = Math.round(diffMs / 60000);
  if (diffMins < 60) {
    const mins = Math.max(1, diffMins);
    return {
      label: `Due ${mins} mnt lagi`,
      shortLabel: `${mins} mnt`,
      isDueNow: false,
      badgeClass:
        "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    };
  }

  const diffHours = Math.round(diffMs / 3600000);
  if (diffHours < 24) {
    return {
      label: `Due ${diffHours} jam lagi`,
      shortLabel: `${diffHours} jam`,
      isDueNow: false,
      badgeClass:
        "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    };
  }

  const diffDays = Math.round(diffMs / 86400000);
  if (diffDays <= 1) {
    return {
      label: "Due besok",
      shortLabel: "Besok",
      isDueNow: false,
      badgeClass:
        "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
    };
  }
  if (diffDays < 30) {
    return {
      label: `Due ${diffDays} hari lagi`,
      shortLabel: `${diffDays} hari`,
      isDueNow: false,
      badgeClass:
        "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    };
  }

  const diffMonths = Math.max(1, Math.round(diffDays / 30));
  return {
    label: `Due ${diffMonths} bln lagi`,
    shortLabel: `${diffMonths} bln`,
    isDueNow: false,
    badgeClass:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  };
}

export function sortNoteItems<
  T extends { createdAt?: string; cards: SortableCardMeta[] },
>(items: T[], sortBy: TermSortKey, getLabel: (item: T) => string): T[] {
  const copy = [...items];
  copy.sort((a, b) => {
    const ca = a.cards[0];
    const cb = b.cards[0];

    switch (sortBy) {
      case "oldest": {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return ta - tb;
      }
      case "due_asc": {
        const aScheduled = ca && ca.state !== 0;
        const bScheduled = cb && cb.state !== 0;
        if (aScheduled !== bScheduled) return aScheduled ? -1 : 1;
        if (aScheduled && bScheduled) {
          return new Date(ca.due).getTime() - new Date(cb.due).getTime();
        }
        return 0;
      }
      case "mastery_asc": {
        const ma = ca?.masteryScore ?? 0;
        const mb = cb?.masteryScore ?? 0;
        if (ma !== mb) return ma - mb;
        return (cb?.lapses ?? 0) - (ca?.lapses ?? 0);
      }
      case "lapses_desc": {
        const la = ca?.lapses ?? 0;
        const lb = cb?.lapses ?? 0;
        if (la !== lb) return lb - la;
        return (ca?.masteryScore ?? 0) - (cb?.masteryScore ?? 0);
      }
      case "alpha_asc":
        return getLabel(a).localeCompare(getLabel(b), "ja");
      case "newest":
      default: {
        if (a.createdAt && b.createdAt) {
          return (
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        }
        return 0;
      }
    }
  });
  return copy;
}

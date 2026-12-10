import { Languages, ScrollText, Sparkles } from "lucide-react";

/** Shared vocabulary for deck categories and the notes inside them. */
export function getTypeAppearance(kind: string) {
  if (kind === "bunpou") {
    return {
      label: "Bunpou",
      description: "Tata bahasa",
      color: "text-indigo-500 dark:text-indigo-400",
      surface: "bg-indigo-500/[0.07]",
      Icon: ScrollText,
    };
  }
  if (kind === "kotoba") {
    return {
      label: "Kotoba",
      description: "Kosakata",
      color: "text-sky-500 dark:text-sky-400",
      surface: "bg-sky-500/[0.07]",
      Icon: Languages,
    };
  }
  return {
    label: "Campuran",
    description: "Tipe khusus",
    color: "text-emerald-500 dark:text-emerald-400",
    surface: "bg-emerald-500/[0.07]",
    Icon: Sparkles,
  };
}

export function TypeIcon({ kind, name, plain = false }: { kind: string; name?: string; plain?: boolean }) {
  const appearance = getTypeAppearance(kind);
  const label = ["bunpou", "kotoba"].includes(kind)
    ? appearance.label
    : (name ?? appearance.label);
  const Icon = appearance.Icon;
  return (
    <span
      role="img"
      aria-label={`Tipe kartu: ${label}`}
      title={`${label} · ${appearance.description}`}
      className={`inline-flex size-7 shrink-0 items-center justify-center ${appearance.color} ${plain ? "" : `rounded-lg ${appearance.surface}`}`}
    >
      <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

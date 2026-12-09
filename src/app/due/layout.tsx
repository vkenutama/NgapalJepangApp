import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Due & Kartu Baru",
};

export default function DueCardsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tambah Cepat",
};

export default function QuickAddLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

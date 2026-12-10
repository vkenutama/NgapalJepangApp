import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cari & Kelola",
};

export default function BrowseLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

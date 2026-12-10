import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Materi Belajar",
};

export default function ImmersionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

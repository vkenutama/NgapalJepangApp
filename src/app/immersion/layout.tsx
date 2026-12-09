import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Immersion",
};

export default function ImmersionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

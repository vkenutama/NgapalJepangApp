import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Bunpou",
};

export default function BunpouLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

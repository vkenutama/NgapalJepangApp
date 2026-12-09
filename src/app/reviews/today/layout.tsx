import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Review Hari Ini",
};

export default function TodayReviewsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

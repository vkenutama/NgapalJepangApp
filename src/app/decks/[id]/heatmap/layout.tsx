import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const deck = await prisma.deck.findUnique({
      where: { id },
      select: { name: true },
    });
    return { title: deck?.name ? `Heatmap ${deck.name}` : "Heatmap" };
  } catch {
    return { title: "Heatmap" };
  }
}

export default function DeckHeatmapLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

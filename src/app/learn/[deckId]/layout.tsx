import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ deckId: string }>;
}): Promise<Metadata> {
  const { deckId } = await params;
  try {
    const deck = await prisma.deck.findUnique({
      where: { id: deckId },
      select: { name: true },
    });
    return {
      title: deck?.name ? `Belajar Terpandu ${deck.name}` : "Belajar Terpandu",
    };
  } catch {
    return { title: "Belajar Terpandu" };
  }
}

export default function LearnLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

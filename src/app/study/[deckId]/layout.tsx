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
    return { title: deck?.name ? `Belajar ${deck.name}` : "Belajar" };
  } catch {
    return { title: "Belajar" };
  }
}

export default function StudyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

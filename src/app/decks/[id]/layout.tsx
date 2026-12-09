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
    return { title: deck?.name ? `Deck ${deck.name}` : "Deck" };
  } catch {
    return { title: "Deck" };
  }
}

export default function DeckDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

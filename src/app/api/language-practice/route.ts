import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import { getDeckTemplateMap } from "@/lib/deck-template-db";
import {
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { parseFieldsJson } from "@/lib/types";
import { parseNoteConfig } from "@/lib/card-config";
import { stripFurigana } from "@/lib/furigana";
import {
  guidedTasks,
  makeTasks,
  skillLabels,
  type LanguageSkill,
  type Word,
} from "@/lib/language-practice";

const GROUP_SIZE = 3;
const EXTRA_LIMIT = 3;
const include = { note: { include: { noteType: true } } } as const;
type Card = Prisma.CardGetPayload<{ include: typeof include }>;

async function wordsFor(cards: Card[]) {
  const templates = await getDeckTemplateMap([
    ...new Set(cards.map((c) => c.deckId)),
  ]);
  return cards.flatMap((card): Word[] => {
    const fields = parseFieldsJson(card.note.fieldsJson);
    const roles = resolveStudyFieldRoles(
      card.note.noteType,
      fields,
      parseDeckCardTemplate(templates.get(card.deckId) ?? null),
      parseNoteConfig(card.note.cardConfigJson),
    );
    const word = stripFurigana(fields[roles.frontField] || "").trim();
    const meaning = fields[roles.meaningField]?.trim();
    if (!word || !meaning || !/[ぁ-んァ-ン一-龯]/u.test(word)) return [];
    return [
      {
        cardId: card.id,
        word,
        meaning,
        reading: fields[roles.readingField] || "",
        context: fields[roles.contextField] || "",
      },
    ];
  });
}

export async function GET(req: Request) {
  await ensureDefaults();
  const q = new URL(req.url).searchParams;
  const mode = q.get("mode");
  const deck = q.get("deckId");
  const explicit = q.get("deckIds")?.split(",").filter(Boolean);
  const decks = explicit?.length
    ? explicit
    : deck && deck !== "all"
      ? await getDescendantDeckIds(deck)
      : null;
  const ids = q.get("cardIds")?.split(",").filter(Boolean);
  const where = {
    suspended: false,
    ...(decks && { deckId: { in: decks } }),
    ...(ids?.length && { id: { in: ids } }),
  };
  if (mode === "guided") {
    const after = q.get("after");
    const notes = await prisma.note.findMany({
      where: { cards: { some: where }, ...(after && { id: { gt: after } }) },
      orderBy: { id: "asc" },
      take: GROUP_SIZE + 1,
      select: {
        id: true,
        cards: { where, orderBy: { direction: "asc" }, take: 1, include },
      },
    });
    const group = notes.slice(0, GROUP_SIZE);
    const words = await wordsFor(group.flatMap((n) => n.cards));
    return Response.json({
      words,
      tasks: guidedTasks(words),
      next: notes.length > GROUP_SIZE ? group[group.length - 1].id : null,
    });
  }
  if (mode !== "weak" && mode !== "supplement")
    return Response.json({ error: "Mode tidak valid." }, { status: 400 });
  const deckFilter = decks ? JSON.stringify(decks) : null;
  const cardFilter = ids?.length ? JSON.stringify(ids) : null;
  const pending = await prisma.$queryRaw<
    { cardId: string; skill: LanguageSkill }[]
  >`
    SELECT cardId, skill FROM (
      SELECT a.*, ROW_NUMBER() OVER (PARTITION BY a.cardId, a.skill ORDER BY a.createdMs DESC, a.rowid DESC) AS position
      FROM LanguagePracticeAttempt a JOIN Card c ON c.id = a.cardId
      WHERE c.suspended = 0
        AND (${deckFilter} IS NULL OR c.deckId IN (SELECT value FROM json_each(${deckFilter})))
        AND (${cardFilter} IS NULL OR c.id IN (SELECT value FROM json_each(${cardFilter})))
    ) WHERE position = 1 AND outcome IN ('assisted','again')
    ORDER BY createdMs, cardId, skill LIMIT ${EXTRA_LIMIT}`;
  const cards = pending.length
    ? await prisma.card.findMany({
        where: { ...where, id: { in: pending.map((p) => p.cardId) } },
        include,
      })
    : [];
  const tasks = makeTasks(await wordsFor(cards));
  const selected = pending.flatMap((p) =>
    tasks.filter((t) => t.cardId === p.cardId && t.skill === p.skill),
  );
  if (mode === "weak") {
    const candidates = await prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM Card c LEFT JOIN LanguagePracticeAttempt a ON c.id = a.cardId
      WHERE c.suspended = 0
        AND (${deckFilter} IS NULL OR c.deckId IN (SELECT value FROM json_each(${deckFilter})))
        AND (${cardFilter} IS NULL OR c.id IN (SELECT value FROM json_each(${cardFilter})))
      GROUP BY c.id ORDER BY COUNT(a.id), c.due LIMIT 4`;
    const sample = await prisma.card.findMany({
      where: { ...where, id: { in: candidates.map((c) => c.id) } },
      include,
    });
    const seen = sample.length
      ? await prisma.$queryRaw<{ cardId: string; skill: string }[]>`
      SELECT DISTINCT cardId, skill FROM LanguagePracticeAttempt WHERE cardId IN (SELECT value FROM json_each(${JSON.stringify(sample.map((c) => c.id))}))`
      : [];
    const probe = makeTasks(await wordsFor(sample)).find(
      (t) => !seen.some((s) => s.cardId === t.cardId && s.skill === t.skill),
    );
    if (probe) selected.push(probe);
  }
  return Response.json({ words: [], tasks: selected, next: null });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (
    !body ||
    typeof body.id !== "string" ||
    !/^[\w-]{8,80}$/.test(body.id) ||
    typeof body.cardId !== "string" ||
    typeof body.skill !== "string" ||
    !Object.hasOwn(skillLabels, body.skill) ||
    !["independent", "assisted", "again"].includes(body.outcome)
  ) {
    return Response.json(
      { error: "Hasil latihan tidak valid." },
      { status: 400 },
    );
  }
  await ensureDefaults();
  const card = await prisma.card.findFirst({
    where: { id: body.cardId, suspended: false },
    select: { id: true },
  });
  if (!card)
    return Response.json({ error: "Kartu tidak tersedia." }, { status: 404 });
  await prisma.$executeRaw`INSERT INTO LanguagePracticeAttempt (id, cardId, skill, outcome, createdMs)
    VALUES (${body.id}, ${card.id}, ${body.skill}, ${body.outcome}, ${Date.now()}) ON CONFLICT(id) DO NOTHING`;
  return Response.json({ saved: true });
}

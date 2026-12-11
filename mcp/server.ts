import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../src/generated/prisma";
import { upgradeCardConfigSchema } from "../src/lib/schema-upgrades.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  BUILTIN_BASIC_FIELDS,
  BUILTIN_BUNPOU_FIELDS,
  BUILTIN_KOTOBA_FIELDS,
  buildSearchText,
  parseFieldDefsJson,
  type NoteFields,
} from "../src/lib/types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

if (!process.env.DATABASE_URL) {
  const dbPath = path.join(projectRoot, "prisma", "dev.db");
  process.env.DATABASE_URL = `file:${dbPath}`;
}

const prisma = new PrismaClient();

let defaultsEnsured = false;

async function ensureDefaults() {
  if (defaultsEnsured) return;

  await prisma.appSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      requestRetention: 0.92,
      maximumInterval: 365,
      enableFuzz: true,
      dailyNewLimit: 20,
      dailyReviewLimit: 200,
    },
  });

  await prisma.noteType.upsert({
    where: { name: "Bunpou" },
    update: {},
    create: {
      name: "Bunpou",
      kind: "bunpou",
      fieldsJson: JSON.stringify(BUILTIN_BUNPOU_FIELDS),
      frontField: "pattern",
      backField: "meaning",
      isBuiltin: true,
    },
  });

  await prisma.noteType.upsert({
    where: { name: "Kotoba" },
    update: {},
    create: {
      name: "Kotoba",
      kind: "kotoba",
      fieldsJson: JSON.stringify(BUILTIN_KOTOBA_FIELDS),
      frontField: "word",
      backField: "meaning",
      isBuiltin: true,
    },
  });

  await prisma.noteType.upsert({
    where: { name: "Basic" },
    update: {},
    create: {
      name: "Basic",
      kind: "custom",
      fieldsJson: JSON.stringify(BUILTIN_BASIC_FIELDS),
      frontField: "front",
      backField: "back",
      isBuiltin: true,
    },
  });

  defaultsEnsured = true;
}

function buildDeckPaths(
  decks: { id: string; name: string; parentId: string | null }[]
): Map<string, string> {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const cache = new Map<string, string>();

  function resolve(id: string, seen = new Set<string>()): string {
    const cached = cache.get(id);
    if (cached) return cached;
    const deck = byId.get(id);
    if (!deck) return "";
    if (!deck.parentId || seen.has(id)) {
      cache.set(id, deck.name);
      return deck.name;
    }
    seen.add(id);
    const parentPath = resolve(deck.parentId, seen);
    const full = parentPath ? `${parentPath}::${deck.name}` : deck.name;
    cache.set(id, full);
    return full;
  }

  for (const d of decks) resolve(d.id);
  return cache;
}

async function resolveNoteType(noteTypeId?: string, noteTypeName?: string) {
  if (noteTypeId) {
    return prisma.noteType.findUnique({ where: { id: noteTypeId } });
  }
  if (noteTypeName) {
    const all = await prisma.noteType.findMany();
    const target = noteTypeName.trim().toLowerCase();
    return (
      all.find((nt) => nt.name.toLowerCase() === target) ??
      all.find((nt) => nt.kind.toLowerCase() === target) ??
      null
    );
  }
  return null;
}

function jsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

const server = new McpServer({
  name: "ngapal-jepang",
  version: "0.1.0",
});

server.registerTool(
  "list_decks",
  {
    description:
      "List all flashcard decks and subdecks in Ngapal Jepang with their hierarchy path, category, and card/note counts.",
    inputSchema: {
      search: z
        .string()
        .optional()
        .describe("Optional case-insensitive filter on deck name or path."),
    },
  },
  async ({ search }) => {
    await ensureDefaults();
    const decks = await prisma.deck.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        _count: { select: { notes: true, cards: true } },
      },
    });
    const pathMap = buildDeckPaths(decks);
    const q = search?.trim().toLowerCase();

    const items = decks
      .map((d) => ({
        id: d.id,
        name: d.name,
        path: pathMap.get(d.id) ?? d.name,
        parentId: d.parentId,
        category: d.category,
        description: d.description,
        noteCount: d._count.notes,
        cardCount: d._count.cards,
      }))
      .filter((d) =>
        q
          ? d.name.toLowerCase().includes(q) ||
            d.path.toLowerCase().includes(q)
          : true
      );

    return jsonText({ decks: items });
  }
);

server.registerTool(
  "create_deck",
  {
    description:
      "Create a new deck or subdeck (by providing parentId) in Ngapal Jepang.",
    inputSchema: {
      name: z.string().min(1).describe("Name of the new deck or subdeck."),
      parentId: z
        .string()
        .optional()
        .describe("Optional parent deck ID to create a subdeck."),
      category: z
        .enum(["mixed", "bunpou", "kotoba"])
        .optional()
        .describe("Deck category (defaults to 'mixed')."),
      description: z.string().optional().describe("Optional deck description."),
    },
  },
  async ({ name, parentId, category, description }) => {
    await ensureDefaults();
    if (parentId) {
      const parent = await prisma.deck.findUnique({ where: { id: parentId } });
      if (!parent) {
        return {
          isError: true,
          content: [
            { type: "text", text: `Parent deck '${parentId}' not found.` },
          ],
        };
      }
    }

    const deck = await prisma.deck.create({
      data: {
        name: name.trim(),
        parentId: parentId || null,
        category: category ?? "mixed",
        description: description?.trim() || null,
      },
    });

    return jsonText({ deck });
  }
);

server.registerTool(
  "list_note_types",
  {
    description:
      "List available NoteTypes (e.g., Kotoba, Bunpou, Basic) and their field definitions.",
    inputSchema: {},
  },
  async () => {
    await ensureDefaults();
    const noteTypes = await prisma.noteType.findMany({
      orderBy: { createdAt: "asc" },
    });
    return jsonText({
      noteTypes: noteTypes.map((nt) => ({
        id: nt.id,
        name: nt.name,
        kind: nt.kind,
        frontField: nt.frontField,
        backField: nt.backField,
        fields: parseFieldDefsJson(nt.fieldsJson),
      })),
    });
  }
);

server.registerTool(
  "search_notes",
  {
    description:
      "Search existing flashcards/notes by keyword or deckId to avoid duplicates or inspect contents.",
    inputSchema: {
      query: z.string().optional().describe("Keyword to search in fields/tags."),
      deckId: z
        .string()
        .optional()
        .describe("Optional deck ID (includes its subdecks)."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Maximum results (default 20, max 100)."),
    },
  },
  async ({ query, deckId, limit }) => {
    await ensureDefaults();
    let deckIds: string[] | undefined;

    if (deckId) {
      const allDecks = await prisma.deck.findMany({
        select: { id: true, parentId: true },
      });
      const children = new Map<string, string[]>();
      for (const d of allDecks) {
        if (d.parentId) {
          const arr = children.get(d.parentId) ?? [];
          arr.push(d.id);
          children.set(d.parentId, arr);
        }
      }
      const visited = new Set<string>();
      const queue = [deckId];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        if (visited.has(curr)) continue;
        visited.add(curr);
        for (const kid of children.get(curr) ?? []) {
          if (!visited.has(kid)) queue.push(kid);
        }
      }
      deckIds = Array.from(visited);
    }

    const q = query?.trim().toLowerCase();
    const notes = await prisma.note.findMany({
      where: {
        ...(deckIds ? { deckId: { in: deckIds } } : {}),
        ...(q ? { searchText: { contains: q } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit ?? 20,
      include: {
        deck: { select: { id: true, name: true } },
        noteType: { select: { id: true, name: true } },
      },
    });

    return jsonText({
      notes: notes.map((n) => ({
        id: n.id,
        deckId: n.deckId,
        deckName: n.deck.name,
        noteTypeId: n.noteTypeId,
        noteTypeName: n.noteType.name,
        fields: JSON.parse(n.fieldsJson) as Record<string, string>,
        tags: n.tags,
      })),
    });
  }
);

server.registerTool(
  "add_note",
  {
    description:
      "Add a single flashcard note (with optional reverse card) to a deck. Call list_decks and list_note_types first to get valid IDs and field keys. Furigana format: 漢字[かんじ].",
    inputSchema: {
      deckId: z.string().min(1).describe("Target deck ID."),
      noteTypeId: z
        .string()
        .optional()
        .describe("NoteType ID (optional if noteTypeName is provided)."),
      noteTypeName: z
        .string()
        .optional()
        .describe("NoteType name/kind e.g. 'Kotoba', 'Bunpou', 'Basic'."),
      fields: z
        .record(z.string(), z.string())
        .describe("Key-value map matching the NoteType's field keys."),
      tags: z.string().optional().describe("Comma-separated tags."),
      createReverse: z
        .boolean()
        .optional()
        .describe("Also create a reverse card (Back -> Front)."),
    },
  },
  async ({ deckId, noteTypeId, noteTypeName, fields, tags, createReverse }) => {
    await ensureDefaults();
    const deck = await prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) {
      return {
        isError: true,
        content: [{ type: "text", text: `Deck '${deckId}' not found.` }],
      };
    }

    const noteType = await resolveNoteType(noteTypeId, noteTypeName);
    if (!noteType) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: "NoteType not found. Provide a valid noteTypeId or noteTypeName (Kotoba, Bunpou, Basic).",
          },
        ],
      };
    }

    const cleanTags = (tags ?? "").trim();
    const cleanFields: NoteFields = fields;

    const note = await prisma.note.create({
      data: {
        deckId,
        noteTypeId: noteType.id,
        fieldsJson: JSON.stringify(cleanFields),
        tags: cleanTags,
        searchText: buildSearchText(cleanFields, cleanTags),
        cards: {
          create: createReverse
            ? [
                { deckId, direction: "forward" },
                { deckId, direction: "reverse" },
              ]
            : [{ deckId, direction: "forward" }],
        },
      },
      include: { cards: { select: { id: true, direction: true } } },
    });

    return jsonText({
      note: {
        id: note.id,
        deckId: note.deckId,
        noteTypeId: note.noteTypeId,
        fields: cleanFields,
        tags: note.tags,
        cards: note.cards,
      },
    });
  }
);

server.registerTool(
  "add_notes_batch",
  {
    description:
      "Add multiple flashcard notes in a single batch to a deck. Furigana format: 漢字[かんじ].",
    inputSchema: {
      deckId: z.string().min(1).describe("Target deck ID."),
      noteTypeId: z
        .string()
        .optional()
        .describe("NoteType ID (optional if noteTypeName is provided)."),
      noteTypeName: z
        .string()
        .optional()
        .describe("NoteType name/kind e.g. 'Kotoba', 'Bunpou', 'Basic'."),
      items: z
        .array(
          z.object({
            fields: z.record(z.string(), z.string()),
            tags: z.string().optional(),
            createReverse: z.boolean().optional(),
          })
        )
        .min(1)
        .max(200)
        .describe("Array of notes to create (max 200 per call)."),
    },
  },
  async ({ deckId, noteTypeId, noteTypeName, items }) => {
    await ensureDefaults();
    const deck = await prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) {
      return {
        isError: true,
        content: [{ type: "text", text: `Deck '${deckId}' not found.` }],
      };
    }

    const noteType = await resolveNoteType(noteTypeId, noteTypeName);
    if (!noteType) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: "NoteType not found. Provide a valid noteTypeId or noteTypeName (Kotoba, Bunpou, Basic).",
          },
        ],
      };
    }

    const createdIds = await prisma.$transaction(async (tx) => {
      const ids: string[] = [];
      for (const item of items) {
        const cleanTags = (item.tags ?? "").trim();
        const created = await tx.note.create({
          data: {
            deckId,
            noteTypeId: noteType.id,
            fieldsJson: JSON.stringify(item.fields),
            tags: cleanTags,
            searchText: buildSearchText(item.fields, cleanTags),
            cards: {
              create: item.createReverse
                ? [
                    { deckId, direction: "forward" },
                    { deckId, direction: "reverse" },
                  ]
                : [{ deckId, direction: "forward" }],
            },
          },
          select: { id: true },
        });
        ids.push(created.id);
      }
      return ids;
    });

    return jsonText({
      createdCount: createdIds.length,
      noteIds: createdIds,
    });
  }
);

server.registerTool(
  "list_bookmarks",
  {
    description:
      "List Kotoba and Bunpou items currently saved in Bookmarks (before they are moved to an FSRS study deck).",
    inputSchema: {
      kind: z
        .enum(["all", "kotoba", "bunpou"])
        .optional()
        .describe("Filter by kind (default 'all')."),
      status: z
        .enum(["pending", "promoted", "all"])
        .optional()
        .describe("Filter by status (default 'pending')."),
      query: z.string().optional().describe("Optional search keyword."),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  async ({ kind, status, query, limit }) => {
    const k = kind ?? "all";
    const s = status ?? "pending";
    const q = query?.trim().toLowerCase();

    const items = await prisma.inboxItem.findMany({
      where: {
        ...(k === "kotoba" || k === "bunpou" ? { kind: k } : {}),
        ...(s === "pending" || s === "promoted" ? { status: s } : {}),
        ...(q
          ? {
              OR: [
                { term: { contains: q } },
                { reading: { contains: q } },
                { meaning: { contains: q } },
                { example: { contains: q } },
                { notes: { contains: q } },
                { tags: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit ?? 50,
    });

    return jsonText({ items });
  }
);

server.registerTool(
  "add_bookmark",
  {
    description:
      "Save one or more Kotoba or Bunpou items found online into Bookmarks without adding them to an FSRS deck yet. Furigana format: 漢字[かんじ].",
    inputSchema: {
      items: z
        .array(
          z.object({
            kind: z.enum(["kotoba", "bunpou"]),
            term: z.string().min(1).describe("Word (Kotoba) or grammar pattern (Bunpou)."),
            reading: z.string().optional().describe("Reading/kana (Kotoba) or connection/setsuzoku (Bunpou)."),
            subLabel: z.string().optional().describe("Part of speech (Kotoba) or JLPT level (Bunpou)."),
            meaning: z.string().optional(),
            example: z.string().optional().describe("Example sentence (supports 漢字[かんじ])."),
            notes: z.string().optional(),
            sourceUrl: z.string().optional(),
            tags: z.string().optional().describe("Comma-separated tags."),
          })
        )
        .min(1)
        .max(200),
    },
  },
  async ({ items }) => {
    const created = await prisma.$transaction(
      items.map((item) =>
        prisma.inboxItem.create({
          data: {
            kind: item.kind,
            term: item.term.trim(),
            reading: (item.reading ?? "").trim(),
            subLabel: (item.subLabel ?? "").trim(),
            meaning: (item.meaning ?? "").trim(),
            example: (item.example ?? "").trim(),
            notes: (item.notes ?? "").trim(),
            sourceUrl: (item.sourceUrl ?? "").trim(),
            tags: (item.tags ?? "").trim(),
          },
        })
      )
    );

    return jsonText({
      createdCount: created.length,
      items: created,
    });
  }
);

server.registerTool(
  "promote_bookmark_to_deck",
  {
    description:
      "Convert pending Bookmark items into real FSRS flashcards inside a target deck.",
    inputSchema: {
      itemIds: z.array(z.string().min(1)).min(1).max(200),
      deckId: z.string().min(1).describe("Target deck ID."),
      createReverse: z.boolean().optional(),
    },
  },
  async ({ itemIds, deckId, createReverse }) => {
    await ensureDefaults();
    const deck = await prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) {
      return {
        isError: true,
        content: [{ type: "text", text: `Deck '${deckId}' not found.` }],
      };
    }

    const [kotobaType, bunpouType] = await Promise.all([
      prisma.noteType.findUnique({ where: { name: "Kotoba" } }),
      prisma.noteType.findUnique({ where: { name: "Bunpou" } }),
    ]);

    if (!kotobaType || !bunpouType) {
      return {
        isError: true,
        content: [{ type: "text", text: "Built-in NoteTypes not found." }],
      };
    }

    const inboxItems = await prisma.inboxItem.findMany({
      where: { id: { in: itemIds } },
    });

    if (inboxItems.length === 0) {
      return {
        isError: true,
        content: [{ type: "text", text: "No matching Inbox items found." }],
      };
    }

    const results = await prisma.$transaction(async (tx) => {
      const promoted: { inboxId: string; noteId: string }[] = [];
      for (const item of inboxItems) {
        const isBunpou = item.kind === "bunpou";
        const noteTypeId = isBunpou ? bunpouType.id : kotobaType.id;
        const combinedNotes = [
          item.notes,
          item.sourceUrl ? `Sumber: ${item.sourceUrl}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        const fields: NoteFields = isBunpou
          ? {
              pattern: item.term,
              meaning: item.meaning,
              setsuzoku: item.reading,
              jlptLevel: item.subLabel,
              examples: item.example,
              nuance: combinedNotes,
            }
          : {
              word: item.term,
              reading: item.reading,
              meaning: item.meaning,
              partOfSpeech: item.subLabel,
              contextSentence: item.example,
              notes: combinedNotes,
            };

        const note = await tx.note.create({
          data: {
            deckId,
            noteTypeId,
            fieldsJson: JSON.stringify(fields),
            tags: item.tags,
            searchText: buildSearchText(fields, item.tags),
            cards: {
              create: createReverse
                ? [
                    { deckId, direction: "forward" },
                    { deckId, direction: "reverse" },
                  ]
                : [{ deckId, direction: "forward" }],
            },
          },
          select: { id: true },
        });

        await tx.inboxItem.update({
          where: { id: item.id },
          data: { status: "promoted", promotedNoteId: note.id },
        });

        promoted.push({ inboxId: item.id, noteId: note.id });
      }
      return promoted;
    });

    return jsonText({
      promotedCount: results.length,
      results,
    });
  }
);

server.registerTool(
  "list_immersion",
  {
    description:
      "List Dokkai (reading articles) and Douga (videos/listening) items with their scheduled date and completion status.",
    inputSchema: {
      kind: z.enum(["all", "dokkai", "douga"]).optional(),
      status: z.enum(["all", "pending", "completed"]).optional(),
      scheduledDate: z
        .string()
        .optional()
        .describe("Optional YYYY-MM-DD date filter."),
      query: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
  },
  async ({ kind, status, scheduledDate, query, limit }) => {
    const k = kind ?? "all";
    const s = status ?? "all";
    const q = query?.trim().toLowerCase();

    const items = await prisma.immersionItem.findMany({
      where: {
        ...(k === "dokkai" || k === "douga" ? { kind: k } : {}),
        ...(s === "pending"
          ? { completed: false }
          : s === "completed"
            ? { completed: true }
            : {}),
        ...(scheduledDate ? { scheduledDate: scheduledDate.trim() } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { content: { contains: q } },
                { translation: { contains: q } },
                { notes: { contains: q } },
                { tags: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: [{ completed: "asc" }, { scheduledDate: "asc" }, { createdAt: "desc" }],
      take: limit ?? 50,
    });

    return jsonText({ items });
  }
);

server.registerTool(
  "add_immersion",
  {
    description:
      "Save a Dokkai (reading article) or Douga (video/listening) item to the Immersion calendar & to-do list.",
    inputSchema: {
      kind: z.enum(["dokkai", "douga"]),
      title: z.string().min(1),
      jlptLevel: z.string().optional(),
      sourceUrl: z.string().optional(),
      content: z
        .string()
        .optional()
        .describe("Article text or video transcript (supports 漢字[かんじ] furigana)."),
      translation: z.string().optional(),
      notes: z.string().optional(),
      scheduledDate: z
        .string()
        .optional()
        .describe("Optional target date in YYYY-MM-DD format."),
      tags: z.string().optional(),
      quiz: z
        .array(
          z.object({
            question: z.string().min(1),
            answer: z.string().optional(),
          })
        )
        .optional(),
    },
  },
  async ({
    kind,
    title,
    jlptLevel,
    sourceUrl,
    content,
    translation,
    notes,
    scheduledDate,
    tags,
    quiz,
  }) => {
    const item = await prisma.immersionItem.create({
      data: {
        kind,
        title: title.trim(),
        jlptLevel: (jlptLevel ?? "").trim(),
        sourceUrl: (sourceUrl ?? "").trim(),
        content: (content ?? "").trim(),
        translation: (translation ?? "").trim(),
        notes: (notes ?? "").trim(),
        scheduledDate: (scheduledDate ?? "").trim(),
        tags: (tags ?? "").trim(),
        quizJson: quiz && quiz.length > 0 ? JSON.stringify(quiz) : "",
      },
    });

    return jsonText({ item });
  }
);

server.registerTool(
  "toggle_immersion_status",
  {
    description: "Check or uncheck an Immersion (Dokkai/Douga) item as completed.",
    inputSchema: {
      id: z.string().min(1),
      completed: z.boolean(),
    },
  },
  async ({ id, completed }) => {
    const existing = await prisma.immersionItem.findUnique({ where: { id } });
    if (!existing) {
      return {
        isError: true,
        content: [{ type: "text", text: `Immersion item '${id}' not found.` }],
      };
    }
    const item = await prisma.immersionItem.update({
      where: { id },
      data: {
        completed,
        completedAt: completed ? new Date() : null,
      },
    });
    return jsonText({ item });
  }
);

async function main() {
  await upgradeCardConfigSchema(prisma);
  const transport = new StdioServerTransport();
  let shuttingDown = false;

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;

    void server.close().finally(() => prisma.$disconnect()).catch((err) => {
      console.error("MCP server shutdown error:", err);
      process.exitCode = 1;
    });
  };

  await server.connect(transport);
  process.stdin.once("end", shutdown);
  process.stdin.once("close", shutdown);
  if (process.stdin.readableEnded || process.stdin.destroyed) shutdown();
}

main().catch((err) => {
  console.error("MCP server fatal error:", err);
  process.exit(1);
});

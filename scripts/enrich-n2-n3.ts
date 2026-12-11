import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import { GoogleGenAI } from "@google/genai";
import {
  POS_SHORT_MAP,
  buildSearchText,
  parseFieldsJson,
  type NoteFields,
} from "../src/lib/types";

type DeckFilter = "all" | "n2" | "n3";

interface CliOptions {
  deck: DeckFilter;
  batchSize: number;
  concurrency: number;
  model: string;
  limit: number | null;
  dryRun: boolean;
  resetCheckpoint: boolean;
  noBackup: boolean;
  help: boolean;
}

interface CheckpointData {
  processedIds: string[];
  failedIds: Record<string, string>;
  updatedAt: string;
}

interface NoteWorkItem {
  id: string;
  deckName: string;
  tags: string;
  fields: NoteFields;
}

interface EnrichedItem {
  id: string;
  word: string;
  reading: string;
  partOfSpeech: string;
  meaning: string;
  contextSentence: string;
  notes: string;
}

const VALID_POS = new Set(["N", "V1", "V5", "V3", "いA", "なA", "Adv", "Exp"]);
const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/;
const HTML_TAG_RE = /<\/?[a-z][^>]*>/i;

const CHECKPOINT_PATH = path.resolve(
  process.cwd(),
  "data",
  "enrich-n2-n3-checkpoint.json"
);
const DB_PATH = path.resolve(process.cwd(), "prisma", "dev.db");
const BACKUP_DIR = path.resolve(process.cwd(), "prisma", "backups");

const SYSTEM_INSTRUCTION = `Kamu adalah ahli leksikografi Bahasa Jepang (JLPT N3–N2) dan penutur Bahasa Indonesia yang sangat rapi dan teliti.
Tugasmu adalah menstandarkan dan melengkapi kartu kosakata (Kotoba) dari deck JLPT N2 dan N3 agar sesuai dengan format rekomendasi aplikasi Ngapal Jepang (seperti contoh N1 Day 1/3).

Aturan ketat untuk SETIAP field:
1. "id": Kembalikan PERSIS sama dengan id masukan. Jangan ubah atau hilangkan satu item pun.
2. "word":
   - Kata bahasa Jepang yang bersih (kanji/kana standar).
   - JANGAN masukkan tag HTML, kurung furigana "[...]", atau spasi varian berlebihan jika tidak perlu.
   - Jika masukan berupa pola/counter berawalan "～" atau "~" (misal di N3: ～を通して, ～っぱなし, ~回), pertahankan bentuk pola bersihnya dengan "～" standar (misal: "～を通して・～を通じて", "～っぱなし", "～回").
   - Untuk keigo dengan spasi varian (misal "なさいます なさる"), rapikan menjadi bentuk dasar atau bentuk umum yang jelas (misal "なさる" atau "なさる（なさいます）").
3. "reading":
   - WAJIB terisi dalam huruf hiragana murni (atau katakana murni jika kata serapan full katakana seperti エアコン → エアコン).
   - Jika ada beberapa cara baca yang valid, pisahkan dengan "・" (contoh: "あいだ・ま").
   - Jangan kosongkan, jangan masukkan kanji atau romaji.
4. "partOfSpeech":
   - WAJIB pilih SATU dari daftar persis ini: "N", "V1", "V5", "V3", "いA", "なA", "Adv", "Exp".
   - Gunakan "Exp" untuk ungkapan, konjungsi, partikel majemuk, counter/akhiran berawalan ～, atau frasa tetap.
5. "meaning":
   - Gunakan Bahasa Indonesia yang natural, akurat, dan jelas.
   - Perbaiki arti yang sebelumnya masih berupa bahasa Jepang (misal "します する" → arti Bahasa Indonesia untuk なさる yaitu "melakukan (bentuk hormat/sonkeigo dari する)") atau singkatan kasar ("Hp" → "Telepon genggam / ponsel", "PR" → "Pekerjaan rumah (PR)", "Ac" → "Penyejuk udara (AC)", "S2" → "Program pascasarjana / S2").
   - Jika kata memiliki 1 makna utama:
     "<Arti utama yang jelas>\n(Nuansa: <penjelasan singkat penggunaan, register, atau perbedaan dengan sinonim dalam Bahasa Indonesia>)"
   - Jika kata memiliki 2 atau lebih makna berbeda yang penting:
     "① <Arti pertama>\n(Nuansa: <nuansa makna 1>)\n\n② <Arti kedua>\n(Nuansa: <nuansa makna 2>)"
   - Jangan gunakan tag HTML.
6. "contextSentence":
   - WAJIB berisi kalimat contoh bahasa Jepang yang natural sesuai level JLPT kartu tersebut, diikuti baris baru ("\\n") dan terjemahan Bahasa Indonesia yang natural.
   - SETIAP kanji dalam kalimat Jepang WAJIB diberi furigana format kurung siku: 漢字[かんじ] (contoh: 毎日[まいにち]新[あたら]しい単語[たんご]を覚[おぼ]えます。).
   - DILARANG KERAS menulis furigana menempel tanpa kurung siku seperti "週末しゅうまつ" atau tag "<ruby>". Pastikan semua kanji punya "[...]" yang akurat (jika sebuah kalimat sebelumnya rusak seperti "週末しゅうまつに親したしい...", perbaiki total menjadi "週末[しゅうまつ]に親[した]しい...").
   - Jika "meaning" memiliki 2 makna bernomor (① dan ②), berikan 2 contoh kalimat bernomor yang cocok dengan format:
     "① <Kalimat Jepang 1 ber-furigana>\n<Terjemahan Indonesia 1>\n\n② <Kalimat Jepang 2 ber-furigana>\n<Terjemahan Indonesia 2>"
7. "notes":
   - Berikan catatan belajar ringkas & bermanfaat dalam Bahasa Indonesia (kolokasi umum dengan furigana 漢字[かんじ], pasangan 他動詞/自動詞, sinonim/antonim, atau rumus koneksi/setsuzoku jika itemnya adalah pola "～...").
   - Tidak boleh HTML.`;

const RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          word: { type: "string" },
          reading: { type: "string" },
          partOfSpeech: {
            type: "string",
            enum: ["N", "V1", "V5", "V3", "いA", "なA", "Adv", "Exp"],
          },
          meaning: { type: "string" },
          contextSentence: { type: "string" },
          notes: { type: "string" },
        },
        required: [
          "id",
          "word",
          "reading",
          "partOfSpeech",
          "meaning",
          "contextSentence",
          "notes",
        ],
      },
    },
  },
  required: ["items"],
};

function loadEnvFile(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function clamp(num: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, num));
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    deck: "all",
    batchSize: 20,
    concurrency: 3,
    model: "gemini-3.5-flash-lite",
    limit: null,
    dryRun: false,
    resetCheckpoint: false,
    noBackup: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--reset-checkpoint") {
      opts.resetCheckpoint = true;
    } else if (arg === "--no-backup") {
      opts.noBackup = true;
    } else if (arg.startsWith("--deck=")) {
      const val = arg.slice("--deck=".length).trim().toLowerCase();
      if (val === "all" || val === "n2" || val === "n3") {
        opts.deck = val;
      } else {
        throw new Error(`Nilai --deck tidak valid: "${val}". Gunakan all, n2, atau n3.`);
      }
    } else if (arg.startsWith("--batch-size=")) {
      const n = Number.parseInt(arg.slice("--batch-size=".length), 10);
      if (!Number.isFinite(n)) throw new Error("Nilai --batch-size harus angka.");
      opts.batchSize = clamp(n, 1, 50);
    } else if (arg.startsWith("--concurrency=")) {
      const n = Number.parseInt(arg.slice("--concurrency=".length), 10);
      if (!Number.isFinite(n)) throw new Error("Nilai --concurrency harus angka.");
      opts.concurrency = clamp(n, 1, 10);
    } else if (arg.startsWith("--model=")) {
      const val = arg.slice("--model=".length).trim();
      if (!val) throw new Error("Nilai --model tidak boleh kosong.");
      opts.model = val;
    } else if (arg.startsWith("--limit=")) {
      const n = Number.parseInt(arg.slice("--limit=".length), 10);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error("Nilai --limit harus angka > 0.");
      }
      opts.limit = n;
    } else {
      throw new Error(`Argumen tidak dikenal: ${arg}. Jalankan dengan --help untuk bantuan.`);
    }
  }

  return opts;
}

function printHelp(): void {
  console.log(`
Enrich & Standardisasi Kartu JLPT N2 & N3 (Ngapal Jepang)

Penggunaan:
  npm run enrich:n2-n3 -- [opsi]
  npx tsx scripts/enrich-n2-n3.ts [opsi]

Opsi:
  --deck=all|n2|n3        Target deck yang diproses (default: all)
  --batch-size=<1..50>    Jumlah kartu per request Gemini API (default: 20)
  --concurrency=<1..10>   Jumlah batch paralel sekaligus (default: 3)
  --model=<nama-model>    Model Gemini (default: gemini-3.5-flash-lite)
                          Alternatif: gemini-4-hydrogen, gemini-4-argon, dll.
  --limit=<n>             Batasi jumlah total kartu pada run ini (berguna untuk uji coba)
  --dry-run               Panggil API & validasi hasil tanpa menulis DB atau checkpoint
  --reset-checkpoint      Hapus checkpoint sebelumnya sebelum mulai
  --no-backup             Lewati backup otomatis prisma/dev.db
  -h, --help              Tampilkan bantuan ini

Prasyarat:
  Tambahkan GEMINI_API_KEY=... di file .env pada root project.

Contoh:
  npm run enrich:n2-n3 -- --deck=n3 --limit=10 --dry-run
  npm run enrich:n2-n3 -- --deck=n3
  npm run enrich:n2-n3 -- --deck=all --batch-size=20 --concurrency=3
`);
}

function loadCheckpoint(reset: boolean): CheckpointData {
  if (reset && fs.existsSync(CHECKPOINT_PATH)) {
    fs.unlinkSync(CHECKPOINT_PATH);
    console.log("Checkpoint sebelumnya dihapus (--reset-checkpoint).");
  }

  if (fs.existsSync(CHECKPOINT_PATH)) {
    try {
      const raw = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf8"));
      return {
        processedIds: Array.isArray(raw.processedIds) ? raw.processedIds : [],
        failedIds:
          raw.failedIds && typeof raw.failedIds === "object" ? raw.failedIds : {},
        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
      };
    } catch {
      console.warn("File checkpoint rusak, memulai checkpoint baru.");
    }
  }

  return {
    processedIds: [],
    failedIds: {},
    updatedAt: new Date().toISOString(),
  };
}

function saveCheckpoint(data: CheckpointData): void {
  fs.mkdirSync(path.dirname(CHECKPOINT_PATH), { recursive: true });
  data.updatedAt = new Date().toISOString();
  const tmpPath = `${CHECKPOINT_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, CHECKPOINT_PATH);
}

function formatTimestampForFile(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function createDatabaseBackup(prisma: PrismaClient): Promise<string> {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`Database tidak ditemukan di ${DB_PATH}`);
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  await prisma.$queryRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE);");
  const backupName = `dev.db.backup-${formatTimestampForFile(new Date())}.db`;
  const backupPath = path.join(BACKUP_DIR, backupName);
  fs.copyFileSync(DB_PATH, backupPath);
  return backupPath;
}

function normalizePos(raw: string): string | null {
  const trimmed = raw.trim();
  if (VALID_POS.has(trimmed)) return trimmed;
  const mapped = POS_SHORT_MAP[trimmed];
  if (mapped && VALID_POS.has(mapped)) return mapped;
  return null;
}

function validateAndSanitizeItem(
  item: Partial<EnrichedItem>,
  expectedIds: Set<string>
): { ok: true; data: EnrichedItem } | { ok: false; reason: string } {
  const id = typeof item.id === "string" ? item.id.trim() : "";
  if (!id || !expectedIds.has(id)) {
    return { ok: false, reason: `ID tidak cocok atau tidak dikenal: "${id}"` };
  }

  const word = typeof item.word === "string" ? item.word.trim() : "";
  const reading = typeof item.reading === "string" ? item.reading.trim() : "";
  const meaning = typeof item.meaning === "string" ? item.meaning.trim() : "";
  const contextSentence =
    typeof item.contextSentence === "string" ? item.contextSentence.trim() : "";
  const notes = typeof item.notes === "string" ? item.notes.trim() : "";
  const pos =
    typeof item.partOfSpeech === "string"
      ? normalizePos(item.partOfSpeech)
      : null;

  if (!word) return { ok: false, reason: "Field 'word' kosong." };
  if (/\[[^\]]+\]/.test(word)) {
    return { ok: false, reason: "Field 'word' masih mengandung bracket furigana [...]." };
  }
  if (!reading) return { ok: false, reason: "Field 'reading' kosong." };
  if (KANJI_RE.test(reading)) {
    return { ok: false, reason: "Field 'reading' masih mengandung Kanji." };
  }
  if (!pos) {
    return {
      ok: false,
      reason: `Field 'partOfSpeech' tidak valid: "${String(item.partOfSpeech)}"`,
    };
  }
  if (!meaning) return { ok: false, reason: "Field 'meaning' kosong." };
  if (!contextSentence) {
    return { ok: false, reason: "Field 'contextSentence' kosong." };
  }
  if (!contextSentence.includes("\n")) {
    return {
      ok: false,
      reason: "Field 'contextSentence' tidak memisahkan kalimat JP dan terjemahan dengan newline.",
    };
  }
  // If Japanese sentence contains kanji, require at least one bracket furigana
  if (KANJI_RE.test(contextSentence) && !/\[[^\]]+\]/.test(contextSentence)) {
    return {
      ok: false,
      reason: "Field 'contextSentence' memiliki kanji tanpa furigana [...].",
    };
  }

  for (const [k, v] of [
    ["word", word],
    ["reading", reading],
    ["meaning", meaning],
    ["contextSentence", contextSentence],
    ["notes", notes],
  ] as const) {
    if (HTML_TAG_RE.test(v)) {
      return { ok: false, reason: `Field '${k}' mengandung tag HTML.` };
    }
  }

  return {
    ok: true,
    data: {
      id,
      word,
      reading,
      partOfSpeech: pos,
      meaning,
      contextSentence,
      notes,
    },
  };
}

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return /429|500|502|503|504|rate.?limit|quota|timeout|econnreset|fetch failed|network/i.test(
    msg
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiWithRetry(
  ai: GoogleGenAI,
  model: string,
  batch: NoteWorkItem[],
  maxAttempts = 5
): Promise<EnrichedItem[]> {
  const payload = batch.map((item) => ({
    id: item.id,
    deck: item.deckName,
    tags: item.tags,
    currentFields: {
      word: item.fields.word ?? "",
      reading: item.fields.reading ?? "",
      meaning: item.fields.meaning ?? "",
      partOfSpeech: item.fields.partOfSpeech ?? "",
      contextSentence: item.fields.contextSentence ?? "",
      notes: item.fields.notes ?? "",
    },
  }));

  const inputPrompt = `Perbaiki dan lengkapi ${batch.length} kartu Kotoba berikut agar 100% sesuai format rekomendasi.
Kembalikan JSON sesuai schema dengan urutan dan "id" yang sama persis.

Data masukan:
${JSON.stringify(payload, null, 2)}`;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await ai.interactions.create({
        model,
        system_instruction: SYSTEM_INSTRUCTION,
        input: inputPrompt,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: RESPONSE_JSON_SCHEMA,
        },
      });

      const rawText = response.output_text;
      if (!rawText) {
        throw new Error("Respons Gemini tidak memiliki output_text.");
      }

      const parsed = JSON.parse(rawText) as { items?: Partial<EnrichedItem>[] };
      if (!parsed || !Array.isArray(parsed.items)) {
        throw new Error("Respons JSON tidak memiliki array 'items'.");
      }

      const expectedIds = new Set(batch.map((b) => b.id));
      const validItems: EnrichedItem[] = [];
      const errors: string[] = [];

      for (const rawItem of parsed.items) {
        const res = validateAndSanitizeItem(rawItem, expectedIds);
        if (res.ok) {
          validItems.push(res.data);
        } else {
          errors.push(
            `[${typeof rawItem.id === "string" ? rawItem.id : "?"}] ${res.reason}`
          );
        }
      }

      if (validItems.length === 0) {
        throw new Error(`Semua item gagal validasi: ${errors.join("; ")}`);
      }
      if (validItems.length < batch.length && attempt < maxAttempts) {
        throw new Error(
          `Hanya ${validItems.length}/${batch.length} item valid (${errors.slice(0, 3).join("; ")}). Mengulang batch...`
        );
      }

      return validItems;
    } catch (err) {
      lastError = err;
      const retryable =
        isRetryableError(err) ||
        (err instanceof Error &&
          /output_text|JSON|validasi|Mengulang batch/i.test(err.message));

      if (!retryable || attempt === maxAttempts) {
        throw err;
      }

      const baseDelayMs = Math.min(30000, 1500 * Math.pow(2, attempt - 1));
      const jitterMs = Math.floor(Math.random() * 800);
      const waitMs = baseDelayMs + jitterMs;
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn(
        `  [Retry ${attempt}/${maxAttempts}] ${errMsg} — tunggu ${Math.round(waitMs / 1000)}s`
      );
      await sleep(waitMs);
    }
  }

  throw lastError;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}j ${m}m ${s}d`;
  if (m > 0) return `${m}m ${s}d`;
  return `${s}d`;
}

async function main(): Promise<void> {
  loadEnvFile();

  let options: CliOptions;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ""
  ).trim();

  if (!apiKey) {
    console.error(`
ERROR: GEMINI_API_KEY belum ditemukan!

Silakan tambahkan API key Gemini Anda ke file .env di root project:
  GEMINI_API_KEY="AIza..."

Lalu coba uji dulu dengan:
  npm run enrich:n2-n3 -- --deck=n3 --limit=10 --dry-run
`);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  const ai = new GoogleGenAI({ apiKey });

  let stopping = false;
  process.on("SIGINT", () => {
    if (!stopping) {
      stopping = true;
      console.log(
        "\nSIGINT diterima — menyelesaikan batch yang sedang berjalan lalu menyimpan checkpoint..."
      );
    }
  });

  try {
    const targetNames =
      options.deck === "n2"
        ? ["N2"]
        : options.deck === "n3"
          ? ["N3"]
          : ["N2", "N3"];

    const decks = await prisma.deck.findMany({
      where: { name: { in: targetNames } },
      select: { id: true, name: true },
    });

    if (decks.length === 0) {
      throw new Error(`Deck target (${targetNames.join(", ")}) tidak ditemukan di database.`);
    }

    const deckIds = decks.map((d) => d.id);
    const notes = await prisma.note.findMany({
      where: { deckId: { in: deckIds } },
      include: { deck: { select: { name: true } } },
      orderBy: [{ deckId: "asc" }, { createdAt: "asc" }],
    });

    const checkpoint = loadCheckpoint(options.resetCheckpoint);
    const processedSet = new Set(checkpoint.processedIds);

    let pending: NoteWorkItem[] = notes
      .filter((n) => !processedSet.has(n.id))
      .map((n) => ({
        id: n.id,
        deckName: n.deck.name,
        tags: n.tags,
        fields: parseFieldsJson(n.fieldsJson),
      }));

    if (options.limit !== null) {
      pending = pending.slice(0, options.limit);
    }

    console.log("========================================");
    console.log("Enrich & Standardisasi Kartu N2 & N3");
    console.log("========================================");
    console.log(`Deck target   : ${targetNames.join(", ")}`);
    console.log(`Total di DB   : ${notes.length}`);
    console.log(`Sudah selesai : ${processedSet.size}`);
    console.log(`Akan diproses : ${pending.length}`);
    console.log(`Model         : ${options.model}`);
    console.log(`Batch size    : ${options.batchSize}`);
    console.log(`Concurrency   : ${options.concurrency}`);
    console.log(`Mode          : ${options.dryRun ? "DRY RUN (tanpa tulis DB)" : "LIVE UPDATE"}`);
    console.log("========================================\n");

    if (pending.length === 0) {
      console.log("Tidak ada kartu yang perlu diproses. Selesai!");
      return;
    }

    if (!options.dryRun && !options.noBackup) {
      const backupPath = await createDatabaseBackup(prisma);
      console.log(`Backup database tersimpan di: ${backupPath}\n`);
    }

    const batches: NoteWorkItem[][] = [];
    for (let i = 0; i < pending.length; i += options.batchSize) {
      batches.push(pending.slice(i, i + options.batchSize));
    }

    const startedAt = Date.now();
    let completedBatches = 0;
    let updatedNotes = 0;
    let failedNotes = 0;
    let nextBatchIndex = 0;

    // Serialize DB writes & checkpoint saves across concurrent workers
    let writeChain = Promise.resolve();
    const enqueueWrite = (fn: () => Promise<void>): Promise<void> => {
      const next = writeChain.then(fn, fn);
      writeChain = next;
      return next;
    };

    const worker = async (): Promise<void> => {
      while (!stopping) {
        const myIndex = nextBatchIndex++;
        if (myIndex >= batches.length) return;

        const batch = batches[myIndex];
        try {
          const enriched = await callGeminiWithRetry(ai, options.model, batch);
          const byId = new Map(enriched.map((item) => [item.id, item]));

          await enqueueWrite(async () => {
            if (options.dryRun) {
              console.log(`\n--- [DRY RUN] Batch ${myIndex + 1}/${batches.length} (${enriched.length} valid) ---`);
              for (const sample of enriched.slice(0, 3)) {
                console.log(JSON.stringify(sample, null, 2));
              }
              updatedNotes += enriched.length;
            } else {
              const sourceById = new Map(batch.map((b) => [b.id, b]));
              await prisma.$transaction(
                enriched.map((item) => {
                  const source = sourceById.get(item.id)!;
                  const nextFields: NoteFields = {
                    ...source.fields,
                    word: item.word,
                    reading: item.reading,
                    meaning: item.meaning,
                    partOfSpeech: item.partOfSpeech,
                    contextSentence: item.contextSentence,
                    notes: item.notes,
                  };
                  return prisma.note.update({
                    where: { id: item.id },
                    data: {
                      fieldsJson: JSON.stringify(nextFields),
                      searchText: buildSearchText(nextFields, source.tags),
                    },
                  });
                })
              );

              for (const b of batch) {
                if (byId.has(b.id)) {
                  processedSet.add(b.id);
                  delete checkpoint.failedIds[b.id];
                  updatedNotes++;
                } else {
                  checkpoint.failedIds[b.id] = "Item hilang atau gagal validasi dari respons batch";
                  failedNotes++;
                }
              }
              checkpoint.processedIds = Array.from(processedSet);
              saveCheckpoint(checkpoint);
            }
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          console.error(`Batch ${myIndex + 1}/${batches.length} GAGAL: ${reason}`);

          if (!options.dryRun) {
            await enqueueWrite(async () => {
              for (const b of batch) {
                checkpoint.failedIds[b.id] = reason;
                failedNotes++;
              }
              saveCheckpoint(checkpoint);
            });
          } else {
            failedNotes += batch.length;
          }
        }

        completedBatches++;
        const elapsedMs = Date.now() - startedAt;
        const avgPerBatch = elapsedMs / completedBatches;
        const remainingMs = avgPerBatch * (batches.length - completedBatches);
        console.log(
          `Progress: Batch ${completedBatches}/${batches.length} | Berhasil: ${updatedNotes} | Gagal: ${failedNotes} | ETA: ${formatDuration(remainingMs)}`
        );
      }
    };

    const workers = Array.from(
      { length: Math.min(options.concurrency, batches.length) },
      () => worker()
    );
    await Promise.all(workers);
    await writeChain;

    console.log("\n========================================");
    console.log(stopping ? "Dihentikan dengan aman." : "Proses selesai!");
    console.log(`Berhasil diproses : ${updatedNotes}`);
    console.log(`Gagal             : ${failedNotes}`);
    console.log(`Total waktu       : ${formatDuration(Date.now() - startedAt)}`);
    if (!options.dryRun) {
      console.log(`Checkpoint        : ${CHECKPOINT_PATH}`);
    }
    console.log("========================================");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

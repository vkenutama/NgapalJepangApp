import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { prisma } from "@/lib/prisma";
import { getSearchVariants, normalizeForKanaSearch } from "@/lib/search";
import type { NoteFields } from "@/lib/types";

const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/;

function stripFurigana(text: string): string {
  return text.replace(/\[[^\]]*\]/g, "").trim();
}

function safeParseFields(fieldsJson: string): NoteFields {
  try {
    const parsed = JSON.parse(fieldsJson);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

async function lookupLocalReading(term: string): Promise<string> {
  const variants = getSearchVariants(term);
  const normalized = normalizeForKanaSearch(stripFurigana(term));

  const [notes, inboxItems] = await Promise.all([
    prisma.note.findMany({
      where:
        variants.length > 0
          ? { OR: variants.map((v) => ({ searchText: { contains: v } })) }
          : undefined,
      take: 10,
      include: { noteType: { select: { frontField: true } } },
    }),
    prisma.inboxItem.findMany({
      where:
        variants.length > 0
          ? { OR: variants.map((v) => ({ term: { contains: v } })) }
          : undefined,
      take: 10,
    }),
  ]);

  for (const note of notes) {
    const fields = safeParseFields(note.fieldsJson);
    const noteTerm = stripFurigana(
      fields.word || fields.pattern || fields[note.noteType.frontField] || ""
    );
    const reading = stripFurigana(fields.reading || "");
    if (reading && normalizeForKanaSearch(noteTerm) === normalized) {
      return reading;
    }
  }

  for (const item of inboxItems) {
    const itemTerm = stripFurigana(item.term);
    const reading = stripFurigana(item.reading);
    if (reading && normalizeForKanaSearch(itemTerm) === normalized) {
      return reading;
    }
  }

  return "";
}

async function generateWithGemini(
  term: string,
  example: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return "";

  try {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = [
      "Berikan cara baca Hiragana yang tepat untuk kata/frasa bahasa Jepang berikut.",
      `Teks: ${term}`,
      example ? `Kalimat konteks: ${example}` : "",
      'Kembalikan HANYA JSON valid dengan format: {"reading": "cara_baca_hiragana"}',
      "Aturan:",
      "- Gunakan hanya huruf Hiragana (dan tanda panjang ー jika kata serapan katakana).",
      "- Jika tidak yakin, kembalikan string kosong.",
    ]
      .filter(Boolean)
      .join("\n");

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    const raw = (response.text ?? "").trim();
    const parsed = JSON.parse(raw) as { reading?: string };
    return typeof parsed.reading === "string" ? parsed.reading.trim() : "";
  } catch {
    return "";
  }
}

async function lookupWithJisho(term: string): Promise<string> {
  try {
    const res = await fetch(
      `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(term)}`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return "";
    const json = (await res.json()) as {
      data?: Array<{ japanese?: Array<{ word?: string; reading?: string }> }>;
    };
    const first = json?.data?.[0]?.japanese?.[0];
    return typeof first?.reading === "string" ? first.reading.trim() : "";
  } catch {
    return "";
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const term = String(body?.term ?? "").trim();
    const example = String(body?.example ?? "").trim();

    if (!term || !KANJI_RE.test(term)) {
      return NextResponse.json({ reading: "", source: null });
    }

    const localReading = await lookupLocalReading(term);
    if (localReading) {
      return NextResponse.json({ reading: localReading, source: "db" });
    }

    const geminiReading = await generateWithGemini(term, example);
    if (geminiReading) {
      return NextResponse.json({ reading: geminiReading, source: "gemini" });
    }

    const jishoReading = await lookupWithJisho(term);
    if (jishoReading) {
      return NextResponse.json({ reading: jishoReading, source: "jisho" });
    }

    return NextResponse.json({ reading: "", source: null });
  } catch (err) {
    console.error("POST /api/extension/reading error:", err);
    return NextResponse.json(
      { reading: "", source: null, error: "Gagal membuat cara baca" },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { classifyJapaneseScript } from "@/lib/japanese-ocr-parser";

export async function GET() {
  return NextResponse.json({
    geminiAvailable: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY belum dikonfigurasi di .env. Gunakan mode Offline OCR atau tambahkan GEMINI_API_KEY.",
      },
      { status: 400 }
    );
  }

  try {
    const body = await req.json();
    const imageBase64 = String(body.imageBase64 ?? "");
    const mimeType = String(body.mimeType ?? "image/png");
    const scriptFilter = String(body.scriptFilter ?? "all");

    if (!imageBase64) {
      return NextResponse.json(
        { error: "Gambar screenshot wajib dikirim." },
        { status: 400 }
      );
    }

    const base64Data = imageBase64.includes(",")
      ? imageBase64.split(",")[1]
      : imageBase64;

    const filterHint =
      scriptFilter === "kanji"
        ? "Focus especially on Kanji vocabulary words (and their furigana/readings)."
        : scriptFilter === "katakana"
          ? "Focus especially on Katakana loanwords/vocabulary."
          : scriptFilter === "hiragana"
            ? "Focus especially on Hiragana vocabulary words."
            : "Extract all Japanese vocabulary words (Kanji, Katakana, and Hiragana).";

    const prompt = [
      "You are a Japanese vocabulary extractor for a flashcard app.",
      "Read the screenshot carefully (supports horizontal or vertical text, furigana above kanji, menus, manga, or study notes).",
      filterHint,
      "Return ONLY a JSON array of objects with keys: expression (string, Japanese word in Kanji/Katakana/Hiragana), reading (string, Hiragana/Katakana reading if Kanji or known, else empty string), meaning (string, concise Indonesian or English meaning if visible or obvious, else empty string).",
      "Deduplicate identical words. Do not include markdown fences.",
    ].join(" ");

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return NextResponse.json(
        { error: `Gemini API gagal (${geminiRes.status}): ${errText.slice(0, 200)}` },
        { status: 502 }
      );
    }

    const data = await geminiRes.json();
    const rawText: string =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]";

    let parsed: Array<{
      expression?: string;
      reading?: string;
      meaning?: string;
    }> = [];

    try {
      const cleaned = rawText
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const json = JSON.parse(cleaned);
      if (Array.isArray(json)) parsed = json;
    } catch {
      return NextResponse.json(
        { error: "Format respons AI tidak valid. Coba ulangi atau gunakan Offline OCR." },
        { status: 502 }
      );
    }

    const items = parsed
      .map((entry, idx) => {
        const expression = String(entry.expression ?? "").trim();
        if (!expression) return null;
        return {
          id: `gemini-${Date.now()}-${idx}`,
          expression,
          reading: String(entry.reading ?? "").trim(),
          meaning: String(entry.meaning ?? "").trim(),
          scriptType: classifyJapaneseScript(expression),
          selected: true,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    return NextResponse.json({ items });
  } catch (err) {
    console.error("POST /api/ocr/screenshot error:", err);
    return NextResponse.json(
      { error: "Gagal memproses screenshot dengan AI Vision." },
      { status: 500 }
    );
  }
}

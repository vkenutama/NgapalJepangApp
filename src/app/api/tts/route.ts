import { NextRequest, NextResponse } from "next/server";
import {
  EdgeTtsUnavailableError,
  synthesizeTtsAudio,
  VoicevoxUnavailableError,
} from "@/lib/tts-server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    if (!rawText) {
      return NextResponse.json(
        { error: "Text is required" },
        { status: 400 }
      );
    }

    const engine = body.engine === "voicevox" ? "voicevox" : "edge";
    const text = rawText.slice(0, 500);
    const defaultSpeaker = engine === "edge" ? 1 : 2;
    const speakerId =
      body.speakerId !== undefined &&
      Number.isInteger(Number(body.speakerId)) &&
      Number(body.speakerId) >= 0
        ? Number(body.speakerId)
        : defaultSpeaker;

    const { buffer, contentType, cacheHit } = await synthesizeTtsAudio(
      engine,
      text,
      speakerId
    );

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(buffer.byteLength),
        "X-TTS-Cache": cacheHit ? "HIT" : "MISS",
        "X-TTS-Engine": engine,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (err) {
    if (err instanceof EdgeTtsUnavailableError) {
      return NextResponse.json(
        { error: "EDGE_TTS_UNAVAILABLE", message: err.message },
        { status: 503 }
      );
    }
    if (err instanceof VoicevoxUnavailableError) {
      return NextResponse.json(
        { error: "VOICEVOX_UNAVAILABLE", message: err.message },
        { status: 503 }
      );
    }
    console.error("POST /api/tts error:", err);
    return NextResponse.json(
      { error: "TTS synthesis failed" },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";
import {
  checkVoicevoxStatus,
  clearTtsCache,
  EDGE_JAPANESE_SPEAKERS,
} from "@/lib/tts-server";

export async function GET() {
  try {
    const voicevox = await checkVoicevoxStatus();
    return NextResponse.json({
      ...voicevox,
      edgeSpeakers: EDGE_JAPANESE_SPEAKERS,
    });
  } catch (err) {
    console.error("GET /api/tts/status error:", err);
    return NextResponse.json(
      {
        available: false,
        version: null,
        url: "http://127.0.0.1:50021",
        speakers: [],
        edgeSpeakers: EDGE_JAPANESE_SPEAKERS,
        cacheCount: 0,
        cacheSizeBytes: 0,
      },
      { status: 200 }
    );
  }
}

export async function DELETE() {
  try {
    const result = await clearTtsCache();
    return NextResponse.json(result);
  } catch (err) {
    console.error("DELETE /api/tts/status error:", err);
    return NextResponse.json(
      { error: "Failed to clear TTS cache" },
      { status: 500 }
    );
  }
}

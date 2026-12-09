import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";

export async function GET() {
  try {
    await ensureDefaults();
    const settings = await prisma.appSettings.findUnique({
      where: { id: "default" },
    });
    return NextResponse.json({ settings });
  } catch (err) {
    console.error("GET /api/settings error:", err);
    return NextResponse.json(
      { error: "Failed to load settings" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await ensureDefaults();
    const body = await req.json();

    const requestRetention =
      body.requestRetention !== undefined
        ? Math.min(0.99, Math.max(0.7, Number(body.requestRetention)))
        : undefined;
    const maximumInterval =
      body.maximumInterval !== undefined
        ? Math.min(3650, Math.max(7, Number(body.maximumInterval)))
        : undefined;
    const dailyNewLimit =
      body.dailyNewLimit !== undefined
        ? Math.min(500, Math.max(0, Number(body.dailyNewLimit)))
        : undefined;
    const dailyReviewLimit =
      body.dailyReviewLimit !== undefined
        ? Math.min(2000, Math.max(10, Number(body.dailyReviewLimit)))
        : undefined;
    const enableFuzz =
      body.enableFuzz !== undefined ? Boolean(body.enableFuzz) : undefined;
    const furiganaMode =
      body.furiganaMode !== undefined &&
      ["hover", "show", "hide"].includes(String(body.furiganaMode))
        ? String(body.furiganaMode)
        : undefined;
    const ttsEngine =
      body.ttsEngine !== undefined &&
      ["edge", "voicevox", "browser"].includes(String(body.ttsEngine))
        ? String(body.ttsEngine)
        : undefined;
    const ttsSpeakerId =
      body.ttsSpeakerId !== undefined &&
      Number.isInteger(Number(body.ttsSpeakerId)) &&
      Number(body.ttsSpeakerId) >= 0
        ? Number(body.ttsSpeakerId)
        : undefined;

    const settings = await prisma.appSettings.update({
      where: { id: "default" },
      data: {
        ...(requestRetention !== undefined ? { requestRetention } : {}),
        ...(maximumInterval !== undefined ? { maximumInterval } : {}),
        ...(dailyNewLimit !== undefined ? { dailyNewLimit } : {}),
        ...(dailyReviewLimit !== undefined ? { dailyReviewLimit } : {}),
        ...(enableFuzz !== undefined ? { enableFuzz } : {}),
        ...(furiganaMode !== undefined ? { furiganaMode } : {}),
        ...(ttsEngine !== undefined ? { ttsEngine } : {}),
        ...(ttsSpeakerId !== undefined ? { ttsSpeakerId } : {}),
      },
    });

    return NextResponse.json({ settings });
  } catch (err) {
    console.error("PATCH /api/settings error:", err);
    return NextResponse.json(
      { error: "Failed to update settings" },
      { status: 500 }
    );
  }
}

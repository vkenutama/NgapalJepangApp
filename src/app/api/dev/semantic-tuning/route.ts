import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  DEFAULT_SEMANTIC_TUNING,
  getSemanticModelInfo,
  getSemanticTuningConfig,
  gradeMeaningSemantic,
  resetSemanticTuningConfig,
  saveSemanticTuningConfig,
} from "@/lib/semantic-grader";

function isDevAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}

const configSchema = z.object({
  lexicalBypassThreshold: z.number().min(0.5).max(1),
  correctSimilarityThreshold: z.number().min(0.4).max(0.98),
  almostSimilarityThreshold: z.number().min(0.3).max(0.9),
  timeoutMs: z.number().int().min(1000).max(30000),
});

const postBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test"),
    cases: z
      .array(
        z.object({
          userInput: z.string(),
          targetMeaning: z.string(),
          notes: z.string().optional(),
          contextSentence: z.string().optional(),
        })
      )
      .min(1)
      .max(30),
    config: configSchema.optional(),
  }),
  z.object({
    action: z.literal("save"),
    config: configSchema,
  }),
  z.object({
    action: z.literal("reset"),
  }),
]);

export async function GET() {
  if (!isDevAllowed()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({
    config: getSemanticTuningConfig(),
    defaults: DEFAULT_SEMANTIC_TUNING,
    modelInfo: getSemanticModelInfo(),
  });
}

export async function POST(req: NextRequest) {
  if (!isDevAllowed()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const body = await req.json();
    const parsed = postBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Payload tuning tidak valid", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.action === "save") {
      const saved = saveSemanticTuningConfig(parsed.data.config);
      return NextResponse.json({
        config: saved,
        modelInfo: getSemanticModelInfo(),
      });
    }

    if (parsed.data.action === "reset") {
      const reset = resetSemanticTuningConfig();
      return NextResponse.json({
        config: reset,
        modelInfo: getSemanticModelInfo(),
      });
    }

    const { cases, config } = parsed.data;
    const results = [];
    for (const c of cases) {
      const t0 = Date.now();
      const res = await gradeMeaningSemantic({
        userInput: c.userInput,
        targetMeaning: c.targetMeaning,
        context:
          c.notes || c.contextSentence
            ? {
                ...(c.notes ? { notes: c.notes } : {}),
                ...(c.contextSentence
                  ? { contextSentence: c.contextSentence }
                  : {}),
              }
            : undefined,
        tuningOverride: config,
      });
      const latencyMs = Date.now() - t0;
      results.push({
        userInput: c.userInput,
        targetMeaning: c.targetMeaning,
        notes: c.notes,
        contextSentence: c.contextSentence,
        ...res,
        latencyMs,
      });
    }

    return NextResponse.json({
      results,
      modelInfo: getSemanticModelInfo(),
    });
  } catch (err) {
    console.error("POST /api/dev/semantic-tuning error:", err);
    return NextResponse.json(
      { error: "Gagal menjalankan tuning semantik" },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { gradeTypedAnswer } from "@/lib/answer-grader";
import {
  getSemanticModelInfo,
  getSemanticTuningConfig,
  gradeMeaningSemantic,
  warmupSemanticModel,
} from "@/lib/semantic-grader";

const gradeRequestSchema = z.object({
  userInput: z.string(),
  targetMeaning: z.string(),
  context: z
    .object({
      notes: z.string().optional(),
      contextSentence: z.string().optional(),
    })
    .optional(),
});

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  if (searchParams.get("warmup") === "1") {
    warmupSemanticModel();
  }
  return NextResponse.json(getSemanticModelInfo());
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = gradeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Payload userInput dan targetMeaning wajib valid" },
        { status: 400 }
      );
    }

    const { userInput, targetMeaning, context } = parsed.data;
    const tuning = getSemanticTuningConfig();
    const lexical = gradeTypedAnswer(userInput, targetMeaning, context);

    if (lexical.score >= tuning.lexicalBypassThreshold) {
      return NextResponse.json({
        ...lexical,
        modelInfo: getSemanticModelInfo(),
      });
    }

    const result = await gradeMeaningSemantic({
      userInput,
      targetMeaning,
      context,
    });

    return NextResponse.json({
      ...result,
      modelInfo: getSemanticModelInfo(),
    });
  } catch (err) {
    console.error("POST /api/study/grade-meaning error:", err);
    return NextResponse.json(
      { error: "Failed to grade meaning" },
      { status: 500 }
    );
  }
}

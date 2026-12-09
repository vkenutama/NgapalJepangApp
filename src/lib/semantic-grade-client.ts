import {
  gradeTypedAnswer,
  type AnswerGradeResult,
} from "@/lib/answer-grader";

export async function gradeMeaningHybrid(
  userInput: string,
  targetMeaning: string
): Promise<AnswerGradeResult> {
  const lexical = gradeTypedAnswer(userInput, targetMeaning);
  if (lexical.score >= 0.82 || !userInput.trim() || !targetMeaning.trim()) {
    return lexical;
  }

  try {
    const res = await fetch("/api/study/grade-meaning", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userInput, targetMeaning }),
    });
    if (!res.ok) {
      return { ...lexical, matchMethod: "lexical_fallback" };
    }
    const data = (await res.json()) as AnswerGradeResult;
    if (typeof data?.score === "number" && data?.verdict) {
      return data;
    }
    return { ...lexical, matchMethod: "lexical_fallback" };
  } catch {
    return { ...lexical, matchMethod: "lexical_fallback" };
  }
}

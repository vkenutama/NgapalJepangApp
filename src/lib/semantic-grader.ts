import fs from "fs";
import os from "os";
import path from "path";
import {
  extractCandidateMeanings,
  gradeTypedAnswer,
  normalizeText,
  type AnswerGradeResult,
} from "@/lib/answer-grader";

export const SEMANTIC_MODEL_ID = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";

export type SemanticModelStatus = "idle" | "loading" | "ready" | "error";

export interface SemanticTuningConfig {
  lexicalBypassThreshold: number;
  correctSimilarityThreshold: number;
  almostSimilarityThreshold: number;
  timeoutMs: number;
}

export const DEFAULT_SEMANTIC_TUNING: SemanticTuningConfig = {
  lexicalBypassThreshold: 0.82,
  correctSimilarityThreshold: 0.78,
  almostSimilarityThreshold: 0.62,
  timeoutMs: 8000,
};

function getCacheBaseDir(): string {
  return (
    process.env.NGAPAL_DATA_DIR?.trim() ||
    (process.env.VERCEL ? path.join(os.tmpdir(), "ngapal-jepang") : process.cwd())
  );
}

function getTuningFilePath(): string {
  return path.join(getCacheBaseDir(), ".cache", "semantic-tuning.json");
}

type FeatureExtractorFn = (
  text: string,
  options: { pooling: "mean"; normalize: true }
) => Promise<{ data: Float32Array | number[] }>;

interface SemanticGlobalState {
  status: SemanticModelStatus;
  errorMessage: string | null;
  extractorPromise: Promise<FeatureExtractorFn> | null;
  embeddingCache: Map<string, Float32Array>;
  tuningConfig: SemanticTuningConfig | null;
}

const globalForSemantic = globalThis as unknown as {
  __semanticGraderState?: SemanticGlobalState;
};

function getState(): SemanticGlobalState {
  if (!globalForSemantic.__semanticGraderState) {
    globalForSemantic.__semanticGraderState = {
      status: "idle",
      errorMessage: null,
      extractorPromise: null,
      embeddingCache: new Map(),
      tuningConfig: null,
    };
  }
  return globalForSemantic.__semanticGraderState;
}

function sanitizeTuningConfig(
  raw: Partial<SemanticTuningConfig> | null | undefined
): SemanticTuningConfig {
  const lexicalBypassThreshold = Math.min(
    1,
    Math.max(0.5, Number(raw?.lexicalBypassThreshold ?? DEFAULT_SEMANTIC_TUNING.lexicalBypassThreshold))
  );
  const almostSimilarityThreshold = Math.min(
    0.9,
    Math.max(0.3, Number(raw?.almostSimilarityThreshold ?? DEFAULT_SEMANTIC_TUNING.almostSimilarityThreshold))
  );
  const correctSimilarityThreshold = Math.min(
    0.98,
    Math.max(
      almostSimilarityThreshold + 0.04,
      Number(raw?.correctSimilarityThreshold ?? DEFAULT_SEMANTIC_TUNING.correctSimilarityThreshold)
    )
  );
  const timeoutMs = Math.min(
    30000,
    Math.max(1000, Math.round(Number(raw?.timeoutMs ?? DEFAULT_SEMANTIC_TUNING.timeoutMs)))
  );
  return {
    lexicalBypassThreshold,
    correctSimilarityThreshold,
    almostSimilarityThreshold,
    timeoutMs,
  };
}

export function getSemanticTuningConfig(): SemanticTuningConfig {
  const s = getState();
  if (s.tuningConfig) return s.tuningConfig;
  try {
    const tuningFilePath = getTuningFilePath();
    if (fs.existsSync(tuningFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(tuningFilePath, "utf8")) as Partial<SemanticTuningConfig>;
      s.tuningConfig = sanitizeTuningConfig(parsed);
      return s.tuningConfig;
    }
  } catch {
    // Fallback to defaults if config file is unreadable
  }
  s.tuningConfig = { ...DEFAULT_SEMANTIC_TUNING };
  return s.tuningConfig;
}

export function saveSemanticTuningConfig(
  next: Partial<SemanticTuningConfig>
): SemanticTuningConfig {
  const sanitized = sanitizeTuningConfig(next);
  const s = getState();
  s.tuningConfig = sanitized;
  const tuningFilePath = getTuningFilePath();
  fs.mkdirSync(path.dirname(tuningFilePath), { recursive: true });
  fs.writeFileSync(tuningFilePath, JSON.stringify(sanitized, null, 2), "utf8");
  return sanitized;
}

export function resetSemanticTuningConfig(): SemanticTuningConfig {
  const s = getState();
  s.tuningConfig = { ...DEFAULT_SEMANTIC_TUNING };
  try {
    const tuningFilePath = getTuningFilePath();
    if (fs.existsSync(tuningFilePath)) {
      fs.unlinkSync(tuningFilePath);
    }
  } catch {
    // Ignore unlink failure
  }
  return s.tuningConfig;
}

export function getSemanticModelInfo() {
  const s = getState();
  return {
    status: s.status,
    modelId: SEMANTIC_MODEL_ID,
    errorMessage: s.errorMessage,
    cachedTargets: s.embeddingCache.size,
  };
}

async function getExtractor(): Promise<FeatureExtractorFn> {
  const s = getState();
  if (s.extractorPromise) {
    return s.extractorPromise;
  }

  s.status = "loading";
  s.errorMessage = null;

  s.extractorPromise = (async () => {
    try {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.cacheDir = path.join(getCacheBaseDir(), ".cache", "huggingface");
      env.allowLocalModels = true;

      const extractor = (await pipeline(
        "feature-extraction",
        SEMANTIC_MODEL_ID,
        {
          dtype: "q8",
        }
      )) as unknown as FeatureExtractorFn;

      s.status = "ready";
      return extractor;
    } catch (err) {
      s.status = "error";
      s.errorMessage =
        err instanceof Error ? err.message : "Gagal memuat model semantik offline";
      s.extractorPromise = null;
      throw err;
    }
  })();

  return s.extractorPromise;
}

export function warmupSemanticModel(): void {
  const s = getState();
  if (s.status === "idle" || s.status === "error") {
    void getExtractor().catch(() => {
      // Error state is recorded in getState()
    });
  }
}

async function embedText(text: string): Promise<Float32Array> {
  const s = getState();
  const key = text.trim().toLowerCase();
  const cached = s.embeddingCache.get(key);
  if (cached) return cached;

  const extractor = await getExtractor();
  const output = await extractor(key, { pooling: "mean", normalize: true });
  const vec =
    output.data instanceof Float32Array
      ? output.data
      : Float32Array.from(output.data);

  if (s.embeddingCache.size >= 1500) {
    const oldestKey = s.embeddingCache.keys().next().value;
    if (oldestKey !== undefined) {
      s.embeddingCache.delete(oldestKey);
    }
  }
  s.embeddingCache.set(key, vec);
  return vec;
}

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return Math.max(-1, Math.min(1, dot));
}

function calibrateSemanticScore(
  similarity: number,
  config: SemanticTuningConfig
): number {
  const { correctSimilarityThreshold, almostSimilarityThreshold } = config;
  if (similarity >= correctSimilarityThreshold) {
    const span = Math.max(0.05, 0.98 - correctSimilarityThreshold);
    const t = Math.min(1, (similarity - correctSimilarityThreshold) / span);
    return Math.min(0.98, 0.82 + t * 0.16);
  }
  if (similarity >= almostSimilarityThreshold) {
    const span = Math.max(
      0.04,
      correctSimilarityThreshold - almostSimilarityThreshold
    );
    const t = (similarity - almostSimilarityThreshold) / span;
    return 0.55 + t * 0.26;
  }
  return Math.max(0, (similarity / Math.max(0.1, almostSimilarityThreshold)) * 0.5);
}

export async function gradeMeaningSemantic(params: {
  userInput: string;
  targetMeaning: string;
  timeoutMs?: number;
  tuningOverride?: Partial<SemanticTuningConfig>;
}): Promise<AnswerGradeResult & { semanticSimilarity?: number; lexicalScore?: number }> {
  const config = params.tuningOverride
    ? sanitizeTuningConfig({ ...getSemanticTuningConfig(), ...params.tuningOverride })
    : getSemanticTuningConfig();
  const { userInput, targetMeaning } = params;
  const timeoutMs = params.timeoutMs ?? config.timeoutMs;
  const lexical = gradeTypedAnswer(userInput, targetMeaning);

  if (lexical.score >= config.lexicalBypassThreshold) {
    return { ...lexical, lexicalScore: lexical.score };
  }

  const normInput = normalizeText(userInput);
  const candidates = extractCandidateMeanings(targetMeaning);
  if (!normInput || candidates.length === 0) {
    return { ...lexical, lexicalScore: lexical.score };
  }

  try {
    const evalPromise = (async () => {
      const inputVec = await embedText(normInput);
      let bestSim = -1;
      let bestTarget = lexical.matchedTarget || candidates[0];

      for (const cand of candidates) {
        if (!cand) continue;
        const candVec = await embedText(cand);
        const sim = cosineSimilarity(inputVec, candVec);
        if (sim > bestSim) {
          bestSim = sim;
          bestTarget = cand;
        }
      }

      const semanticScore = calibrateSemanticScore(bestSim, config);
      const finalScore = Math.max(lexical.score, semanticScore);
      const usedSemantic = semanticScore > lexical.score;

      if (finalScore >= 0.82) {
        return {
          verdict: "correct" as const,
          score: finalScore,
          suggestedRating: 3 as const,
          suggestedLabel: "Good",
          matchedTarget: bestTarget,
          matchMethod: usedSemantic ? ("semantic" as const) : ("lexical" as const),
          semanticSimilarity: bestSim,
          lexicalScore: lexical.score,
          reason: usedSemantic
            ? `Makna selaras secara semantik (${Math.round(bestSim * 100)}%)`
            : undefined,
        };
      }

      if (finalScore >= 0.52) {
        return {
          verdict: "almost" as const,
          score: finalScore,
          suggestedRating: 2 as const,
          suggestedLabel: "Hard",
          matchedTarget: bestTarget,
          matchMethod: usedSemantic ? ("semantic" as const) : ("lexical" as const),
          semanticSimilarity: bestSim,
          lexicalScore: lexical.score,
          reason: usedSemantic
            ? `Makna cukup dekat (${Math.round(bestSim * 100)}%)`
            : undefined,
        };
      }

      return {
        verdict: "wrong" as const,
        score: finalScore,
        suggestedRating: 1 as const,
        suggestedLabel: "Again",
        matchedTarget: bestTarget,
        matchMethod: usedSemantic ? ("semantic" as const) : ("lexical" as const),
        semanticSimilarity: bestSim,
        lexicalScore: lexical.score,
      };
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("Semantic grading timeout")), timeoutMs);
    });

    return await Promise.race([evalPromise, timeoutPromise]);
  } catch {
    return {
      ...lexical,
      lexicalScore: lexical.score,
      matchMethod: "lexical_fallback",
    };
  }
}

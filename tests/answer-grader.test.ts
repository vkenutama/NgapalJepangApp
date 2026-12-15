import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMeaningGradeContext,
  extractCandidateMeanings,
  extractSupplementaryCandidates,
  gradeTypedAnswer,
  normalizeText,
} from "@/lib/answer-grader";
import {
  computeSystemJudgment,
  gradeJapaneseProduction,
  gradeReadingAnswer,
} from "@/lib/mastery-judge";

test("punctuation normalization handles hyphens, colons, Japanese punctuation, markdown, and parens", () => {
  assert.equal(normalizeText("terus-menerus!"), "terus menerus");
  assert.equal(normalizeText("mengamuk。！？："), "mengamuk");
  assert.equal(normalizeText("**memohon**"), "memohon");

  const r1 = gradeTypedAnswer("terus menerus", "terus-menerus / selalu");
  assert.equal(r1.verdict, "correct");
  assert.ok(r1.score >= 0.82);

  const r2 = gradeTypedAnswer("mengamuk!", "Mengamuk");
  assert.equal(r2.verdict, "correct");

  const r3 = gradeTypedAnswer(
    "di sisi lain",
    "① Di sisi lain (kontras)\n(Nuansa: Digunakan untuk membandingkan dua hal)"
  );
  assert.equal(r3.verdict, "correct");

  const r4 = gradeTypedAnswer("poin, nilai", "① Poin / Nilai\n② Poin penting / Inti");
  assert.equal(r4.verdict, "correct");

  const r5 = gradeTypedAnswer("memohon", "**memohon** / meminta");
  assert.equal(r5.verdict, "correct");

  const r6 = gradeTypedAnswer("mengamuk。", "Mengamuk");
  assert.equal(r6.verdict, "correct");

  // Parenthetical list should not shatter into broken fragments
  const cands = extractCandidateMeanings(
    "① Memohon atau meminta (arahan, petunjuk, keputusan, dukungan) kepada pihak yang lebih tinggi."
  );
  assert.ok(cands.includes("memohon"));
  assert.ok(!cands.includes("petunjuk"));
});

test("near-similar words, typos, stemming, and bidirectional containment avoid harsh wrong verdicts", () => {
  const rTypo = gradeTypedAnswer("perwat", "Perawat");
  assert.notEqual(rTypo.verdict, "wrong");
  assert.ok(rTypo.score >= 0.45);

  const rTypo2 = gradeTypedAnswer("mengamk", "Mengamuk");
  assert.notEqual(rTypo2.verdict, "wrong");
  assert.ok(rTypo2.score >= 0.45);

  const rBidirectional = gradeTypedAnswer("seorang perawat", "Perawat");
  assert.equal(rBidirectional.verdict, "correct");
  assert.ok(rBidirectional.score >= 0.82);

  // Extended almost zone (0.45..0.81) maps to Hard (+6) instead of Again (-25)
  const judgment = computeSystemJudgment({
    accuracyScore: 0.48,
    responseTimeMs: 3000,
    peekedFurigana: false,
    sprintMode: false,
    masteryStage: 1,
    masteryScore: 50,
    challengeType: "type_meaning",
  });
  assert.equal(judgment.rating, 2);
  assert.equal(judgment.ratingLabel, "Hard");
  assert.ok(judgment.skillScoreAfter > judgment.skillScoreBefore);
});

test("tiered supplementary matching accepts notes and contextSentence safely without false positives", () => {
  const aoguMeaning =
    "① Memohon atau meminta (arahan, petunjuk, keputusan, dukungan) kepada pihak yang lebih tinggi.\n(Nuansa: ungkapan formal/bisnis yang menunjukkan rasa hormat saat meminta keputusan atau bimbingan.)";
  const aoguContext = buildMeaningGradeContext({
    notes:
      "Kolokasi bisnis wajib: 指示を仰ぐ (meminta arahan), 判断を仰ぐ (meminta keputusan), 協力を仰ぐ.",
    contextSentence:
      "① [重要|じゅうよう]な[案件|あんけん]なので、[部長|ぶちょう]の[指示|しじ]を**[仰|あお]ぎたい**と[思|おも]います。\nKarena ini proyek penting, saya ingin **memohon** arahan dari kepala departemen.\n\n② [夜空|よぞら]を**[仰|あお]いで**[深呼吸|しんこきゅう]をした。\nSaya **menengadah** ke langit malam lalu menarik napas dalam-dalam.",
  });

  // Strong collocation gloss in notes -> Good (<= 0.86)
  const rNoteGloss = gradeTypedAnswer("meminta arahan", aoguMeaning, aoguContext);
  assert.equal(rNoteGloss.verdict, "correct");
  assert.ok(rNoteGloss.score <= 0.86);
  assert.equal(rNoteGloss.matchedSource, "notes");

  // Strong bold translation in contextSentence -> Good (<= 0.86)
  const rBoldCtx = gradeTypedAnswer("menengadah", aoguMeaning, aoguContext);
  assert.equal(rBoldCtx.verdict, "correct");
  assert.ok(rBoldCtx.score <= 0.86);
  assert.equal(rBoldCtx.matchedSource, "context");

  // Strong definitional note -> Good (<= 0.86)
  const toujitsuMeaning = "Pada hari itu / hari H";
  const toujitsuContext = buildMeaningGradeContext({
    notes: "Merujuk pada hari pelaksanaan suatu acara.",
    contextSentence:
      "イベント当日[とうじつ]は雨[あめ]が降[ふ]りそうです。\nSepertinya akan hujan pada hari acara (hari H).",
  });
  const rDefNote = gradeTypedAnswer("hari pelaksanaan", toujitsuMeaning, toujitsuContext);
  assert.equal(rDefNote.verdict, "correct");
  assert.ok(rDefNote.score <= 0.86);
  assert.equal(rDefNote.matchedSource, "notes");

  // Weak multi-word phrase in contextSentence -> Hard (<= 0.72)
  const rWeakCtx = gradeTypedAnswer("hari acara", "Pada hari itu", {
    contextSentence:
      "イベント当日[とうじつ]は雨[あめ]が降[ふ]りそうです。\nSepertinya akan hujan pada hari acara.",
  });
  assert.equal(rWeakCtx.verdict, "almost");
  assert.ok(rWeakCtx.score <= 0.72);
  assert.equal(rWeakCtx.matchedSource, "context");

  // Weak multi-word phrase in nuance -> Hard (<= 0.72)
  const rWeakNuance = gradeTypedAnswer(
    "bertindak kasar",
    "Mengamuk\n(Nuansa: Bertindak kasar atau merusak karena kehilangan kendali diri atau emosi.)"
  );
  assert.equal(rWeakNuance.verdict, "almost");
  assert.ok(rWeakNuance.score <= 0.72);
  assert.equal(rWeakNuance.matchedSource, "nuance");

  // Anti-false-positive 1: warning sentence in notes must be excluded
  const minikuiContext = buildMeaningGradeContext({
    notes:
      "Hati-hati dengan kanji 醜い (みにくい) yang berarti jelek/buruk rupa. Kata ini khusus untuk masalah visibilitas.",
    contextSentence:
      "この資料[しりょう]は文字[もじ]が小[ちい]さくて見[み]にくいため。\nKarena tulisan di dokumen ini kecil dan sulit dilihat.",
  });
  const suppList = extractSupplementaryCandidates(
    "Sulit dilihat / tidak jelas terbaca",
    minikuiContext
  );
  assert.ok(!suppList.some((c) => c.text.includes("jelek")));

  const rWarningFalsePos = gradeTypedAnswer(
    "jelek",
    "Sulit dilihat / tidak jelas terbaca",
    minikuiContext
  );
  assert.equal(rWarningFalsePos.verdict, "wrong");

  // Anti-false-positive 2: single random word from context sentence must fail
  const rSingleWordCtx1 = gradeTypedAnswer(
    "dokumen",
    "Sulit dilihat / tidak jelas terbaca",
    minikuiContext
  );
  assert.equal(rSingleWordCtx1.verdict, "wrong");

  const rSingleWordCtx2 = gradeTypedAnswer(
    "hujan",
    toujitsuMeaning,
    toujitsuContext
  );
  assert.equal(rSingleWordCtx2.verdict, "wrong");

  // Anti-false-positive 3: completely unrelated answer
  const rUnrelated = gradeTypedAnswer("tidur", "makan", {
    notes: "Kata kerja dasar sehari-hari.",
    contextSentence: "私は朝ごはんを食べます。\nSaya makan sarapan.",
  });
  assert.equal(rUnrelated.verdict, "wrong");
});

test("reading and Japanese production grading tolerate parenthetical notes and punctuation", () => {
  const rRead = gradeReadingAnswer(
    "kyojuu",
    "きょじゅう (bisa: 居住する - kyojuu suru)"
  );
  assert.equal(rRead.score, 1);

  const rProd = gradeJapaneseProduction("覚える。", "覚える", "おぼえる");
  assert.equal(rProd.score, 1);
});

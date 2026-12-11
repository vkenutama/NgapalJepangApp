import { stripFurigana } from "@/lib/furigana";

export const skillLabels = {
  kanji: "Bacaan kanji",
  meaning: "Arti kata",
  listenWord: "Menyimak kata",
  listenMessage: "Menyimak pesan",
  readMessage: "Memahami bacaan",
  writeSentence: "Membuat kalimat tertulis",
  speakSentence: "Membuat kalimat lisan",
} as const;

export type LanguageSkill = keyof typeof skillLabels;
export type Outcome = "independent" | "assisted" | "again";
export type PracticeMode = "guided" | "supplement" | "weak";

export interface Word {
  cardId: string;
  word: string;
  reading: string;
  meaning: string;
  context: string;
}
export interface Task {
  cardId: string;
  skill: LanguageSkill;
  prompt: string;
  text: string;
  audio?: string;
  answer: string;
  choices?: string[];
  guide?: string;
}
export interface PracticeSet {
  words: Word[];
  tasks: Task[];
  next: string | null;
}

type Message = {
  ja: string;
  meaning: string;
  situation: string;
  check: string;
};
const messages: [string[], Message][] = [
  [
    ["入口", "右"],
    {
      ja: "入口は右側です。",
      meaning: "Pintu masuk ada di sebelah kanan.",
      situation: "Beri tahu pengunjung letak pintu masuk di sebelah kanan.",
      check: "Sebutkan pintu masuk dan arah kanan.",
    },
  ],
  [
    ["出口", "左"],
    {
      ja: "出口は左側です。",
      meaning: "Pintu keluar ada di sebelah kiri.",
      situation: "Beri tahu pengunjung letak pintu keluar di sebelah kiri.",
      check: "Sebutkan pintu keluar dan arah kiri.",
    },
  ],
  [
    ["駅", "電車", "降りる"],
    {
      ja: "次の駅で降りてください。",
      meaning: "Silakan turun di stasiun berikutnya.",
      situation: "Minta teman turun di stasiun berikutnya.",
      check: "Sampaikan tindakan turun dan tempatnya.",
    },
  ],
  [
    ["改札", "改札口"],
    {
      ja: "改札はどこですか。",
      meaning: "Di mana gerbang tiket?",
      situation: "Tanyakan letak gerbang tiket kepada petugas.",
      check: "Sebutkan gerbang tiket dan tanyakan lokasinya.",
    },
  ],
  [
    ["水", "飲む"],
    {
      ja: "水を飲んでください。",
      meaning: "Silakan minum air.",
      situation: "Persilakan teman minum air.",
      check: "Sebutkan air dan ajakan untuk minum.",
    },
  ],
  [
    ["時間", "会議", "始まる"],
    {
      ja: "会議は何時に始まりますか。",
      meaning: "Jam berapa rapat dimulai?",
      situation: "Tanyakan waktu mulai rapat.",
      check: "Sebutkan rapat dan tanyakan waktu mulainya.",
    },
  ],
];

function messageFor(w: Word): Message {
  // Only use deck examples with both a Japanese sentence and a translation.
  for (const block of w.context.split(/[①②③④⑤⑥⑦⑧⑨⑩]|\n\s*\n/u)) {
    const [ja, translation] = block.trim().split(/\r?\n|\s+[—–-]\s+/);
    if (
      ja &&
      /[ぁ-んァ-ン一-龯]/u.test(ja) &&
      translation &&
      /[a-z]/i.test(translation) &&
      !/[ぁ-んァ-ン一-龯]/u.test(translation)
    ) {
      const meaning = translation.trim().replace(/^\((.*)\)$/u, "$1");
      return {
        ja: stripFurigana(ja),
        meaning,
        situation: "Sampaikan pesan ini dalam bahasa Jepang: " + meaning,
        check: "Bandingkan maksud dan hubungan antarkata dengan contoh.",
      };
    }
  }
  const curated = messages.find(([terms]) => terms.includes(w.word));
  if (curated) return curated[1];
  return {
    ja: "「" + w.word + "」はどういう意味ですか。",
    meaning: "Apa arti kata “" + w.word + "”?",
    situation: "Di kelas, tanyakan arti kata “" + w.word + "”.",
    check: "Sebutkan kata yang dimaksud dan tanyakan artinya.",
  };
}

function options(answer: string, others: string[]) {
  const list = [
    answer,
    ...new Set(others.filter((s) => s && s !== answer)),
  ].slice(0, 4);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.length > 1 ? list : undefined;
}

export function makeTasks(words: Word[]): Task[] {
  const tasks: Task[] = [];
  for (const w of words) {
    const add = (
      skill: LanguageSkill,
      prompt: string,
      text: string,
      answer: string,
      extra: Partial<Task> = {},
    ) =>
      tasks.push({ cardId: w.cardId, skill, prompt, text, answer, ...extra });
    if (w.reading && /[一-龯]/u.test(w.word))
      add("kanji", "Tulis bacaannya dalam kana.", w.word, w.reading);
    const choices = options(
      w.meaning,
      words.map((item) => item.meaning),
    );
    add("meaning", "Apa arti kata ini?", w.word, w.meaning, { choices });
    add("listenWord", "Dengarkan kata dan tentukan artinya.", "", w.meaning, {
      audio: w.word,
      choices,
    });
    const m = messageFor(w);
    const meanings = options(
      m.meaning,
      messages.map(([, v]) => v.meaning),
    );
    add("listenMessage", "Apa maksud pesan yang kamu dengar?", "", m.meaning, {
      audio: m.ja,
      choices: meanings,
    });
    add("readMessage", "Apa maksud pesan tertulis ini?", m.ja, m.meaning, {
      choices: meanings,
    });
    add(
      "writeSentence",
      "Tulis satu kalimat sesuai situasi.",
      m.situation,
      m.ja,
      { guide: m.check },
    );
    add(
      "speakSentence",
      "Ucapkan satu kalimat sesuai situasi.",
      m.situation,
      m.ja,
      { guide: m.check },
    );
  }
  return tasks;
}

export function guidedTasks(words: Word[]) {
  const all = makeTasks(words);
  const result = all.filter((t) =>
    ["kanji", "meaning", "listenWord"].includes(t.skill),
  );
  const contextSkills: LanguageSkill[] = [
    "readMessage",
    "listenMessage",
    "writeSentence",
    "speakSentence",
  ];
  contextSkills.forEach((skill, index) => {
    const candidates = all.filter((t) => t.skill === skill);
    if (candidates.length) result.push(candidates[index % candidates.length]);
  });
  return result;
}

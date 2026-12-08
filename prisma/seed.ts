import { prisma } from "../src/lib/prisma";
import { ensureDefaults } from "../src/lib/ensure-defaults";
import { buildSearchText } from "../src/lib/types";

async function main() {
  const { bunpouType, kotobaType } = await ensureDefaults();

  const existingDecks = await prisma.deck.count();
  if (existingDecks > 0) {
    console.log("Database already seeded, skipping sample data.");
    return;
  }

  const bunpouDeck = await prisma.deck.create({
    data: {
      name: "Bunpou N4–N3 Inti",
      description:
        "Pola kalimat penting dengan koneksi (setsuzoku), contoh furigana, dan catatan nuansa.",
      category: "bunpou",
    },
  });

  const kotobaDeck = await prisma.deck.create({
    data: {
      name: "Kotoba Harian & Quick Add",
      description:
        "Kosakata sehari-hari yang bisa ditambah cepat dari HP lalu dipelajari di PC.",
      category: "kotoba",
    },
  });

  const sampleBunpou = [
    {
      fields: {
        pattern: "～てばかりいる",
        meaning: "terus-menerus melakukan ~ (biasanya bernuansa negatif/mengeluh)",
        setsuzoku: "Kata kerja bentuk て + ばかりいる",
        jlptLevel: "N4",
        examples:
          "弟[おとうと]はゲームをしてばかりいる。\nAdik laki-lakiku terus-terusan bermain game.\n\n甘い[あまい]ものばかり食[た]べていると、太[ふと]りますよ。\nKalau makan yang manis-manis terus, nanti gemuk lho.",
        nuance:
          "Menunjukkan pembicara merasa kesal atau khawatir karena suatu aksi dilakukan berulang-ulang tanpa melakukan hal lain.",
      },
      tags: "N4,keluhan,frekuensi",
    },
    {
      fields: {
        pattern: "～わけではない",
        meaning: "bukan berarti ~ / tidak selalu demikian",
        setsuzoku: "Bentuk biasa (Kata benda/Na-adj + な/だ + わけではない)",
        jlptLevel: "N3",
        examples:
          "日本料理[にほんりょうり]が嫌[きら]いなわけではないが、毎日[まいにち]は食[た]べられない。\nBukan berarti saya benci masakan Jepang, tapi tidak bisa makan setiap hari.",
        nuance:
          "Digunakan untuk meluruskan kesalahpahaman atau melakukan penyangkalan secara halus (partial negation).",
      },
      tags: "N3,negasi-halus,percakapan",
    },
    {
      fields: {
        pattern: "～ようにしている",
        meaning: "berusaha untuk (membiasakan diri melakukan) ~",
        setsuzoku: "Kata kerja bentuk kamus / ない + ようにしている",
        jlptLevel: "N4",
        examples:
          "健康[けんこう]のために、毎日[まいにち]野菜[やさい]を食[た]べるようにしています。\nDemi kesehatan, saya berusaha membiasakan makan sayur setiap hari.",
        nuance:
          "Menekankan usaha yang terus-menerus/rutin untuk membentuk kebiasaan. Bedakan dengan ～ようにする (mulai berusaha / keputusan saat itu).",
      },
      tags: "N4,kebiasaan,usaha",
    },
    {
      fields: {
        pattern: "～おかげで / ～せいで",
        meaning: "berkat ~ (hasil positif) / gara-gara ~ (hasil negatif)",
        setsuzoku: "Bentuk biasa (Kata benda + の / Na-adj + な)",
        jlptLevel: "N4",
        examples:
          "先生[せんせい]のおかげで、JLPTに合格[ごうかく]できました。\nBerkat guru, saya bisa lulus JLPT.\n\n電車[でんしゃ]が遅[おく]れたせいで、会議[かいぎ]に遅刻[ちこく]した。\nGara-gara kereta terlambat, saya telat rapat.",
        nuance:
          "おかげで selalu untuk rasa syukur/hasil baik; せいで untuk menyalahkan penyebab hasil buruk.",
      },
      tags: "N4,sebab-akibat",
    },
  ];

  for (const item of sampleBunpou) {
    const note = await prisma.note.create({
      data: {
        deckId: bunpouDeck.id,
        noteTypeId: bunpouType.id,
        fieldsJson: JSON.stringify(item.fields),
        tags: item.tags,
        searchText: buildSearchText(item.fields, item.tags),
      },
    });
    await prisma.card.create({
      data: {
        noteId: note.id,
        deckId: bunpouDeck.id,
        direction: "forward",
      },
    });
  }

  const sampleKotoba = [
    {
      fields: {
        word: "覚える",
        reading: "おぼえる",
        meaning: "mengingat, menghafal",
        partOfSpeech: "Kata Kerja (Ichidan)",
        contextSentence:
          "毎日[まいにち]新しい[あたらしい]単語[たんご]を覚[おぼ]えます。",
        notes: "Transitif (他動詞). Pasangannya: 覚める (terbangun/sadar).",
      },
      tags: "N5,kata-kerja,belajar",
    },
    {
      fields: {
        word: "確認する",
        reading: "かくにんする",
        meaning: "memeriksa, mengonfirmasi",
        partOfSpeech: "Kata Kerja (Irregular)",
        contextSentence:
          "メールの内容[ないよう]を確認[かくにん]してください。",
        notes: "Sangat sering dipakai di dunia kerja (keigo/bisnis).",
      },
      tags: "N4,bisnis,kata-kerja",
    },
    {
      fields: {
        word: "習慣",
        reading: "しゅうかん",
        meaning: "kebiasaan",
        partOfSpeech: "Kata Benda",
        contextSentence: "早起[はやお]きはいい習慣[しゅうかん]だ。",
        notes: "Contoh kolokasi: 習慣をつける (membentuk kebiasaan).",
      },
      tags: "N4,kata-benda",
    },
    {
      fields: {
        word: "微妙",
        reading: "びみょう",
        meaning: "halus, rumit, agak meragukan / tanggung",
        partOfSpeech: "Kata Sifat-na",
        contextSentence: "天気[てんき]が微妙[びみょう]だから、傘[かさ]を持[も]っていこう。",
        notes: "Dalam bahasa sehari-hari sering berarti 'kurang oke / nanggung'.",
      },
      tags: "N3,percakapan,kata-sifat",
    },
  ];

  for (const item of sampleKotoba) {
    const note = await prisma.note.create({
      data: {
        deckId: kotobaDeck.id,
        noteTypeId: kotobaType.id,
        fieldsJson: JSON.stringify(item.fields),
        tags: item.tags,
        searchText: buildSearchText(item.fields, item.tags),
      },
    });
    await prisma.card.create({
      data: {
        noteId: note.id,
        deckId: kotobaDeck.id,
        direction: "forward",
      },
    });
  }

  console.log("Seeded Bunpou & Kotoba decks successfully.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

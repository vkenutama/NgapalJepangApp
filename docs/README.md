# Ngapal Jepang — Panduan Format Optimal untuk AI (Kotoba, Bunpou & Immersion)

Dokumen ini adalah spesifikasi resmi agar **AI / LLM** dapat menghasilkan output terstruktur yang **100% kompatibel dengan parser, importer, dan renderer** di aplikasi **Ngapal Jepang**.

---

## 1. Aturan Umum Parser (Wajib Diikuti)

### A. Format Furigana (`src/lib/furigana.ts`)
Aplikasi mendukung tiga sintaks furigana, dan **format `[kanji|furigana]` paling direkomendasikan** karena batas kata dan bacaannya eksplisit (tanpa ambiguitas):

- **Format Utama / Paling Akurat (Pipe Bracket)**: `[Kanji|yomi]`
  - Contoh kata: `[覚|おぼ]える`, `[甘い|あまい]`, `[新入社員|しんにゅうしゃいん]`
  - Contoh kalimat: `大変ご[立腹|りっぷく]のようです。`, `[毎日|まいにち][新|あたら]しい[単語|たんご]を[覚|おぼ]えます。`
  - Keunggulan: Prefiks seperti `ご`/`お` atau kanji lain di depannya tidak akan pernah salah ikut tertarik ke dalam `<ruby>`.
- **Format Kompatibel Anki (Bracket)**: `Kanji[yomi]`
  - Contoh: `覚[おぼ]える`, `甘い[あまい]`, `立腹[りっぷく]`
- **Format Alternatif (HTML Ruby)**: `<ruby>Kanji<rt>yomi</rt></ruby>`
  - Otomatis dikonversi ke `Kanji[yomi]` saat import CSV/TSV/APKG dengan HTML aktif.

### B. Format Arti & Nuansa (`src/components/MeaningText.tsx`)
Field `meaning` mendukung multi-baris (`\n`):
- Baris biasa ditampilkan sebagai arti utama (`font-semibold` secara default, atau `font-normal` pada opsi pilihan ganda di mode review).
- Baris yang diawali **`(Nuansa:`** atau **`Nuansa:`** otomatis dirender dengan gaya sekunder yang lebih ringkas sebagai penjelasan nuansa.

```text
mengingat, menghafal
(Nuansa: Kata kerja transitif / 他動詞, menekankan proses memasukkan informasi ke ingatan.)
```

### C. Format Penomoran Contoh Kalimat (`examples` / `contextSentence`)
Di halaman **Learn Mode** dan **Heatmap Preview**, blok contoh kalimat akan otomatis diberi nomor urut (`1`, `2`, `3`, ...) jika dipisahkan dengan:
- **Baris kosong ganda (`\n\n`)**, atau
- Penanda nomor seperti `①`, `②`, `③` atau `1.`, `2.` di awal blok.

### D. Format Highlight Bold & Markdown (`src/components/FuriganaText.tsx`)
Aplikasi mendukung Markdown ringan di hampir seluruh field teks (`meaning`, `examples`, `contextSentence`, `notes`, `nuance`, `content`):
- **Bold (`**teks**`)**: Dapat dipakai di awal, tengah, maupun akhir kalimat untuk menyorot kata/pola target sekaligus artinya, termasuk jika di dalamnya terdapat furigana.
  - Contoh: `新入社員[しんにゅうしゃいん]**ならいざしらず**、経験豊富[けいけんほうふ]な彼[かれ]が...`
  - Arti: `**Kalau karyawan baru sih lain cerita**, tapi...`
- **Italic (`*teks*`)**, **Inline Code (`` `teks` ``)**, **Heading (`##`, `###`, `####`)**, dan **Bullet List (`- ` / `* `)** juga didukung otomatis.

---

## 2. Format Kotoba (`NoteType: "Kotoba"`, `kind: "kotoba"`)

### Urutan & Key Field Resmi (`BUILTIN_KOTOBA_FIELDS`)
| Urutan | Key | Wajib | Tipe / Nilai Valid | Keterangan |
| :--- | :--- | :---: | :--- | :--- |
| 1 | `word` | Ya | Text (+ Furigana opsional) | Kata utama, mis. `覚える` atau `甘い[あまい]` |
| 2 | `reading` | Tidak | Hiragana / Katakana | Cara baca murni tanpa kanji, mis. `おぼえる` |
| 3 | `meaning` | Ya | Text / Multi-line | Arti bahasa Indonesia + baris `(Nuansa: ...)` opsional |
| 4 | `partOfSpeech` | Tidak | `"N"` \| `"V1"` \| `"V5"` \| `"V3"` \| `"いA"` \| `"なA"` \| `"Adv"` \| `"Exp"` | Jenis kata (harus persis salah satu opsi ini) |
| 5 | `contextSentence` | Tidak | Textarea (+ Furigana) | Kalimat contoh + terjemahan |
| 6 | `notes` | Tidak | Textarea | Catatan tambahan / mnemonic / sinonim-antonim |

### Opsi 1: TSV (Paling Optimal untuk Halaman `/import`)
Gunakan **Tab (`\t`)** sebagai pemisah dan bungkus teks multi-baris dengan tanda kutip ganda (`"`):

```tsv
#separator:tab
word	reading	meaning	partOfSpeech	contextSentence	notes
覚える	おぼえる	"mengingat, menghafal
(Nuansa: Transitif / 他動詞 — fokus pada usaha mengingat)"	V1	"毎日[まいにち]新[あたら]しい単語[たんご]を**覚[おぼ]えます**。
Setiap hari saya **menghafal** kosakata baru."	Lawan kata: 覚める (terbangun/sadar)
甘い	あまい	"manis; lunak / terlalu longgar"	いA	"**甘[あま]い**ものばかり食[た]べていると、太[ふと]りますよ。
Kalau makan yang **manis-manis** terus, nanti gemuk lho."	Bisa bermakna kiasan: penilaian/sikap terlalu lunak (見方が甘い)
```

> **Catatan Smart Mapping (4 Kolom)**: Importer juga mendukung CSV/TSV **4 kolom** (`word`, `reading`, `meaning`, `contextSentence`) jika `partOfSpeech` dilewati — kolom ke-4 otomatis dipetakan ke `contextSentence` selama nilainya bukan salah satu kode `partOfSpeech`.

### Opsi 2: JSON Batch (`POST /api/import` atau MCP `add_notes_batch`)
```json
{
  "deckId": "<DECK_ID>",
  "noteTypeId": "<KOTOBA_NOTE_TYPE_ID>",
  "items": [
    {
      "fields": {
        "word": "覚える",
        "reading": "おぼえる",
        "meaning": "mengingat, menghafal\n(Nuansa: Transitif / 他動詞)",
        "partOfSpeech": "V1",
        "contextSentence": "毎日[まいにち]新[あたら]しい単語[たんご]を**覚[おぼ]えます**。\nSetiap hari saya **menghafal** kosakata baru.",
        "notes": "Lawan kata: 覚める"
      },
      "tags": "n4, verb"
    }
  ]
}
```

---

## 3. Format Bunpou (`NoteType: "Bunpou"`, `kind: "bunpou"`)

### Urutan & Key Field Resmi (`BUILTIN_BUNPOU_FIELDS`)
| Urutan | Key | Wajib | Tipe / Nilai Valid | Keterangan |
| :--- | :--- | :---: | :--- | :--- |
| 1 | `pattern` | Ya | Text | Pola tata bahasa, mis. `〜ならいざしらず` |
| 2 | `meaning` | Ya | Text / Multi-line | Arti inti + baris `(Nuansa: ...)` opsional |
| 3 | `setsuzoku` | Tidak | Text / Multi-line | Aturan sambung; pisahkan varian dengan `\n` dan komponen dengan `+` |
| 4 | `jlptLevel` | Tidak | `"N5"` \| `"N4"` \| `"N3"` \| `"N2"` \| `"N1"` \| `"Lainnya"` | Level JLPT |
| 5 | `examples` | Tidak | Textarea (+ Furigana) | Contoh kalimat + terjemahan; pisah antar contoh dengan `\n\n` |
| 6 | `nuance` | Tidak | Textarea | Catatan register, perbandingan pola mirip, fun fact |

### Aturan Khusus `setsuzoku`
Renderer otomatis memecah setiap baris menjadi daftar bernomor (`1`, `2`, ...) dan memecah tanda `+` menjadi chip visual. Tulis seperti ini:
```text
Kata Benda + ならいざしらず
Kata Kerja / Kata Sifat (Bentuk Biasa) + のならいざしらず
```

### Opsi 1: TSV untuk Halaman `/import`
```tsv
#separator:tab
pattern	meaning	setsuzoku	jlptLevel	examples	nuance
〜ならいざしらず	"kalau ~ sih lain cerita / masih bisa dimaklumi, tapi...
(Nuansa: Kalimat setelah pola ini hampir selalu berisi kritik atau keheranan terhadap kenyataan saat ini.)"	"Kata Benda + ならいざしらず
Kata Kerja / Kata Sifat (Bentuk Biasa) + のならいざしらず"	N1	"新入社員[しんにゅうしゃいん]**ならいざしらず**、経験豊富[けいけんほうふ]な彼[かれ]がこんな初歩的[しょほてき]なミスをするとは驚[おどろ]いた。
**Kalau karyawan baru sih lain cerita**, tapi saya kaget orang berpengalaman seperti dia membuat kesalahan mendasar begini.

子供[こども]**ならいざしらず**、大人[おとな]が約束[やくそく]を破[やぶ]るのはよくない。
**Kalau anak-anak sih masih bisa dimaklumi**, tapi orang dewasa melanggar janji itu tidak baik."	"Register: Standar / Tulisan / Percakapan Formal.
Bandingkan dengan 〜はまだしも (N1): 〜ならいざしらず lebih sering dipakai untuk pengandaian yang tidak sesuai kenyataan saat ini."
```

### Opsi 2: JSON Batch (`POST /api/import` atau MCP `add_notes_batch`)
```json
{
  "deckId": "<DECK_ID>",
  "noteTypeId": "<BUNPOU_NOTE_TYPE_ID>",
  "items": [
    {
      "fields": {
        "pattern": "〜ならいざしらず",
        "meaning": "kalau ~ sih lain cerita / masih bisa dimaklumi, tapi...",
        "setsuzoku": "Kata Benda + ならいざしらず\nKata Kerja / Kata Sifat (Bentuk Biasa) + のならいざしらず",
        "jlptLevel": "N1",
        "examples": "新入社員[しんにゅうしゃいん]**ならいざしらず**、経験豊富[けいけんほうふ]な彼[かれ]がこんな初歩的[しょほてき]なミスをするとは驚[おどろ]いた。\n**Kalau karyawan baru sih lain cerita**, tapi saya kaget orang berpengalaman seperti dia membuat kesalahan mendasar begini.\n\n子供[こども]**ならいざしらず**、大人[おとな]が約束[やくそく]を破[やぶ]るのはよくない。\n**Kalau anak-anak sih masih bisa dimaklumi**, tapi orang dewasa melanggar janji itu tidak baik.",
        "nuance": "Register: Standar / Tulisan / Percakapan Formal.\nBandingkan dengan 〜はまだしも (N1)."
      },
      "tags": "n1, bunpou"
    }
  ]
}
```

---

## 4. Format Immersion (`POST /api/immersion` & `/immersion`)

Halaman Immersion mendukung materi bacaan (**`dokkai`**) dan materi video/audio (**`douga`**).

### Struktur Field Resmi (`POST /api/immersion`)
| Key | Wajib | Nilai Valid / Format | Keterangan |
| :--- | :---: | :--- | :--- |
| `kind` | Tidak | `"dokkai"` \| `"douga"` | Default `"dokkai"` jika dikosongkan |
| `title` | Ya | String | Judul materi |
| `jlptLevel` | Tidak | `"N5"` \| `"N4"` \| `"N3"` \| `"N2"` \| `"N1"` \| `"Umum"` | Level materi |
| `sourceUrl` | Tidak | URL string | Link artikel / YouTube / sumber asli |
| `content` | Tidak | Text (+ Furigana `漢字[かんじ]`) | Naskah bacaan atau transkrip video |
| `translation` | Tidak | Text | Terjemahan bahasa Indonesia |
| `notes` | Tidak | Text | Catatan kosakata/bunpou penting dari materi |
| `quizJson` | Tidak | **JSON string** | Array objek `[{"question": "...", "answer": "..."}]` |
| `scheduledDate` | Tidak | `"YYYY-MM-DD"` | Tanggal target di kalender Immersion |
| `tags` | Tidak | String dipisah koma | Mis. `"nhk, berita, n3"` |

### Contoh Payload JSON (`POST /api/immersion`)
```json
{
  "kind": "dokkai",
  "title": "ニュース：夏[なつ]の節電[せつでん]対策[たいさく]",
  "jlptLevel": "N3",
  "sourceUrl": "https://example.com/news/123",
  "content": "今年[ことし]の夏[なつ]も厳[きび]しい暑[あつ]さが続[つづ]いています。政府[せいふ]は家庭[かてい]や企業[きぎょう]に対[たい]して、無理[むり]のない範囲[はんい]での節電[せつでん]を呼[よ]びかけています。",
  "translation": "Musim panas tahun ini pun panas terik masih berlanjut. Pemerintah mengimbau rumah tangga dan perusahaan untuk menghemat listrik dalam batas yang wajar.",
  "notes": "- 厳しい (きびしい): parah / ketat\n- 呼びかける (よびかける): mengimbau, menyerukan",
  "quizJson": "[{\"question\":\"政府は何を呼びかけていますか。\",\"answer\":\"無理のない範囲での節電を呼びかけています。\"}]",
  "scheduledDate": "2026-12-08",
  "tags": "berita, n3"
}
```

---

## 5. Ringkasan Jalur Input & Manajemen di Aplikasi

1. **Halaman `/import`**: Mendukung unggah/paste **TSV**, **CSV**, dan **`.apkg`** (direktif `#separator:tab` + `#html:true` didukung penuh).
2. **Halaman `/quick-add`**: Tambah kartu cepat (`?deckId=<id>` opsional) dengan tombol **Kembali ke Deck** ke deck asal atau deck terakhir dibuka (`localStorage`).
3. **API Batch `POST /api/import`** (`Content-Type: application/json`): Kirim `{ deckId, noteTypeId, items }` langsung dalam satu transaksi.
4. **API Manajemen Deck & Kartu**:
   - `PATCH /api/decks/[id]`: Mengubah `name` (validasi non-kosong), `description`, `category`, `dailyReviewLimit`, `pinned`, `cardTemplateJson`, serta **`parentId`** (`string | null`) untuk memindahkan deck/subdeck ke deck lain atau ke root (*Deck Utama*) dengan proteksi anti-siklus.
   - `PATCH /api/notes/[id]`: Memperbarui `fields`, `tags`, `starred`, atau memindahkan satu catatan ke deck lain melalui `deckId`.
5. **API Immersion `POST /api/immersion`**: Kirim payload JSON materi `dokkai` / `douga` beserta `quizJson`.
6. **Chrome Extension (`chrome-extension/`)**: Floating bubble lookup dan simpan cepat ke Bookmark / Immersion melalui `/api/extension/*`.
7. **MCP Server (`ngapal-jepang`)**: Gunakan `list_decks`, `create_deck`, `list_note_types`, `add_note`, dan `add_notes_batch` jika AI terhubung langsung via MCP.

---

## 6. Menjalankan Proyek Secara Lokal

```bash
npm install
npx prisma db push
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000).

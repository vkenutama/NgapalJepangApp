# Ngapal Jepang

Aplikasi flashcard & latihan bahasa Jepang hybrid yang menggabungkan penjadwalan **FSRS** ala Anki, mode belajar aktif (**Uji Sistem**, **Pilihan Ganda**, **Ketik Jawaban**, **Flashcard**), **Belajar Terpandu**, **Immersion** (Dokkai & Douga), serta **Import Fleksibel** (`.apkg`, `.csv`, `.tsv`).

---

## Tampilan Aplikasi

### Dashboard Deck
Kelola deck utama & subdeck hierarkis, pantau kartu jatuh tempo, kartu terlewat, dan progress penguasaan.

![Dashboard Deck](docs/screenshots/dashboard.png)

### Mode Belajar & Uji Sistem
Belajar adaptif bertahap (*Kenal → Baca Kanji / Setsuzoku → Recall Aktif*), dilengkapi mode Pilihan Ganda, Ketik Jawaban, Flashcard, kontrol TTS, dan mode Furigana (`Show` / `Hover` / `Hide`).

![Study & Uji Sistem](docs/screenshots/study.png)

### Import & Batch (Customizable Fields)
Impor massal dari `.apkg` Anki, `.csv`, `.tsv`, atau teks tempelan dengan pemetaan kolom ke field secara langsung, pembuatan Tipe Catatan Custom, serta pemilihan field Depan & Belakang.

![Import & Batch](docs/screenshots/import.png)

### Immersion (Dokkai & Douga)
Catat jadwal materi bacaan dan video/audio per tanggal, lengkapi dengan naskah ber-furigana, terjemahan, catatan kosakata, dan kuis pemahaman.

![Immersion](docs/screenshots/immersion.png)

---

## Fitur Utama

- **Penjadwalan FSRS (`ts-fsrs`)**: Mengatur interval ulangan otomatis dengan target retensi, batas review harian per deck/global, dan fitur Undo review.
- **4 Gaya Belajar + Belajar Terpandu**:
  - **Uji Sistem (Smart Review)**: Menilai jawaban secara otomatis (Pilihan Ganda, Ketik Cara Baca Hiragana/Romaji, Setsuzoku, Recall Arti dengan **penilaian semantik offline**, Konteks Cloze, Produksi L1→L2, dan **Latihan Bicara / Speech**) serta mencatat skor penguasaan (`masteryStage` & `masteryScore`).
  - **Flashcard**, **Pilihan Ganda**, dan **Ketik Jawaban** dengan mode **FSRS**, **Latihan Bebas**, atau **Latihan Ekstra**.
  - **Belajar Terpandu (`/learn/[deckId]`)**: Tahap perkenalan kartu baru dilanjutkan uji aktif.
- **Audio Pengucapan (TTS Neural & Lokal)**:
  - Mendukung **Edge Neural TTS** (`msedge-tts`, mis. `ja-JP-NanamiNeural`), **VOICEVOX**, dan **Web Speech API** browser, dapat diatur di `/settings`.
- **Ngapal Jepang Clipper (Chrome Extension)**:
  - Ekstensi Chrome di folder [`chrome-extension/`](chrome-extension/README.md) dengan floating bubble deteksi kata Jepang otomatis, pemeriksaan status di Deck/Bookmark, shortcut `Alt+S`, serta klik kanan untuk menyimpan ke Bookmark atau Immersion.
- **Import Fleksibel (`/import`)**:
  - Mendukung `.apkg`, `.csv`, `.tsv`, dan paste teks.
  - Pratinjau tabel sebelum disimpan, pemetaan kolom ke field, serta pembuatan tipe catatan custom + pengaturan field Depan/Belakang langsung di UI.
- **Manajemen Deck & Subdeck Lengkap**:
  - Buat deck utama & subdeck hierarkis, **Ubah Nama (Rename)**, **Pindah Deck/Subdeck** (termasuk mengembalikan ke deck utama dengan proteksi anti-siklus), serta **Hapus Deck** dengan konfirmasi aman langsung dari Dashboard (`/`), detail deck (`/decks/[id]`), maupun kartu subdeck.
  - Kelola catatan per deck dengan tombol khusus **Pindah ke Deck** (di menu `⋯` & klik kanan kartu) serta form **Edit Kartu** yang fokus pada konten & tag.
- **Quick Add, Bookmark Inbox & OCR Screenshot**:
  - Tambah kartu cepat dari mana saja (`/quick-add`) lengkap dengan tombol **Kembali ke Deck** (ke deck asal/terakhir dibuka), simpan kata temuan ke Inbox Bookmark sebelum dipromosikan ke deck, atau pindai teks Jepang dari gambar (`tesseract.js`).
- **Immersion, Bunpou, Browse & Statistik**:
  - Kalender & daftar materi Immersion (`dokkai` / `douga`), pustaka pola kalimat Bunpou, pencarian lintas kartu (`/browse`), heatmap kartu (`/decks/[id]/heatmap`), dan statistik belajar (`/stats`).
- **Kustomisasi Tema**:
  - Mode **Terang / Gelap**, latar musiman (**Sakura**, **Natal / Christmas**, atau polos), serta pilihan warna aksen di `/settings`.
- **Proteksi Login Opsional**:
  - Aktif otomatis jika `APP_PASSWORD` diisi pada `.env`.

---

## Cara Menggunakan Aplikasi

1. **Buat atau Kelola Deck**: Dari halaman utama (`/`), buat deck atau subdeck baru, lalu gunakan menu `⋮` untuk **Ubah Nama**, **Pindah Deck**, **Buat Subdeck**, **Export**, atau **Hapus Deck**.
2. **Tambah / Impor Kartu**:
   - Gunakan **Quick Add** (`/quick-add`) untuk menambah kartu satu per satu atau memindai screenshot, lalu klik **Kembali ke [Nama Deck]** untuk langsung kembali ke deck tujuan.
   - Gunakan halaman **Import** (`/import`) untuk mengimpor file `.apkg`, `.csv`, `.tsv`, atau teks tab-separated. Pada tahap preview, sesuaikan **Pemetaan Kolom ke Field** serta pastikan **Kartu Depan** dan **Kartu Belakang** sudah tepat agar mode Pilihan Ganda di Uji Sistem berjalan optimal.
   - Di halaman detail deck (`/decks/[id]`), gunakan menu `⋯` pada kartu untuk **Edit Kartu**, **Atur Field**, **Pindah ke Deck**, atau **Hapus Kartu**.
3. **Mulai Belajar**:
   - Klik **Mulai Belajar** pada deck untuk masuk ke sesi FSRS / Uji Sistem / Pilihan Ganda / Ketik Jawaban.
   - Gunakan tombol **Belajar Terpandu** untuk mengenalkan kosakata atau bunpou baru secara bertahap.
4. **Latihan Immersion & Bookmark**:
   - Catat materi bacaan/video harian di `/immersion` dan simpan kosakata baru yang ditemukan ke `/bookmarks` untuk dipromosikan ke deck pilihan Anda.

> Untuk panduan format file, sintaks furigana (`[Kanji|yomi]` / `Kanji[yomi]`), markdown, dan skema JSON/MCP bagi AI, lihat [docs/README.md](docs/README.md).

---

## Menjalankan Secara Lokal

### Prasyarat
- Node.js 20+ dan npm

### Cara Tercepat (1-Klik di Windows)

Cukup klik ganda (double-click) file **[Start-Ngapal-Jepang.bat](Start-Ngapal-Jepang.bat)** di folder utama proyek:

- **Pada klik pertama**, script akan otomatis memasang dependensi (`npm install`), membuat file `.env` & database SQLite lokal tersendiri untuk pengguna tersebut, membangun aplikasi (`npm run build`), lalu menjalankan server dan membuka aplikasi langsung dalam jendela tersendiri (mode `--app` di Microsoft Edge atau Google Chrome).
- **Pada klik berikutnya**, proses instalasi dan build dilewati sehingga aplikasi langsung terbuka dalam hitungan detik.
- Untuk mematikan aplikasi, cukup tutup jendela terminal **Ngapal Jepang**.

### Instalasi Manual (Terminal)

```bash
# 1. Install dependencies
npm install

# 2. Konfigurasi environment (opsional, untuk mengaktifkan proteksi login)
# Buat file .env dengan:
# DATABASE_URL="file:./dev.db"
# APP_PASSWORD="password-opsional"

# 3. Sinkronkan skema database SQLite dengan Prisma
npx prisma db push

# 4. Jalankan server development
npm run dev
```

Buka `http://localhost:3000` di browser.

### Perintah Lainnya

```bash
npm run build   # Build produksi & cek TypeScript
npm run start   # Jalankan hasil build produksi
npm run lint    # Jalankan ESLint
npm run mcp     # Jalankan MCP server lokal (mcp/server.ts)
```

---

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **Styling**: Tailwind CSS v4, `lucide-react`
- **Database**: Prisma ORM + SQLite
- **Spaced Repetition**: `ts-fsrs`
- **Audio & AI Offline**: `msedge-tts`, `@huggingface/transformers`, `@google/genai`
- **Import & OCR**: `jszip`, `sql.js`, `tesseract.js`
- **MCP Integration**: `@modelcontextprotocol/sdk`

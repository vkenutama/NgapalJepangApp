I have audited the entire Smart Review pipeline across the codebase—including `prisma/schema.prisma`, `src/lib/mastery-judge.ts`, `src/lib/fsrs.ts`, `src/lib/answer-grader.ts`, `src/lib/semantic-grader.ts`, `src/lib/speech-judge.ts`, `src/app/api/study/review/route.ts`, `src/app/api/study/queue/route.ts`, `src/app/api/study/undo/route.ts`, `src/app/api/stats/route.ts`, and `src/app/study/[deckId]/page.tsx`.

Hasil riset agen sebelumnya sudah akurat di level konsep, tetapi setelah audit mendalam langsung ke kode, ada **8 celah teknis & pedagogis yang lebih dalam** yang saat ini secara nyata melemahkan akurasi penilaian, pemilihan soal, dan penjadwalan Smart Review.

---

# 1. Temuan Riset Mendalam (Audit Kode Smart Review)

## A. Celah Model Penguasaan (Mastery Model) — Lebih Parah dari Sekadar "Satu Skor"
1. **Satu stage & satu skor untuk semua skill, dan bisa "melompat" hanya dengan 3 klik benar**
   - Di `src/lib/mastery-judge.ts:384-405`, setiap jawaban `Good`/`Easy` langsung menaikkan `masteryStage + 1` (dari 0 → 1 → 2 → 3) dan `masteryScore +20/+25`.
   - Artinya: benar 1× di `quiz_meaning` (pilihan ganda), 1× di `type_reading`, 1× di `type_meaning` langsung mendorong kartu ke `Stage 3 (Mastered)`.
   - Sebaliknya, jika salah 1× di `cloze_context` (Stage 3), kartu turun ke Stage 2 (`type_meaning`), lalu benar sekali langsung balik ke Stage 3—padahal mungkin user tidak pernah menguji **produksi bahasa Jepang** (`produce_japanese`) atau **bacaan kanji** lagi karena stage-nya sudah terkunci di 3.
2. **Tahap 3 (`masteryStage === 3`) tidak pernah menguji ulang bacaan kanji (`type_reading`) atau arti (`type_meaning`)**
   - Di `src/lib/mastery-judge.ts:318-326`, begitu kartu menyentuh Stage 3 dan punya kalimat contoh, `selectNextChallenge` **selalu** memilih `cloze_context` terus-menerus (selain `speak_japanese` tiap `reps % 4 === 1`). Skill membaca kanji murni dan recall arti tidak pernah diverifikasi ulang kecuali kartu jatuh dulu.
3. **`readingHits` dan `recallHits` tidak punya denominator (`attempts`) dan tidak digunakan untuk keputusan apa pun**
   - Keduanya disimpan di `Card` (`prisma/schema.prisma:85-86`), hanya ditambah `+1` saat Good/Easy, tidak pernah dibaca oleh `selectNextChallenge` maupun FSRS, dan hanya ditampilkan pasif di `CardProgressModal.tsx` & `ReviewCardDetailModal.tsx`.
4. **In-session retry (`isSessionRetry`) tetap menaikkan `masteryStage` & `masteryScore`!**
   - Di `src/app/api/study/review/route.ts:35` & `137-150`: saat user salah (`Again`), kartu di-requeue 3 kartu kemudian (`isSessionRetry = true`). `applyFsrs` memang `false`, **tetapi `masteryPatch` tetap dijalankan!**
   - Akibatnya: user salah → turun stage (`-1`, `-25` poin), lalu 3 kartu kemudian ingat dari *working memory* jangka pendek → langsung naik lagi `+1` stage dan `+20/+25` poin. Ini menciptakan *illusion of competence* (efek ingatan jangka pendek dikira penguasaan jangka panjang).

## B. Celah Grading & Penilaian (Reliability of Judgment)
5. **`gradeReadingAnswer` memakai perbandingan karakter per indeks (bukan Levenshtein!)**
   - Lihat `src/lib/mastery-judge.ts:134-139`:
     ```ts
     for (let i = 0; i < Math.min(normIn.length, normTarget.length); i++) {
       if (normIn[i] === normTarget[i]) same++;
     }
     ```
   - Jika targetnya `たべる` dan user typo 1 huruf di awal (`あべる` vs salah ketik `ったべる` yang menggeser seluruh indeks), semua karakter berikutnya dianggap salah (`same = 0`). Padahal `levenshtein` sudah tersedia di `src/lib/answer-grader.ts`.
   - Selain itu, `ROMAJI_TABLE` tidak mencakup kombinasi umum seperti `nn` → `ん`, `ltsu/xtu` → `っ`, `fa/fi/fe/fo`, `ti/tu`, `di/du`, `va/vi/vu/ve/vo`, atau panjang vokal `ー` vs `う/お` (mis. `toukyou` vs `とうきょう`).
6. **`Easy` (Rating 4) diberikan terlalu mudah pada Pilihan Ganda (`quiz_meaning`)**
   - Di `src/lib/mastery-judge.ts:384-395`, syarat `Easy` hanyalah `accuracyScore >= 0.92 && responseTimeMs <= 4000`.
   - Menekan tombol `1-4` pada pilihan ganda dalam < 4 detik itu sangat normal (pengenalan pasif, bukan penguasaan mendalam), sehingga kartu baru di Stage 0 sangat sering langsung mendapat `Rating.Easy` (+25 mastery, jadwal FSRS loncat ke 3 hari) hanya dari menebak/mengenali 1 dari 4 pilihan.
7. **Distraktor Pilihan Ganda (`quizOptions`) diambil secara acak tanpa mempertimbangkan kemiripan, dan saat deck kecil hanya dari antrean aktif**
   - Di `src/app/study/[deckId]/page.tsx:490-508`, distraktor diambil dari `cardsRef.current` (antrean sesi saat ini). Jika hari ini hanya ada 2 kartu jatuh tempo, `quizOptions.length < 3`, sehingga `resolveChallengeForChoiceCount` terpaksa membatalkan `quiz_meaning` dan langsung melempar kartu baru ke `type_meaning`.
8. **Masalah `speak_japanese` & `SpeechInputPad`**
   - `speech-judge.ts` hanya membandingkan transkrip teks Web Speech API (`ja-JP`) dengan Levenshtein. Web Speech API sering mengubah homofon (mis. `橋` vs `箸` vs `端` → `はし`) atau memotong kata pendek 1-2 mora. Karena `speak_japanese` tetap memicu FSRS + `masteryStage + 1`, false-negative dari mic/STT dapat merusak jadwal FSRS kartu yang sebenarnya sudah dikuasai.
9. **Kelemahan Cloze (`buildClozePrompt`) untuk kata kerja / kata sifat terkonjugasi**
   - Di `src/lib/mastery-judge.ts:178-195`, `buildClozePrompt` hanya mencocokkan exact substring `rawTarget` (dan versi tanpa `する`). Jika kosakatanya `食べる` tapi di kalimat contoh muncul `食べました` atau `食べて`, cloze gagal mendeteksi sehingga fallback ke `produce_japanese`.
10. **Interaksi FSRS & `Redo` bug ringan**
    - Di `src/lib/fsrs.ts:33`, `enable_short_term: false` dan ada custom capping manual (`Math.min(days, ...)`), yang bagus untuk mencegah lonjakan ekstrem, tetapi `scheduleSimpleFsrs` menimpa `due` dan `scheduled_days` setelah `scheduler.next()` tanpa menyesuaikan `stability`—sehingga untuk kartu yang intervalnya di-cap, `stability` di DB bisa sedikit lebih tinggi dari `scheduledDays` aktual.
    - Di `src/app/study/[deckId]/page.tsx:904-913`, `handleRedo` mengirim `rating` manual tanpa `systemJudged: true` & `systemTelemetry`, sehingga saat Redo di Smart Review, `masteryScore/masteryStage` tidak ikut ter-replay.

## C. Celah Pengukuran Efektivitas (Analytics & Retention Validation)
11. **Belum ada bukti retensi nyata per skill & per horizon waktu (7 hari / 30 hari)**
    - `ReviewLog` sudah menyimpan `challengeType`, `rating`, `responseTimeMs`, `peekedFurigana`, `systemJudged`, `fsrsApplied`, dan `stabilityBefore`—**tetapi `/api/stats/route.ts` belum pernah mengagregasi data ini!**
    - Saat ini tidak ada metrik:
      - *True Retention* (akurasi review untuk kartu `stateBefore === 2` dengan interval ≥ 7 hari dan ≥ 30 hari).
      - Akurasi & waktu respons **per jenis tantangan / per skill** (`recognition`, `reading`, `recall`, `production`, `context`, `speech`).
      - Persentase *peek furigana* dan *lapse rate* per skill.
      - *Leech detection* (kartu yang gagal berulang kali di skill tertentu).

---

# 2. Rencana Penyempurnaan Smart Review (Terstruktur & Bertahap)

Saya mengusulkan penyempurnaan dalam **4 Fase yang saling melengkapi** (kompatibel penuh dengan SQLite/Electron lewat additive schema upgrade seperti `src/lib/schema-upgrades.ts`):

## Fase 1: Multi-Skill Mastery Model (Fondasi Utama)
Memisahkan penguasaan kartu dari 1 skor tunggal menjadi **4 dimensi skill independen** (+ opsional `speech` terpisah sebagai latihan non-destruktif):

| Dimensi Skill | Tantangan yang Mengukur | Kondisi Berlaku |
| :--- | :--- | :--- |
| **1. Meaning Recognition** (`meaningRec`) | `quiz_meaning`, `quiz_setsuzoku` | Semua kartu |
| **2. Reading / Kanji** (`reading`) | `type_reading` | Hanya kartu dengan Kanji + field `reading` |
| **3. Meaning Recall** (`meaningRecall`) | `type_meaning` | Semua kartu (forward) |
| **4. Production & Context** (`production`) | `produce_japanese`, `cloze_context` | Kartu dengan kata Jepang / kalimat konteks |
| *(Opsional)* **5. Speech Practice** (`speech`) | `speak_japanese` | Mode Bicara aktif — dicatat terpisah agar STT error tidak merusak skor utama |

**Perubahan Schema (`prisma/schema.prisma` + `src/lib/schema-upgrades.ts`):**
- Tambahkan kolom `skillStatsJson String?` di model `Card` (additive nullable column — 100% aman untuk DB existing & Electron tanpa migrasi destruktif) berisi JSON terstruktur per skill:
  ```ts
  {
    recognition: { attempts: number; correct: number; streak: number; score: number; lastTestedAt: string | null },
    reading:     { attempts: number; correct: number; streak: number; score: number; lastTestedAt: string | null },
    recall:      { attempts: number; correct: number; streak: number; score: number; lastTestedAt: string | null },
    production:  { attempts: number; correct: number; streak: number; score: number; lastTestedAt: string | null },
    speech?:     { attempts: number; correct: number; lastTestedAt: string | null }
  }
  ```
- Tambahkan kolom `accuracyScore Float?` dan `skillKey String?` di `ReviewLog` (additive nullable) agar setiap review menyimpan skor akurasi numerik dan dimensi skill yang diuji.
- **Backward Compatibility**: `masteryScore` dan `masteryStage` tetap dipertahankan sebagai **derived aggregate** (mis. `masteryScore` = rata-rata tertimbang skill yang berlaku; `masteryStage = 3` **hanya tercapai jika semua skill yang berlaku memenuhi ambang minimum**, bukan hanya salah satu!).

## Fase 2: Adaptive Challenge Selector & Perbaikan Fairness Penilaian
1. **Skill-Targeted Challenge Selection (`selectNextChallenge`)**:
   - Alih-alih linear `stage 0 → 1 → 2 → 3` yang terkunci di `cloze_context`:
     - Kartu baru tetap mulai dari pengenalan (`quiz_meaning` jika tersedia distraktor).
     - Setelah itu, sistem memilih **skill yang skornya paling lemah** atau **paling lama tidak diuji** (*weakest-skill-first* dengan *interleaving* agar kartu yang sudah di Stage 3 tetap sesekali diuji ulang `type_reading` atau `type_meaning` jika sudah lama tidak diuji).
     - Kartu yang lemah di `reading` akan otomatis mendapat lebih banyak `type_reading`, tanpa menaikkan skor `production`.
2. **Isolasi In-Session Retry (`isSessionRetry`)**:
   - Saat retry dalam sesi yang sama (`isSessionRetry = true`), `applyFsrs = false` **DAN** tidak menaikkan `masteryStage` / `skill.score` (hanya mencatat *relearned in-session* sebagai verifikasi *working memory*). Penguasaan sejati hanya naik saat berhasil pada review terjadwal berikutnya (*delayed retrieval*).
3. **Kalibrasi Rating `Easy` & `speak_japanese`**:
   - Batasi rating maksimal `quiz_meaning` / `quiz_setsuzoku` (pilihan ganda) ke **`Good` (3)** — `Easy` (4) hanya bisa diperoleh dari *active recall/production* (`type_reading`, `type_meaning`, `produce_japanese`, `cloze_context`).
   - Untuk `speak_japanese`: pisahkan statusnya sebagai latihan pelafalan (atau beri tombol *"STT salah dengar / Ulangi"* & *"Lewati tanpa penalti FSRS"*) agar error mikrofon/homofon browser tidak menurunkan jadwal FSRS.
4. **Perbaikan Grader & Cloze**:
   - Ubah `gradeReadingAnswer` agar menggunakan **Levenshtein distance** (bukan per-index matching) + lengkapi `ROMAJI_TABLE` (`nn`, `ltsu`/`xtu`, `fa/fi/fe/fo`, dll.).
   - Perluas `buildClozePrompt` agar bisa mencocokkan bentuk stem kata kerja/sifat umum (mis. godan/ichidan stem sebelum konjugasi) sehingga lebih banyak kartu bisa masuk `cloze_context`.
   - Ambil pool distraktor pilihan ganda dari **deck** (lewat `/api/study/queue`), bukan hanya dari antrean kartu due hari ini, agar sesi dengan 1–2 kartu due tetap punya 4 pilihan ganda yang valid.
   - Perbaiki `handleRedo` agar ikut mengirim telemetry Smart Review dan merestore `skillStatsJson` di `undo/route.ts`.

## Fase 3: Transparansi UI Multi-Skill
- **Di Smart Review (`src/app/study/[deckId]/page.tsx`)**:
  - Tampilkan badge kecil alasan pemilihan tantangan, mis. `"Fokus: Bacaan Kanji (45%)"` atau `"Verifikasi: Produksi"`, agar user paham kenapa soal itu muncul.
  - Pada Verdict Panel, tampilkan progres skill spesifik yang baru diuji (mis. `Bacaan Kanji: 45% → 65%` di samping agregat kartu).
- **Di `CardProgressModal.tsx` & `ReviewCardDetailModal.tsx`**:
  - Ganti angka mentah `readingHits` / `recallHits` dengan breakdown per skill: **Pengenalan Arti**, **Bacaan Kanji**, **Recall Arti**, **Produksi/Konteks** lengkap dengan bar progres & akurasi (`benar / percobaan`).

## Fase 4: Validasi Efektivitas & Retention Analytics (Bukti Empiris)
Menambahkan analitik retensi nyata di `/api/stats/route.ts` dan halaman statistik/dashboard:
1. **True Retention by Horizon**:
   - Akurasi review FSRS (`stateBefore === 2`, bukan retry) untuk kartu dengan interval **1–6 hari**, **7–29 hari**, dan **≥ 30 hari** — langsung menjawab kebutuhan verifikasi retensi 7 hari & 30 hari.
2. **Performa per Skill / Jenis Tantangan**:
   - Tabel/ringkasan akurasi (%), jumlah percobaan, rata-rata waktu respons, dan rasio *peek furigana* untuk setiap `challengeType` / `skillKey`.
3. **Weak-Skill & Leech Insights**:
   - Menyorot skill terlemah pengguna secara keseluruhan (mis. *"Bacaan Kanji 62% vs Pengenalan Arti 91%"*) + tombol cepat *"Latih Kartu Lemah di Skill Ini"*.

---

## Tradeoff & Pertimbangan Desain
- **Menyimpan skill di kolom JSON `Card.skillStatsJson` vs tabel terpisah `CardSkill`**:
  - *Tradeoff*: Kolom JSON di `Card` sangat ringan, zero extra JOIN di `/api/study/queue` (penting karena queue bisa memuat ratusan kartu), dan sangat mudah di-upgrade secara idempotent di Electron SQLite melalui `schema-upgrades.ts`. Kekurangannya: tidak bisa di-`ORDER BY` langsung di SQL per skill, tetapi sorting/filtering di level JS untuk 50–2000 kartu sangat cepat (< 5ms) dan agregasi analitik tetap berbasis `ReviewLog` yang sudah terindeks.
- **Satu jadwal FSRS per kartu + pemilihan skill adaptif vs 4 jadwal FSRS terpisah per kartu**:
  - *Tradeoff*: 4 jadwal FSRS terpisah akan melipatgandakan beban review harian user hingga 3–4× (sering menyebabkan *review burnout*). Mempertahankan **1 jadwal FSRS per kartu** tetapi memilih **tantangan pada skill terlemah** setiap kali kartu jatuh tempo (plus *bonus practice* opsional untuk skill lemah) memberikan keseimbangan terbaik antara akurasi pedagogis dan kenyamanan belajar harian.

---

Jika rencana 4 fase ini sesuai dengan arah yang Anda inginkan—atau jika Anda ingin memprioritaskan fase tertentu dulu (misalnya **Fase 1 + Fase 2** terlebih dahulu, atau langsung semua fase)—silakan **toggle to Act mode** dan beri tahu cakupan yang ingin dieksekusi.

---

# Integrasi Perilaku Penjadwalan Anki/FSRS

Rujukan implementasi: [Anki Deck Options](https://docs.ankiweb.net/deck-options.html). Anki mengelompokkan pengaturan yang dapat dibagi lewat preset, menyebut pengaturan deck pada umumnya tidak retroaktif, dan menyediakan opsi **Reschedule cards on change** untuk menghitung ulang due date ketika FSRS diaktifkan atau parameter FSRS/desired retention diubah. Reschedule dapat menaikkan beban review dengan tajam.

Keputusan untuk aplikasi ini:

1. `AppSettings.maximumInterval` menjadi batas global/default. `Deck.maximumInterval` nullable menjadi override per deck; nilai kosong mewarisi global. Review memakai override berdasarkan deck tempat kartu berada, termasuk saat sesi mencakup semua deck. Pratinjau Again/Hard/Good/Easy harus memakai batas efektif yang sama dengan penyimpanan hasil review.
2. Mengubah batas global atau override deck **tidak mengubah due date dan interval kartu yang sudah tersimpan**. Batas hanya dipakai ketika review berikutnya menghasilkan jadwal baru. Ini mempertahankan perilaku default Anki dan mencegah banyak kartu muncul sekaligus tanpa persetujuan.
3. Bila reschedule untuk kartu lama ditambahkan nanti, sediakan sebagai tindakan eksplisit terpisah dengan cakupan deck dan ringkasan dampak sebelum perubahan. Jangan jalankan reschedule hanya karena pengguna menyimpan batas maksimum.
4. Refresh antrean Smart Review hanya memilih ulang kandidat/tantangan dari statistik skill terbaru; tindakan itu tidak boleh mengubah due date FSRS. Penjadwalan review dan pemilihan skill tetap dua keputusan terpisah, dengan satu jadwal FSRS per kartu agar beban tidak berlipat.
5. Retry dalam sesi dicatat terpisah dari review tertunda dan dikecualikan dari analitik akurasi/retensi per skill. Mengingat jawaban beberapa kartu setelah gagal bukan bukti retensi jangka panjang.

Perubahan implementasi di branch `codex/smart-review-fsrs-settings` menambahkan override nullable per deck dan memakai batas efektif itu untuk menghitung jadwal baru serta preview rating. Kolom baru ditambahkan melalui upgrade SQLite aditif agar database Electron yang sudah ada tetap dapat dibuka.

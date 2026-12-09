# Ngapal Jepang Clipper (Chrome Extension)

Ekstensi Chrome (Manifest V3) untuk mendeteksi teks Jepang secara otomatis di web dan menyimpan **Kotoba**, **Bunpou**, artikel **Dokkai**, dan video **Douga** langsung dari browser PC ke aplikasi **Ngapal Jepang**.

## Cara Pasang / Update di Google Chrome / Edge

1. Pastikan aplikasi **Ngapal Jepang** sedang berjalan (`npm run dev` di `http://localhost:3000`).
2. Buka Chrome dan kunjungi `chrome://extensions/`.
3. Aktifkan **Developer mode** (pojok kanan atas).
4. Klik **Load unpacked** (Muat ekstensi yang belum dibuka paketnya), atau klik ikon **Reload (↻)** jika ekstensi sudah terpasang sebelumnya.
5. Pilih folder `chrome-extension` di dalam proyek ini:
   `e:\Projects\4 - Ngapal Jepang App Fix\chrome-extension`

## Fitur Utama

- **Floating Bubble & Deteksi Teks Jepang Otomatis**:
  - Blok teks yang mengandung huruf Jepang (Kanji, Hiragana, atau Katakana) di halaman web mana saja.
  - Bubble mengambang akan muncul otomatis dengan:
    - **Deteksi Status**: Memeriksa apakah kata/pola sudah ada di **Deck** (lengkap dengan bacaan, arti, dan status penguasaan) atau sudah ada di **Bookmark**.
    - **Ekstraksi Kalimat Konteks**: Otomatis mengambil kalimat di sekitar kata yang diblok agar bisa ikut disimpan.
    - **Simpan Cepat**: Tombol **+ Kotoba** dan **+ Bunpou** (plus input opsional untuk cara baca & arti).
- **Toggle Global & Per-Situs**:
  - Buka popup ekstensi untuk menyalakan/mematikan **Floating Bubble** secara global, atau menonaktifkannya hanya di situs tertentu.
- **Shortcut Keyboard (`Alt+S`)**:
  - Blok teks di halaman web lalu tekan **`Alt+S`** untuk langsung menyimpannya ke Bookmark (Kotoba) beserta kalimat konteksnya.
- **Klik Kanan di Web / YouTube**:
  - Blok kata atau pola tata bahasa → klik kanan → **Simpan "..." ke Bookmark (Kotoba / Bunpou)**.
  - Klik kanan di halaman artikel atau YouTube → **Simpan halaman ini ke Immersion (Dokkai / Douga)** (otomatis mendeteksi YouTube sebagai Douga dan menjadwalkannya untuk hari ini).
- **Popup Ekstensi**:
  - Klik ikon **覚** di toolbar Chrome untuk membuka form cepat **Bookmark** (otomatis terisi jika ada teks yang sedang diblok) atau **Immersion**.

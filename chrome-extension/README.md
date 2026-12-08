# Ngapal Jepang Clipper (Chrome Extension)

Ekstensi Chrome (Manifest V3) untuk menyimpan **Kotoba**, **Bunpou**, artikel **Dokkai**, dan video **Douga** langsung dari browser PC ke aplikasi **Ngapal Jepang**.

## Cara Pasang di Google Chrome / Edge

1. Pastikan aplikasi **Ngapal Jepang** sedang berjalan (`npm run dev` di `http://localhost:3000`).
2. Buka Chrome dan kunjungi `chrome://extensions/`.
3. Aktifkan **Developer mode** (pojok kanan atas).
4. Klik **Load unpacked** (Muat ekstensi yang belum dibuka paketnya).
5. Pilih folder `chrome-extension` di dalam proyek ini:
   `e:\Projects\4 - Ngapal Jepang App Fix\chrome-extension`

## Cara Pakai

- **Klik Kanan di Web / YouTube**:
  - Blok kata atau pola tata bahasa → klik kanan → **Simpan "..." ke Bookmark (Kotoba / Bunpou)**.
  - Klik kanan di halaman artikel atau YouTube → **Simpan halaman ini ke Immersion (Dokkai / Douga)** (otomatis mendeteksi YouTube sebagai Douga dan menjadwalkannya untuk hari ini).
- **Popup Ekstensi**:
  - Klik ikon **覚** di toolbar Chrome untuk membuka form cepat **Bookmark** atau **Immersion** (judul & URL tab aktif otomatis terisi).

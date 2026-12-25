# Panduan Visual Money Save

Tema terang monokrom, terinspirasi shadcn/ui: latar abu-abu muda, kartu putih dengan garis tipis, dan tipografi Geist. Merah hanya untuk peringatan, kesalahan, dan aksi destruktif; bukan aksen dekoratif.

## Tata letak bersama

**Ringkasan, Periode Gaji, Transaksi, dan Rekening** memakai `.app-shell`, `.workspace`, `.page-intro`, dan `.panel` yang sama. Pada viewport dan zoom yang sama, posisi judul serta tepi kiri dan kanan panel utama harus sejajar saat berpindah halaman, termasuk saat satu halaman lebih pendek dan tidak membutuhkan gulir vertikal.

| Elemen | Patokan |
|---|---|
| Sidebar desktop | 216 px, latar `--color-surface-alt` |
| Navigasi layar kecil | Pindah ke atas pada lebar ≤ 48 rem |
| `.workspace` | Lebar 100% dari area di samping sidebar, maksimum 1280 px **termasuk padding**, terpusat |
| Padding `.workspace` | `clamp(16px, 4vw, 48px)` |
| Jarak di `.workspace` | 48 px pada desktop; 24 px pada lebar ≤ 48 rem |
| Jarak di `.page-intro` | 8 px |
| Panel utama `.panel` | Mengisi lebar area isi; padding 20 px; jarak antarblok di dalam panel 16 px |
| Kartu isi | Padding 12 px dan jarak antarkartu 8 px |
| Login | Kartu terpusat dengan lebar maksimum 29 rem; tetap memakai gaya `.panel` dan kontrol global |

Jangan memberi Ringkasan `max-width`, padding luar, skala tipografi, atau palet khusus. Perbedaan tinggi panel, jumlah kolom, dan kepadatan isi boleh mengikuti kebutuhan. Grid metrik, daftar, atau toolbar di dalam panel tidak boleh mempersempit panel utama. Jika scrollbar menggeser lebar atau posisi konten antarhalaman, perbaiki di tata letak global, bukan dengan kompensasi khusus satu halaman.

## Warna dan permukaan

| Token | Nilai | Pemakaian |
|---|---|---|
| `--color-canvas` | `#f5f5f5` | Latar halaman, input, dan tombol sekunder |
| `--color-paper` | `#ffffff` | Panel utama |
| `--color-surface-alt` | `#fafafa` | Sidebar dan kartu isi |
| `--color-ink` | `#0a0a0a` | Teks utama, judul, dan latar tombol utama |
| `--color-ink-soft` | `#171717` | Aksen netral gelap, hover tombol utama, dan badge solid |
| `--color-mid-gray` | `#595959` | Teks sekunder, petunjuk, dan placeholder |
| `--color-hairline` | `#e5e5e5` | Pemisah, garis kontrol, dan garis putus-putus kondisi kosong |
| `--color-card-border` | `#d4d4d4` | Satu garis solid 1 px untuk panel utama dan kartu isi |
| `--color-ember` | `#e7000b` | Peringatan, kesalahan, dan aksi destruktif |

Gunakan permukaan solid, tanpa gradien atau bayangan berwarna. Panel utama memakai `--shadow-card: 0 1px 2px rgb(0 0 0 / 4%)`. Jangan menambahkan outline atau bayangan menyebar untuk menggandakan garis kartu. Kartu isi tidak memerlukan bayangan tambahan. Untuk keadaan peringatan atau kesalahan, sertakan label atau pesan; jangan mengandalkan warna saja.

## Tipografi

Gunakan **Geist Sans** dari paket lokal melalui `--font-geist-sans`, dengan Inter lalu font sistem sebagai cadangan. Gunakan fitur OpenType `"ss01" on` dan `"cv11" on` secara global. Bobot dasar 400, bobot kontrol dan label 500, serta bobot judul dan nominal utama 600. Peran yang sama harus memakai ukuran, bobot, dan jarak huruf yang sama di setiap halaman.

| Peran | Ukuran | Bobot | Tinggi baris dan jarak huruf |
|---|---|---|---|
| Judul halaman (`h1`) | `clamp(30px, 5vw, 48px)` | 600 | 1.1; `-0.05em` |
| Judul panel (`h2`) | 24 px | 600 | 1.33; `-0.025em` |
| Judul kartu atau subbagian (`h3`) | 16 px | 600 | 1.5 |
| Judul kecil (`h4`) | 14 px | 600 | 1.43 |
| Deskripsi halaman | 16 px | 400 | 1.43 |
| Teks isi, petunjuk, dan breadcrumb | 14 px | 400 | 1.43 |
| Tombol dan label formulir | 14 px | 500 | 1.43 |
| Teks input dan pilihan | 14 px; 16 px pada lebar ≤ 28 rem | 400 | 1.43 |
| Caption dan label metrik | 12 px | 500 | Huruf kapital; `0.05em` |
| Badge | 12 px | 500 | 1.43 |
| Nominal metrik | `clamp(18px, 11cqi, 36px)` (mengikuti lebar kolom) | 600 | 1.2; `-0.025em` |

Ringkasan dan Periode Gaji memakai grid metrik yang sama. Lebar minimum kolom 17 rem jika ruang cukup; pada layar sempit, grid menjadi satu kolom. Pakai angka tabular dan prioritaskan nominal dalam satu baris, dengan pembungkusan sebagai cadangan untuk isi yang sangat panjang agar tidak muncul gulir horizontal.

## Komponen

| Komponen | Ketentuan |
|---|---|
| Panel utama | Putih, radius 24 px, border 1 px `--color-card-border`, padding 20 px, bayangan halus |
| Kartu alokasi, rekening, dan transaksi | Latar `--color-surface-alt`, radius 10 px, border 1 px `--color-card-border`, padding 12 px |
| Kondisi kosong | Tetap di dalam panel utama; latar `--color-surface-alt` dengan garis putus-putus 1 px `--color-hairline` |
| Tombol | Radius 18 px, tinggi minimum 36 px. Primer: `--color-ink` dengan teks terang. Sekunder: `--color-canvas` dengan teks gelap. Varian outline memakai `--color-hairline`. |
| Input dan pilihan | Radius 18 px, tinggi minimum 40 px, latar `--color-canvas`. Saat fokus, tampilkan indikator fokus yang jelas. |
| Badge | Radius 18 px, padding 2 px 8 px. Netral: latar `--color-canvas`; solid: latar `--color-ink-soft` dengan teks terang. |
| Breadcrumb | 14 px; segmen aktif memakai `--color-ink`, segmen lain memakai `--color-mid-gray` |

## Penerapan dan pengecekan

- Simpan token dan kelas bersama di [CSS global](./app/globals.css). Gunakan ulang komponen dan kelas standar alih-alih menyalin CSS atau memberi gaya khusus per halaman untuk peran yang sama.
- Kalau patokan berubah, perbarui panduan dan aturan global bersama-sama. Tampilan tetap berfokus pada data dan fungsi; tidak perlu ilustrasi atau dekorasi tambahan.
- Bandingkan Ringkasan, Periode Gaji, Transaksi, dan Rekening pada ukuran viewport dan zoom yang sama di desktop dan HP. Cek posisi judul, lebar panel utama, padding, keluarga dan ukuran font, warna, serta garis kartu. Uji juga keadaan tanpa data dan isi panjang.

# Rencana MVP Money Save

**Status:** Rencana MVP dengan keputusan pengguna tentang penyimpanan, login, periode gaji, dan cicilan emas. Belum masuk implementasi.

## Tujuan

Aplikasi web pribadi untuk mengetahui ke mana gaji dialokasikan, dari rekening mana uang masuk atau keluar, dan berapa tabungan yang benar-benar tercatat. Versi pertama fokus pada input manual dan evaluasi per periode gaji.

## Ringkasan alur

1. **Masuk dan siapkan rekening:** login dengan username dan password, lalu tambah rekening bank, e-wallet, atau uang tunai beserta saldo awal. Tandai akun yang dipakai khusus untuk tabungan.
2. **Mulai periode gaji:** catat gaji bersih sebagai transaksi IN ke rekening penerima. Periode dimulai pada tanggal gaji masuk dan berakhir sehari sebelum gaji berikutnya. Transaksi sebelum gaji pertama tidak terkait periode. Aplikasi menyalin template alokasi; nominal salinan bisa diedit tanpa mengubah template atau periode lama.
3. **Atur rencana:** tentukan target tabungan per periode dalam rupiah atau persen dari gaji bersih. Aplikasi menampilkan `gaji bersih − total alokasi − target tabungan` sebagai sisa dana belum dialokasikan atau kekurangan rencana.
4. **Catat transaksi:** pilih jenis transaksi, tanggal, nominal, dan akun yang terkait. Transaksi OUT ditautkan ke alokasi atau ditandai **Di luar alokasi**.
5. **Evaluasi:** lihat rencana, terpakai, dan sisa per alokasi, progres tabungan, serta selisih antara saldo catatan dan saldo aktual.

## Template alokasi awal

| Alokasi | Nominal |
|---|---:|
| Kos | Rp1.200.000 |
| Kirim orang tua | Rp500.000 |
| Cicilan emas | Rp600.000 |
| Cicilan seserahan | Rp400.000 |
| Internet | Rp150.000 |
| Parkir dan kas | Rp105.000 |
| Makan kantor (Rp50.000 × 22 hari kerja) | Rp1.100.000 |
| Listrik | Rp100.000 |
| Bensin | Rp200.000 |
| **Total** | **Rp4.355.000** |

## Ketentuan pencatatan

| Jenis | Data utama | Dampak |
|---|---|---|
| **IN** | Sumber pemasukan, akun tujuan | Menambah saldo tujuan. Hanya transaksi gaji yang menjadi dasar target persen; pemasukan lain tetap tercatat terpisah. |
| **OUT** | Akun asal, alokasi atau penanda **Di luar alokasi** | Mengurangi saldo asal. Jika terkait alokasi, menambah nominal terpakai pada alokasi tersebut. Kirim uang ke orang lain termasuk OUT. |
| **TRANSFER** | Akun asal dan akun tujuan yang berbeda, keduanya milik sendiri | Mengurangi saldo asal dan menambah saldo tujuan dalam satu transaksi. Top up e-wallet dan tarik tunai bukan belanja. Biaya admin, jika ada, dicatat sebagai OUT terpisah. |

- **Rencana bukan transaksi.** Membuat atau mengubah alokasi dan target tidak mengubah saldo. Target tabungan tidak dikunci di 60%.
- **Cicilan emas** dicatat sebagai OUT pada alokasinya dan tidak dihitung ke target tabungan tunai.
- **Usulan realisasi tabungan tunai:** transfer dari akun biasa ke akun tabungan menambah progres periode; transfer balik atau OUT langsung dari akun tabungan mengurangi progres. Transfer antar-akun tabungan tidak mengubah progres. Saldo awal tabungan dan pemasukan non-gaji yang langsung masuk ke akun tabungan tidak otomatis dihitung sebagai setoran periode. Progres ini mengukur arus tabungan tercatat, bukan melacak asal setiap rupiah saat dana dari berbagai sumber tercampur.
- **Selisih saldo bukan transaksi.** Bandingkan saldo catatan dengan saldo aktual pada waktu pengecekan. Jika berbeda, tampilkan selisih untuk ditelusuri; jangan ubah saldo secara otomatis.
- Simpan nominal sebagai bilangan bulat rupiah. Tampilkan pengeluaran di luar alokasi dan alokasi yang melebihi rencana secara terpisah agar mudah dievaluasi.

## Layar MVP

- **Login:** username, password, dan aksi keluar setelah masuk.
- **Ringkasan:** gaji, alokasi, sisa atau kekurangan rencana, progres tabungan, dan pengeluaran di luar alokasi.
- **Periode Gaji:** catat gaji, kelola template dan salinan alokasi, ubah target, serta lihat periode sebelumnya.
- **Transaksi:** tambah, ubah, hapus, dan filter riwayat IN, OUT, dan TRANSFER.
- **Rekening:** daftar akun, saldo awal, saldo catatan, dan cek saldo aktual secara manual.

## Ketentuan konsistensi antarmuka

- [DESIGN.md](./DESIGN.md) adalah patokan visual proyek. Gunakan token dan kelas bersama dari [CSS global](./app/globals.css) untuk ukuran, warna, tipografi, jarak, dan bentuk komponen. Jika patokan perlu berubah, ubah secara global dan perbarui panduan; jangan membuat pengaturan khusus per halaman untuk peran yang sama.
- Ringkasan, Periode Gaji, Transaksi, dan Rekening wajib memakai kontainer `.workspace`, pola judul `.page-intro`, dan panel `.panel` yang sama. Pada lebar layar yang sama, tepi kiri dan kanan panel utama serta posisi judul harus sejajar. Tinggi panel dan jumlah kolom di dalamnya boleh berbeda sesuai isi.
- Login boleh memakai kontainer terpusat yang lebih sempit, tetapi tetap memakai palet, Geist, skala tipografi, dan gaya kartu serta kontrol yang sama.
- Sebelum perubahan visual dianggap selesai, bandingkan keempat halaman utama pada ukuran layar dan zoom yang sama di desktop dan HP. Periksa lebar kontainer, padding, judul, panel, dan kondisi tanpa data. Periksa juga bahwa konten panjang tidak menyebabkan gulir horizontal.

## Tech stack dan penyimpanan

| Bagian | Pilihan |
|---|---|
| Aplikasi | Next.js App Router + TypeScript; CSS responsif untuk HP dan desktop |
| Sisi server | Node.js LTS; Server Components untuk membaca data dan Server Actions untuk login serta perubahan data. Tidak memerlukan Vite atau Express terpisah. |
| Basis data | SQLite untuk MVP, melalui modul bawaan `node:sqlite` pada runtime Node.js. File database hanya diakses dari sisi server Next.js. |
| Autentikasi | Username dan password untuk satu akun pribadi. Password di-hash dengan Argon2id. Sesi dikelola di server, dengan cookie `HttpOnly`, `SameSite`, dan `Secure` saat HTTPS. |
| Pengujian | Vitest untuk perhitungan saldo, transfer internal, pemakaian alokasi, tabungan bersih, serta pemeriksaan akses data dengan dan tanpa sesi valid. |

- MVP tidak menyediakan pendaftaran publik. Akun awal dibuat saat penyiapan aplikasi, tanpa kredensial bawaan. Setiap operasi baca atau ubah data keuangan di server mewajibkan sesi yang valid.
- File SQLite disimpan di folder lokal yang persisten, di luar direktori publik, dan tidak dimasukkan ke Git. Gunakan fasilitas backup SQLite untuk menyalin database saat aplikasi berjalan.
- PostgreSQL, sinkronisasi bank, impor mutasi otomatis, dan penggunaan bersama tidak termasuk MVP.

## Penyiapan dan akses lokal di Windows

1. Gunakan **Node.js** yang mendukung `node:sqlite`. Tidak perlu memasang server database, memperbaiki layanan PostgreSQL, atau memasang XAMPP, Laragon, Apache, maupun Docker.
2. **DBeaver** opsional. Setelah aplikasi membuat file database, pilih koneksi **SQLite** dan arahkan ke file tersebut. Koneksi ini tidak membutuhkan host, port, atau password database. Login Money Save tetap berlaku untuk akses melalui aplikasi.
3. Setelah aplikasi dibuat dan database disiapkan, jalankan `npm run dev` dari CMD biasa dan buka `http://localhost:3000`. Browser berkomunikasi dengan Next.js, bukan langsung dengan SQLite.
4. Jika perlu akses dari HP satu Wi-Fi, jalankan Next.js agar bisa menerima koneksi LAN dan izinkan hanya port aplikasi pada firewall jaringan privat. Akses lewat IP lokal laptop. Gunakan HTTPS jika mengakses data keuangan dan memasukkan kredensial dari perangkat lain.

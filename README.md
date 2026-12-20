# Canopy + Pumpkin di Altare App Hosting

Dashboard Node.js adalah proses utama. Sesudah login, admin bisa menjalankan atau menghentikan Pumpkin (Minecraft Java 26.4) dan memakai konsol. Pumpkin disediakan sebagai binary rilis; tidak perlu build Rust.

## Form New app

Pilih repo GitHub yang **sudah memuat monorepo ini**, lalu isi:

| Kolom | Nilai |
|---|---|
| Branch / Root directory | `master` / `./` |
| Runtime | Node.js 22 atau lebih baru, Linux x86_64 |
| Install command | `npm ci` |
| Build command | `sh deploy/setup.sh "${MC_PORT:-25565}"` |
| Start command | `npm start` |
| Environment variables (wajib) | `DASHBOARD_USER` dan `DASHBOARD_PASSWORD`; simpan password unik sebagai secret |

Dashboard mendengarkan `0.0.0.0:$PORT` yang diberikan Altare. Buka URL **HTTPS** app, masukkan kredensial Basic Auth saat browser meminta, lalu tekan **Start server**. Tanpa kedua variabel login dashboard menolak start. Semua halaman dan API termasuk konsol memakai login yang sama. Jika proxy mengubah header Host sehingga aksi admin ditolak, isi `DASHBOARD_ORIGIN` dengan origin publik persis (contoh `https://canopy.example.com`, tanpa slash akhir).

**Koneksi pemain berbeda dari URL dashboard.** Untuk pemain dari luar, alokasikan port TCP publik terpisah dan set `MC_PORT` saat build sesuai port listener (default `25565`), berbeda dari `$PORT`. Jika plan hanya menyediakan ingress web, dashboard dan tombol start tetap berfungsi, tetapi pemain memerlukan alokasi atau tunnel TCP. Java memakai `online_mode = false`: nama pemain tidak diverifikasi melalui akun Microsoft.

### Minecraft lewat playit.gg (tanpa alokasi Altare tambahan)

1. Di [playit.gg](https://playit.gg/account/agents), buat agent untuk deployment ini dan ambil **secret key agent**. Simpan di Altare sebagai secret `PLAYIT_SECRET_KEY`.
2. Ubah **Build command** menjadi `sh deploy/setup.sh "${MC_PORT:-25565}" && sh deploy/install-playit.sh`. Start command tetap `npm start`. Deploy commit yang memuat installer tersebut. Dashboard menjalankan agent pada app Altare yang sama; lihat Logs Altare dan status agent di playit.gg.
3. Buat tunnel **Minecraft Java (TCP)** pada agent itu. Isi **local address** `127.0.0.1` dan **local port** `25565` (atau port Java yang tercetak di log Pumpkin). Jangan pilih port dashboard.
4. Klik **Start server** di Canopy. Masukkan alamat publik yang diberikan playit.gg ke **Multiplayer → Direct Connection**. Pemain tidak perlu memasang agent.

**Bedrock 1.26.70** juga berjalan saat Pumpkin dimulai. Build ini menggunakan NetherNet di `19132`: signaling melalui TCP dan ICE melalui UDP. Tunnel Java ke `25565` tidak membawa trafik Bedrock. Untuk akses publik, jalur TCP dan UDP serta alamat/port kandidat ICE yang diumumkan Pumpkin harus bisa dijangkau klien Bedrock; tunnel Bedrock UDP saja tidak cukup.

Setup mengunduh Pumpkin dari rilis terkunci, memeriksa SHA-256 dan membuat `pumpkin-server/pumpkin.toml` bila belum ada. Runtime memerlukan glibc yang kompatibel dengan binary rilis. Saat port game berubah, edit `address` di `[networking.java]` jika konfigurasi lama dipertahankan.

**World bawaan:** repo menyertakan save aktif `pumpkin-server/random-dmmc/`, termasuk dimensi dan data pemain di dalam world. Konfigurasi deploy memilih `random-dmmc`, jadi **Start server** pada clone baru melanjutkan save tersebut. Folder world lokal lainnya, konfigurasi aktif, key, log, dan cache tetap di luar Git.

**Sesudah mulai bermain di Altare:** jalankan satu instance dan simpan progres baru di storage persisten atau backup sebelum redeploy. Git hanya membawa save saat commit; perubahan world di Altare tidak otomatis kembali ke repo.

## Lokal

Dengan instalasi Pumpkin lokal yang sudah ada, set `DASHBOARD_USER` dan `DASHBOARD_PASSWORD` di environment lalu jalankan `npm start` dari root. Tanpa `PORT`, alamat dashboard adalah `http://127.0.0.1:4173`. Untuk clone baru di Linux x86_64 jalankan build command di atas terlebih dahulu.

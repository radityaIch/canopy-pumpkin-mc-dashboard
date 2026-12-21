# Canopy + Pumpkin di Altare App Hosting

Dashboard Node.js adalah proses utama. Sesudah login, admin bisa menjalankan atau menghentikan Pumpkin (Minecraft Java 26.4) dan memakai konsol. Build Altare membangun binary Pumpkin patched dari source upstream; Rust dipasang otomatis bila belum tersedia.

## Form New app

Pilih repo GitHub yang **sudah memuat monorepo ini**, lalu isi:

| Kolom | Nilai |
|---|---|
| Branch / Root directory | `master` / `./` |
| Runtime | Node.js 22 atau lebih baru, Linux x86_64 |
| Install command | `npm ci` |
| Build command | `PUMPKIN_PATCH_REQUIRED=1 sh deploy/setup.sh "${MC_PORT:-25565}"` |
| Start command | `npm start` |
| Environment variables (wajib) | `DASHBOARD_USER`, `DASHBOARD_PASSWORD`, dan `PUMPKIN_RELEASE_TOKEN`; simpan semuanya sebagai secret Altare |

Dashboard mendengarkan `0.0.0.0:$PORT` yang diberikan Altare. Buka URL **HTTPS** app, masukkan kredensial Basic Auth saat browser meminta, lalu tekan **Start server**. Tanpa kedua variabel login dashboard menolak start. Semua halaman dan API termasuk konsol memakai login yang sama. Jika proxy mengubah header Host sehingga aksi admin ditolak, isi `DASHBOARD_ORIGIN` dengan origin publik persis (contoh `https://canopy.example.com`, tanpa slash akhir).

**Koneksi pemain berbeda dari URL dashboard.** Untuk pemain dari luar, alokasikan port TCP publik terpisah dan set `MC_PORT` saat build sesuai port listener (default `25565`), berbeda dari `$PORT`. Jika plan hanya menyediakan ingress web, dashboard dan tombol start tetap berfungsi, tetapi pemain memerlukan alokasi atau tunnel TCP. Java memakai `online_mode = false`: nama pemain tidak diverifikasi melalui akun Microsoft.

### Minecraft lewat playit.gg (tanpa alokasi Altare tambahan)

1. Di [playit.gg](https://playit.gg/account/agents), buat agent untuk deployment ini dan ambil **secret key agent**. Simpan di Altare sebagai secret `PLAYIT_SECRET_KEY`.
2. Ubah **Build command** menjadi `PUMPKIN_PATCH_REQUIRED=1 sh deploy/setup.sh "${MC_PORT:-25565}" && sh deploy/install-playit.sh`. Start command tetap `npm start`. Deploy commit yang memuat installer tersebut. Dashboard menjalankan agent pada app Altare yang sama; lihat Logs Altare dan status agent di playit.gg.
3. Buat tunnel **Minecraft Java (TCP)** pada agent itu. Isi **local address** `127.0.0.1` dan **local port** `25565` (atau port Java yang tercetak di log Pumpkin). Jangan pilih port dashboard.
4. Klik **Start server** di Canopy. Masukkan alamat publik yang diberikan playit.gg ke **Multiplayer → Direct Connection**. Pemain tidak perlu memasang agent.

**Bedrock 1.26.70** juga berjalan saat Pumpkin dimulai. Build ini menggunakan NetherNet di `19132`: signaling melalui TCP dan ICE melalui UDP. Tunnel Java ke `25565` tidak membawa trafik Bedrock. Untuk akses publik, jalur TCP dan UDP serta alamat/port kandidat ICE yang diumumkan Pumpkin harus bisa dijangkau klien Bedrock; tunnel Bedrock UDP saja tidak cukup.

GitHub Actions membangun dan merilis binary patched untuk setiap perubahan patch/build script. Karena repo private, buat fine-grained GitHub Personal Access Token dengan akses **Contents: Read-only** ke repo ini, lalu simpan di Altare sebagai secret `PUMPKIN_RELEASE_TOKEN`. Setelah workflow **Release patched Pumpkin** selesai sukses, Build command Altare `PUMPKIN_PATCH_REQUIRED=1 sh deploy/setup.sh "${MC_PORT:-25565}"` mengunduh binary dari GitHub Release terbaru memakai token itu dan memverifikasi SHA-256 yang dirilis bersamanya. Token hanya dipakai saat download; jangan tulis nilainya ke command atau commit. Altare tidak perlu Rust, CMake, compiler C, maupun secret URL/checksum. Tunggu workflow hijau sebelum memicu redeploy Altare; jika token/release tidak tersedia, build sengaja gagal daripada memakai binary standar. `start.sh` lalu memilih `pumpkin-server/pumpkin-beacon`. Runtime memerlukan glibc yang kompatibel dengan binary.

**World bawaan:** repo menyertakan save aktif `pumpkin-server/random-dmmc/`, termasuk dimensi dan data pemain di dalam world. Konfigurasi deploy memilih `random-dmmc`, jadi **Start server** pada clone baru melanjutkan save tersebut. Folder world lokal lainnya, konfigurasi aktif, key, log, dan cache tetap di luar Git.

**Sesudah mulai bermain di Altare:** jalankan satu instance dan simpan progres baru di storage persisten atau backup sebelum redeploy. Git hanya membawa save saat commit; perubahan world di Altare tidak otomatis kembali ke repo.

## Lokal

Dengan instalasi Pumpkin lokal yang sudah ada, set `DASHBOARD_USER` dan `DASHBOARD_PASSWORD` di environment lalu jalankan `npm start` dari root. Tanpa `PORT`, alamat dashboard adalah `http://127.0.0.1:4173`. Untuk clone baru di Linux x86_64 jalankan build command di atas terlebih dahulu.

### Skin dan minimap untuk pemain Java 26.4

Bagikan **`/panduan` pada domain dashboard** ke pemain. Halaman dan unduhan paket minimap bisa dibuka tanpa login, termasuk saat Pumpkin offline. Dashboard admin tetap di `/`.

- **Skin:** `pumpkin-server/plugins/canopy-skins.wasm` dimuat saat server mulai. Pemain tanpa tekstur profil mendapat skin resmi sesuai namanya jika tersedia. Gunakan `/skin set <nama-akun-Java>` untuk memilih skin atau `/skin clear` untuk kembali ke skin sendiri, lalu keluar dan masuk lagi. Ini implementasi native untuk API Pumpkin 0.2, dengan fungsi inti [SkinsRestorer](https://modrinth.com/plugin/skinsrestorer). Pemain Bedrock tetap memakai mekanisme skin Bedrock.

- **Skin lintas edisi:** server meneruskan data skin Bedrock dari login ke daftar pemain dan entity spawn, serta meneruskan skin Java yang valid ke penonton Bedrock. Skin tidak mengubah UUID, autentikasi, atau identitas pemain. Perbaikan diuji dengan dua klien Bedrock protokol: pixel skin, model slim/wide, persona/tint, UUID, dan paket spawn terverifikasi.
- Setup memberi izin `fs.write.data` dan `http.outbound` khusus `canopy-skins`. Izinkan HTTPS keluar ke `api.mojang.com` dan `sessionserver.mojang.com`. Pilihan dan cache disimpan di `plugins/data/canopy-skins/`. Jika Mojang tidak tersedia, login tetap berjalan. Untuk membangun ulang dari source: `rustup target add wasm32-wasip3`, lalu `cargo build --manifest-path plugins/canopy-skins/Cargo.toml --release --target wasm32-wasip3 --locked`. Salin `plugins/canopy-skins/target/wasm32-wasip3/release/canopy_skins.wasm` ke lokasi plugin di atas saat server berhenti.
- **Minimap:** impor `client/Canopy-Minimap-26.4.mrpack` sebagai instance baru di Modrinth App atau Prism Launcher. Jalankan instance itu dengan Java 25 lalu sambungkan ke alamat server seperti biasa. Paket memuat referensi unduhan [Xaero’s Minimap](https://modrinth.com/mod/xaeros-minimap/versions) 26.6.4 dan Fabric API 0.169.4 untuk Minecraft **26.4**, dengan Fabric Loader 0.20.1. Ini minimap di layar masing-masing pemain; BlueMap admin tetap terpisah. Pemain vanilla tetap bisa masuk tanpa minimap.


### BlueMap dan beacon

Untuk render 3D, runtime juga memerlukan **Java 25+** dan aset klien Java 26.4. Lihat [konfigurasi BlueMap](dashboard/README.md#live-map). Statistik dan posisi pemain membutuhkan plugin `map-bridge`; render terrain tetap bisa dibuka ketika Pumpkin offline.

Patch lengkap Pumpkin ada di `deploy/beacon.patch`, untuk commit upstream `6f6321a824462476d958f854b29c11bf0050e6993`. Isinya mencakup perbaikan menu beacon, skin Bedrock lintas edisi, serialisasi UUID/skin, serta penggunaan item Bedrock dan sinkronisasi makan/bucket. GitHub Actions membangunnya dan mengunggah binary beserta checksum ke GitHub Releases; Altare mengambil release terbaru saat build.

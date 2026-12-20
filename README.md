# Canopy + Pumpkin di Altare

Satu repo untuk dashboard Node.js di `dashboard/` dan Minecraft Java 26.4 di `pumpkin-server/`. Target deploy: [Altare Sandbox](https://docs.altare.gg/sandboxes) Ubuntu 24.04 x86_64. Dashboard menjalankan Pumpkin sebagai proses anak; keduanya memakai disk persisten sandbox yang sama.

## Deploy pertama

1. Push repo ini ke remote Git yang bisa diakses sandbox. Di Altare Console buat **Sandbox → Ubuntu 24.04** dengan SSH key. Di **Network**, tambahkan satu port TCP untuk Minecraft dan catat nomor alokasinya. Port utama tetap untuk SSH.
2. Login dengan perintah SSH dari **Overview**. Di sandbox, jalankan (ganti URL repo dan `25565` dengan alokasi TCP tadi):

   ```sh
   apt-get update && apt-get install -y git curl ca-certificates nodejs tmux
   git clone <URL_REPO> /root/mc-rust-server
   cd /root/mc-rust-server
   sh deploy/setup.sh 25565
   tmux new-session -d -s canopy 'node dashboard/server.js'
   ```

   Setup mengunduh Pumpkin versi terkunci dan memeriksa SHA-256. Konfigurasi deploy baru mengaktifkan autentikasi Java. Setup ulang mempertahankan konfigurasi lama; jika alokasi berubah, hentikan Pumpkin dan edit `address` di `[networking.java]`.

3. Di **komputer sendiri**, buka tunnel dengan host dan port SSH dari Overview:

   ```sh
   ssh -N -L 127.0.0.1:4173:127.0.0.1:4173 -p <PORT_SSH> root@<HOST_SSH>
   ```

   Buka **http://127.0.0.1:4173**, klik **Start server**, lalu tunggu log siap. Pemain vanilla Java 26.4 masuk lewat **host:port TCP Minecraft** dari Network. Dashboard memberi akses konsol admin, jadi port 4173 hanya didengarkan di loopback.

## World dan update

Clone baru membuat world saat Pumpkin pertama dijalankan. Untuk melanjutkan world lokal, hentikan Pumpkin di kedua mesin dan transfer folder `pumpkin-server/random-dmmc/` lewat SFTP ke lokasi yang sama **sebelum** start pertama. Untuk world lain, sesuaikan `default_level_name`. Jika perlu, migrasikan juga `pumpkin-server/data/` untuk data server. Jangan mengganti konfigurasi deploy dengan `pumpkin.toml` lokal yang memakai offline mode.

World, data pemain, private key, log, binary Pumpkin, dan cache tidak masuk Git. Plugin aktif berada di `pumpkin-server/plugins/`; WASM di luar folder tersebut hanya disimpan sebagai file. Untuk update, klik **Stop server**, tunggu log berhenti, ambil snapshot sandbox, lalu hentikan dashboard dan jalankan `git pull`. Sesudah restart sandbox atau update, jalankan lagi perintah `tmux` dari root repo dan klik **Start server**.

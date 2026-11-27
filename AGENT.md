# Bot WA kyzyen (Node 20, ESM)
- Entry: index.js (MAIN_FILE=index.js). Lib: @xbibzlibrary/whatsbibz@2.1.0, qrcode, pino, @totallynotdavid/downloader (dl sosial media, resolve()). package.json type module.
- Patch: lib/Utils/sound-sticker.js fps 12->24 (sed) sudah diterapkan. Ulangi jika library di-install ulang.
- Login: QR di halaman http://IP:11368/ (port panel). Opsional PAIRING_NUMBER di .env. Sesi folder: auth/. Jangan hapus kecuali loggedOut.
- Prefix: titik (.). Perintah: .menu, .ownermenu (menu minimal, tanpa penjelasan), .ping, .sticker (foto/video; video = sound sticker 5 detik), .dl <link> (resolve via @totallynotdavid/downloader, YouTube terbukti; TikTok/IG/X belum teruji), .ttc/.tiktok <link> (tikwm API), .hidetag, .tagall, .infogrup, .linkgrup, .bukagrup, .tutupgrup (grup), .self/.public (owner; mode di data/mode.json; default public).
- Mode public: pesan fromMe hanya diproses di self-chat. Mode self: hanya fromMe, semua chat.
- Sticker foto pakai EXIF buatan sendiri (addExif), nama pack "tik tok kyzyen_cansavon". Sound sticker dibuat library, belum bisa dinamai.
- Belum diuji di WA: .sticker, .dl, .ttc, grup. Sound sticker masih bertanda percobaan.
- Warning sharp & fluent-ffmpeg dari library diabaikan (tidak dipakai).
- Status: bot tersambung ke WhatsApp (terakhir dicek setelah restart).

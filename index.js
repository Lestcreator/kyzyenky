// Bot WhatsApp (Node 20, ESM) memakai @xbibzlibrary/whatsbibz
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import pino from 'pino';
import QRCode from 'qrcode';

const WA = await import('@xbibzlibrary/whatsbibz');
const { makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage,
  downloadVideoForSoundSticker, sendVideoAsSoundSticker } = WA;
const { resolve: resolveMedia } = await import('@totallynotdavid/downloader');

const PACK_NAME = 'tik tok kyzyen_cansavon';
const PACK_AUTHOR = 'kyzyen';
const PORT = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
const PAIRING_NUMBER = (process.env.PAIRING_NUMBER || '').replace(/\D/g, '');
const MODE_FILE = 'data/mode.json';

// ---------- mode self / public ----------
function getMode() {
  try { return JSON.parse(fs.readFileSync(MODE_FILE, 'utf8')).mode === 'self' ? 'self' : 'public'; }
  catch { return 'public'; }
}
function setMode(mode) {
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync(MODE_FILE, JSON.stringify({ mode }));
}

// ---------- halaman status + QR di port panel ----------
let qrDataUrl = null;
let status = 'Menunggu koneksi...';
http.createServer((req, res) => {
  const body = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5">
<title>Bot WA</title><body style="font-family:sans-serif;text-align:center"><h2>${status}</h2>
${qrDataUrl ? `<img src="${qrDataUrl}" width="300" alt="QR">` : ''}</body>`;
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
}).listen(PORT, '0.0.0.0', () => console.log(`Halaman status di port ${PORT}`));

// ---------- helper pesan ----------
const unwrap = (m) => m?.ephemeralMessage?.message || m;
const normJid = (j) => (j || '').replace(/:\d+@/, '@');
const isSelfChat = (jid, sock) => jid === normJid(sock.user?.id) || (!!sock.user?.lid && jid === normJid(sock.user.lid));
function getText(msg) {
  const m = unwrap(msg.message);
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '';
}
function reply(sock, msg, text) {
  return sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg });
}
// sumber media: pesan itu sendiri, atau pesan yang dibalas
function mediaSource(msg) {
  const m = unwrap(msg.message);
  if (m.imageMessage || m.videoMessage) return { source: msg, message: m };
  const ctx = m.extendedTextMessage?.contextInfo;
  const q = unwrap(ctx?.quotedMessage);
  if (!q || !ctx.stanzaId) return null;
  return {
    source: { key: { remoteJid: msg.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: q },
    message: q,
  };
}

// ---------- sticker gambar + nama pack (EXIF) ----------
function run(bin, args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args);
    const out = [];
    let err = '';
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error('ffmpeg gagal: ' + err.slice(-200)))));
    p.stdin.on('error', () => {});
    p.stdin.end(input);
  });
}
const imageToWebp = (buf) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
  '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
  '-c:v', 'libwebp', '-q:v', '75', '-f', 'webp', 'pipe:1'], buf);

function addExif(input) {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': 'kyzyen-' + Date.now(),
    'sticker-pack-name': PACK_NAME,
    'sticker-pack-publisher': PACK_AUTHOR,
    emojis: ['🤖'],
  }), 'utf8');
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  head.writeUInt32LE(json.length, 14);
  const exif = Buffer.concat([head, json]);
  const pad = exif.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(exif.length, 0);
  const exifChunk = Buffer.concat([Buffer.from('EXIF'), size, exif, pad]);

  let buf = Buffer.from(input);
  if (buf.toString('ascii', 12, 16) === 'VP8X') {
    buf[20] |= 0x08; // flag EXIF
  } else {
    const vp8x = Buffer.alloc(18);
    vp8x.write('VP8X', 0, 'ascii');
    vp8x.writeUInt32LE(10, 4);
    vp8x[8] = 0x08;
    vp8x.writeUIntLE(511, 12, 3); // lebar 512 - 1
    vp8x.writeUIntLE(511, 15, 3); // tinggi 512 - 1
    buf = Buffer.concat([buf.subarray(0, 12), vp8x, buf.subarray(12)]);
  }
  buf = Buffer.concat([buf, exifChunk]);
  buf.writeUInt32LE(buf.length - 8, 4);
  return buf;
}

// ---------- fitur ----------
async function makeSticker(sock, msg, jid) {
  const src = mediaSource(msg);
  if (!src) return reply(sock, msg, 'Kirim atau balas foto/video dengan caption .sticker');
  if (src.message.videoMessage) {
    await reply(sock, msg, 'Sedang membuat sticker...');
    try {
      const video = await downloadVideoForSoundSticker(msg, { timeoutMs: 60000 });
      await sendVideoAsSoundSticker(sock, jid, video, { quoted: msg });
    } catch (e) {
      console.error('sound sticker:', e);
      await reply(sock, msg, `Gagal membuat sticker bersuara: ${e.message || e}`);
    }
    return;
  }
  try {
    const buf = await downloadMediaMessage(src.source, 'buffer', {});
    const webp = addExif(await imageToWebp(buf));
    await sock.sendMessage(jid, { sticker: webp }, { quoted: msg });
  } catch (e) {
    console.error('sticker foto:', e);
    await reply(sock, msg, `Gagal membuat sticker: ${e.message || e}`);
  }
}

async function tiktok(sock, msg, jid, url) {
  if (!/tiktok\.com/i.test(url || '')) return reply(sock, msg, 'Format: .ttc <link video TikTok>');
  await reply(sock, msg, 'Sedang mengunduh video TikTok...');
  try {
    const r = await fetch('https://www.tikwm.com/api/', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ url, hd: '0' }),
    });
    const j = await r.json();
    if (j.code !== 0 || !j.data?.play) throw new Error(j.msg || 'video tidak ditemukan');
    const play = j.data.play.startsWith('http') ? j.data.play : 'https://www.tikwm.com' + j.data.play;
    const v = await fetch(play);
    if (!v.ok) throw new Error('gagal mengambil file video');
    const buf = Buffer.from(await v.arrayBuffer());
    await sock.sendMessage(jid, { video: buf, caption: j.data.title || 'TikTok' }, { quoted: msg });
  } catch (e) {
    console.error('tiktok:', e);
    await reply(sock, msg, `Gagal download TikTok: ${e.message || e}`);
  }
}

async function hidetag(sock, msg, jid, text) {
  if (!jid.endsWith('@g.us')) return reply(sock, msg, 'Perintah ini hanya untuk grup.');
  if (!text) return reply(sock, msg, 'Format: .hidetag <pesan>');
  try {
    const meta = await sock.groupMetadata(jid);
    const mentions = meta.participants.map((p) => p.id);
    await sock.sendMessage(jid, { text, mentions }, { quoted: msg });
  } catch (e) {
    console.error('hidetag:', e);
    await reply(sock, msg, `Gagal hidetag: ${e.message || e}`);
  }
}

// ---------- fitur grup ----------
async function grupCmd(sock, msg, jid, cmd, arg) {
  if (!jid.endsWith('@g.us')) return reply(sock, msg, 'Perintah ini hanya untuk grup.');
  try {
    const meta = await sock.groupMetadata(jid);
    const senderId = normJid(msg.key.participant || '');
    const isAdmin = !!msg.key.fromMe || meta.participants.some((p) => normJid(p.id) === senderId && p.admin);
    if (cmd === 'tagall') {
      const list = meta.participants.map((p, i) => `${i + 1}. @${p.id.split('@')[0]}`).join('\n');
      return sock.sendMessage(jid, {
        text: `*TAG ALL*\n${arg ? arg + '\n\n' : ''}${list}`,
        mentions: meta.participants.map((p) => p.id),
      }, { quoted: msg });
    }
    if (cmd === 'infogrup') {
      const admins = meta.participants.filter((p) => p.admin).length;
      const created = meta.creation ? new Date(meta.creation * 1000).toLocaleString('id-ID') : '-';
      return reply(sock, msg, `*INFO GRUP*\nnama: ${meta.subject}\nmember: ${meta.participants.length}\nadmin: ${admins}\ndibuat: ${created}\ndeskripsi: ${meta.desc || '-'}`);
    }
    if (!isAdmin) return reply(sock, msg, 'Perintah ini hanya untuk admin grup.');
    if (cmd === 'linkgrup') {
      const code = await sock.groupInviteCode(jid);
      return reply(sock, msg, `https://chat.whatsapp.com/${code}`);
    }
    if (cmd === 'bukagrup') {
      await sock.groupSettingUpdate(jid, 'not_announcement');
      return reply(sock, msg, 'Grup dibuka, semua member bisa kirim pesan.');
    }
    if (cmd === 'tutupgrup') {
      await sock.groupSettingUpdate(jid, 'announcement');
      return reply(sock, msg, 'Grup ditutup, hanya admin yang bisa kirim pesan.');
    }
  } catch (e) {
    console.error('grup:', cmd, e);
    await reply(sock, msg, `Gagal ${cmd}: ${e.message || e}`);
  }
}

// ---------- menu ----------
const ownerMenuText = () => `*OWNER MENU*

.self
.public
.ownermenu

mode: ${getMode()}`;

const START_TIME = new Date();
const startTimeWIB = () => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(START_TIME) + ' WIB';

const menuText = () => `*MENU KYZYEN*

creator: kyzyen_cansavon
nama bot: kyzyen
tik tok: kyzyen_cansavon
dana: 089513451413
gopay: 0895321909444
timer: ${startTimeWIB()}
mode: ${getMode()}

.menu
.ping
.sticker
.dl <link>
.ttc <link>
.hidetag <pesan>
.tagall <pesan>
.infogrup
.linkgrup
.bukagrup
.tutupgrup
.ownermenu`;

async function dlMedia(sock, msg, jid, url) {
  if (!/^https?:\/\//i.test(url || '')) return reply(sock, msg, 'Format: .dl <link>');
  await reply(sock, msg, 'Sedang mengunduh...');
  try {
    const result = await resolveMedia(url);
    const items = (result.urls || []).slice(0, 5);
    if (!items.length) throw new Error('media tidak ditemukan');
    const caption = result.meta?.title || result.meta?.caption || '';
    for (const item of items) {
      const r = await fetch(item.url, { headers: result.headers });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (item.type === 'image') {
        await sock.sendMessage(jid, { image: buf, caption }, { quoted: msg });
      } else if (item.type === 'audio') {
        await sock.sendMessage(jid, { audio: buf, mimetype: r.headers.get('content-type') || 'audio/mp4' }, { quoted: msg });
      } else {
        await sock.sendMessage(jid, { video: buf, caption }, { quoted: msg });
      }
    }
  } catch (e) {
    console.error('dl:', e);
    await reply(sock, msg, `Gagal download: ${e.message || e}`);
  }
}

const MENU_IMAGE_URL = 'https://raw.githubusercontent.com/Lestcreator/feeldreams.github.io/refs/heads/main/akugagal/1795742237853.png';

async function sendMenu(sock, msg, jid) {
  try {
    const r = await fetch(MENU_IMAGE_URL);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    return await sock.sendMessage(jid, { image: buf, caption: menuText() }, { quoted: msg });
  } catch (e) {
    console.error('menu image:', e.message || e);
    return reply(sock, msg, menuText());
  }
}

// ---------- pemrosesan pesan ----------
async function onMessage(sock, msg) {
  const jid = msg.key.remoteJid;
  if (!jid || jid === 'status@broadcast' || !msg.message) return;
  const fromMe = !!msg.key.fromMe;
  const mode = getMode();
  // pesan dari diri sendiri: di mode public hanya di self-chat, di mode self berlaku di semua chat
  if (fromMe && mode === 'public' && !isSelfChat(jid, sock)) return;
  // mode self: hanya owner (akun bot sendiri) yang boleh
  if (!fromMe && mode === 'self') return;

  const text = getText(msg).trim();
  if (!text.startsWith('.')) return;
  const [cmdRaw = '', ...rest] = text.slice(1).trim().split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const arg = rest.join(' ');

  switch (cmd) {
    case 'ping':
      return reply(sock, msg, 'pong');
    case 'self':
    case 'public':
      if (!fromMe) return;
      setMode(cmd);
      return reply(sock, msg, cmd === 'self'
        ? 'Mode SELF aktif: hanya owner yang bisa memakai bot, di semua chat dan grup.'
        : 'Mode PUBLIC aktif: semua orang bisa memakai bot.');
    case 'menu':
      return sendMenu(sock, msg, jid);
    case 'ownermenu':
      if (!fromMe) return;
      return reply(sock, msg, ownerMenuText());
    case 'sticker':
      return makeSticker(sock, msg, jid);
    case 'hidetag':
      return hidetag(sock, msg, jid, arg);
    case 'tagall':
    case 'infogrup':
    case 'linkgrup':
    case 'bukagrup':
    case 'tutupgrup':
      return grupCmd(sock, msg, jid, cmd, arg);
    case 'dl':
      return dlMedia(sock, msg, jid, arg.split(/\s+/)[0]);
    case 'ttc':
    case 'tiktok':
      return tiktok(sock, msg, jid, arg.split(/\s+/)[0]);
  }
}

// ---------- koneksi ----------
let retryTimer = null;
async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const sock = makeWASocket({
    auth: state,
    autoFollowChannel: false,
    logger: pino({ level: 'silent' }),
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered) {
    if (PAIRING_NUMBER) {
      setTimeout(async () => {
        try {
          const code = await sock.requestPairingCode(PAIRING_NUMBER);
          console.log('KODE PAIRING:', code);
          status = `Kode pairing: ${code} (masukkan di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon)`;
        } catch (e) {
          console.log('Gagal minta kode pairing:', e.message);
        }
      }, 3000);
    } else {
      console.log('Belum login: isi PAIRING_NUMBER di .env atau scan QR di halaman port panel.');
    }
  }

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      qrDataUrl = await QRCode.toDataURL(qr);
      status = 'Scan QR ini dengan WhatsApp > Perangkat tertaut';
    }
    if (connection === 'open') {
      qrDataUrl = null;
      status = 'Bot terhubung';
      console.log('Bot tersambung ke WhatsApp');
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        status = 'Perangkat dikeluarkan dari WhatsApp. Hapus folder auth lalu pairing ulang.';
        console.log(status);
        return;
      }
      console.log('Koneksi putus, mencoba lagi. Kode:', code);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => start().catch(console.error), 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try { await onMessage(sock, msg); }
      catch (e) { console.error('Error pesan:', e); }
    }
  });
}

start().catch((e) => console.error('Gagal start:', e));

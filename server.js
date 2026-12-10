const http = require('http');
const fs = require('fs');
const path = require('path');
const dns = require('node:dns').promises;
const net = require('node:net');
const { createReminderService } = require('./reminders');

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'users_db.json');
const GOOGLE_CLIENT_ID = '1080844709782-2g7d5js8tn0bofmirt4jvudibet4hb9c.apps.googleusercontent.com';
const MAX_BODY_BYTES = 1024 * 1024;
const PRIVATE_SYNC_KEYS = new Set(['jarvis_groq_key', 'jarvis_hf_key', 'jarvis_fish_key']);
const reminderService = createReminderService({
  directory: process.env.JARVIS_DATA_DIR || path.join(__dirname, '.jarvis-data'),
  contact: process.env.JARVIS_PUSH_CONTACT || 'https://github.com/mh1435/jarvis-web'
});


function isBlockedIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('::ffff:127.') || lower.startsWith('::ffff:10.') || lower.startsWith('::ffff:192.168.');
}

async function assertSafePublicUrl(rawUrl) {
  let target;
  try { target = new URL(rawUrl); } catch { throw Object.assign(new Error('Invalid URL.'), { status: 400 }); }
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.port) {
    throw Object.assign(new Error('Only standard HTTP/HTTPS URLs are supported.'), { status: 400 });
  }
  const host = target.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw Object.assign(new Error('Private or local addresses are not allowed.'), { status: 400 });
  }
  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw Object.assign(new Error('Private IP addresses are not allowed.'), { status: 400 });
  } else {
    const records = await dns.lookup(host, { all: true }).catch(() => []);
    if (!records.length || records.some(r => isBlockedIp(r.address))) {
      throw Object.assign(new Error('Unable to resolve a safe public host.'), { status: 400 });
    }
  }
  return target;
}

function htmlToReadableText(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const cleaned = html
    .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(p|div|section|article|header|footer|li|tr|h[1-6]|br|blockquote|pre)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { title: title.slice(0, 200), text: cleaned.slice(0, 12000) };
}

function withoutProviderKeys(payload) {
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !PRIVATE_SYNC_KEYS.has(key)));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body too large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw Object.assign(new Error('Expected a JSON object.'), { status: 400 });
  }
}


function readDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

function writeDB(db) {
  const temporaryFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(db, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporaryFile, DB_FILE);
}

async function verifyGoogleToken(idToken) {
  if (!idToken) return null;
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return null;
  const info = await res.json();
  if (!info.email || info.email_verified !== 'true' || info.aud !== GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) return null;
  return {
    email: info.email.toLowerCase(),
    name: info.name || info.email.split('@')[0],
    picture: info.picture || ''
  };
}

// Exact character + anime series pairs so AniList NEVER picks the wrong character
const CHARACTER_SERIES = {
  urabe: { search: 'Mikoto Urabe', series: 'Nazo no Kanojo X' },
  eren: { search: 'Eren Yeager', series: 'Shingeki no Kyojin' },
  frieren: { search: 'Frieren', series: 'Sousou no Frieren' },
  gojo: { search: 'Satoru Gojo', series: 'Jujutsu Kaisen' },
  reze: { search: 'Reze', series: 'Chainsaw Man' },
  hori: { search: 'Kyouko Hori', series: 'Horimiya' },
  levi: { search: 'Levi', series: 'Shingeki no Kyojin' },
  miku: { search: 'Miku Hatsune', series: 'Vocaloid' },
  naoya: { search: 'Naoya Zenin', series: 'Jujutsu Kaisen' },
  aizen: { search: 'Sousuke Aizen', series: 'Bleach' },
  rem: { search: "Rem Re:ZERO", series: "Re:ZERO -Starting Life in Another World-" },
  subaru: { search: "Subaru Natsuki", series: "Re:ZERO -Starting Life in Another World-" },
  lucy: { search: "Lucy Cyberpunk Edgerunners", series: "Cyberpunk: Edgerunners" },
  rukia: { search: "Rukia Kuchiki", series: "Bleach" },
  grimmjow: { search: "Grimmjow Jaegerjaquez", series: "Bleach" },
  nobara: { search: "Nobara Kugisaki", series: "Jujutsu Kaisen" },
  mai: { search: "Mai Sakurajima", series: "Rascal Does Not Dream of Bunny Girl Senpai" },
  vergil: { search: "Vergil", series: "Devil May Cry" },
  dante: { search: "Dante", series: "Devil May Cry" },
  kaneki: { search: "Ken Kaneki", series: "Tokyo Ghoul" },
  geto: { search: "Suguru Geto", series: "Jujutsu Kaisen" },
  ayano: { search: "Ayano Aishi", series: "Yandere Simulator" },
  jotaro: { search: "Jotaro Kujo", series: "JoJo's Bizarre Adventure" },
  dio: { search: 'Dio Brando', series: "JoJo's Bizarre Adventure" },
  madara: { search: 'Madara Uchiha', series: 'Naruto Shippuden' },
  light: { search: 'Light Yagami', series: 'Death Note' },
  choso: { search: 'Choso', series: 'Jujutsu Kaisen' },
  megumin: { search: 'Megumin', series: 'KonoSuba' },
  megumi: { search: 'Megumi Fushiguro', series: 'Jujutsu Kaisen' },
  cc: { search: 'C.C.', series: 'Code Geass' },
  yoruichi: { search: 'Yoruichi Shihouin', series: 'Bleach' },
  urahara: { search: 'Kisuke Urahara', series: 'Bleach' },
  sukuna: { search: 'Ryomen Sukuna', series: 'Jujutsu Kaisen' },
  asuka: { search: 'Asuka Langley Soryu', series: 'Neon Genesis Evangelion' },
};

const avatarCache = {};

async function fetchExactCharacterImage(id, fallbackName) {
  const spec = CHARACTER_SERIES[id] || { search: fallbackName, series: '' };
  const query = `
    query($s: String) {
      Page(page: 1, perPage: 10) {
        characters(search: $s, sort: FAVOURITES_DESC) {
          id
          name { full native }
          image { large medium }
          media(perPage: 6) {
            nodes {
              title { romaji english }
            }
          }
        }
      }
    }
  `;

  const upstream = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { s: spec.search } })
  });
  const json = await upstream.json();
  const list = json?.data?.Page?.characters || [];
  if (!list.length) return '';

  const targetSeries = (spec.series || '').toLowerCase();
  const targetName = spec.search.toLowerCase();

  // 1. Best match: exact name + matching anime series
  let match = list.find(c => {
    const full = (c?.name?.full || '').toLowerCase();
    const titles = (c?.media?.nodes || []).flatMap(n => [
      (n?.title?.romaji || '').toLowerCase(),
      (n?.title?.english || '').toLowerCase()
    ]);
    const seriesOk = !targetSeries || titles.some(t => t.includes(targetSeries));
    const nameOk = full === targetName || full.includes(targetName.split(' ')[0]);
    return seriesOk && nameOk && c?.image?.large && !c.image.large.includes('default.jpg');
  });

  // 2. Fallback: matching anime series only
  if (!match && targetSeries) {
    match = list.find(c => {
      const titles = (c?.media?.nodes || []).flatMap(n => [
        (n?.title?.romaji || '').toLowerCase(),
        (n?.title?.english || '').toLowerCase()
      ]);
      return titles.some(t => t.includes(targetSeries)) && c?.image?.large && !c.image.large.includes('default.jpg');
    });
  }

  // 3. Final fallback: first valid non-default image
  if (!match) {
    match = list.find(c => c?.image?.large && !c.image.large.includes('default.jpg'));
  }

  return match?.image?.large || match?.image?.medium || '';
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.method === 'GET' && req.url === '/jarvis-worker.js') {
    res.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/'
    });
    return fs.createReadStream(path.join(__dirname, 'assets', 'jarvis-worker.js')).pipe(res);
  }
  if (req.method === 'POST' && req.url === '/api/web-search') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (!process.env.BRAVE_SEARCH_API_KEY) {
      res.statusCode = 503;
      return res.end(JSON.stringify({ error: 'Search is unavailable here. You can open the query in Google.' }));
    }
    try {
      const body = await readJsonBody(req);
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
      if (!await verifyGoogleToken(token)) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: 'Sign in again to use search.' }));
      }
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (!query || query.length > 200) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: 'Enter a search query of 1–200 characters.' }));
      }
      const url = new URL('https://api.search.brave.com/res/v1/web/search');
      url.searchParams.set('q', query);
      url.searchParams.set('count', '6');
      const upstream = await fetch(url, {
        headers: { Accept: 'application/json', 'X-Subscription-Token': process.env.BRAVE_SEARCH_API_KEY },
        signal: AbortSignal.timeout(10000), redirect: 'error'
      });
      if (!upstream.ok) throw new Error('Search provider unavailable');
      const data = await upstream.json();
      const results = (data.web?.results || []).slice(0, 6).map(item => ({
        title: item.title, url: item.url, description: item.description
      }));
      return res.end(JSON.stringify({ results }));
    } catch (error) {
      res.statusCode = error.status || 502;
      return res.end(JSON.stringify({ error: error.status ? error.message : 'Search failed. Try again or open Google.' }));
    }
  }
  if (req.method === 'POST' && req.url === '/api/fetch-url') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const body = await readJsonBody(req);
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
      if (!await verifyGoogleToken(token)) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: 'Sign in again to fetch web pages.' }));
      }
      let target = await assertSafePublicUrl(typeof body.url === 'string' ? body.url.trim() : '');
      let upstream;
      for (let hop = 0; hop < 4; hop++) {
        upstream = await fetch(target, {
          headers: { 'User-Agent': 'JarvisWeb/1.0 (+https://github.com/mh1435/jarvis-web)', Accept: 'text/html,application/xhtml+xml,text/plain,application/json' },
          signal: AbortSignal.timeout(10000),
          redirect: 'manual'
        });
        if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
        const loc = upstream.headers.get('location');
        if (!loc) break;
        target = await assertSafePublicUrl(new URL(loc, target).href);
      }
      if (!upstream.ok) {
        res.statusCode = 502;
        return res.end(JSON.stringify({ error: `Page returned HTTP ${upstream.status}.` }));
      }
      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/') && !contentType.includes('json') && !contentType.includes('xml')) {
        res.statusCode = 415;
        return res.end(JSON.stringify({ error: 'Only text, HTML, and JSON pages can be read.' }));
      }
      const chunks = [];
      let total = 0;
      for await (const chunk of upstream.body) {
        total += chunk.length;
        if (total > 512 * 1024) break;
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      if (contentType.includes('html')) {
        const parsed = htmlToReadableText(raw);
        return res.end(JSON.stringify({ url: target.href, title: parsed.title || target.hostname, text: parsed.text }));
      }
      return res.end(JSON.stringify({ url: target.href, title: target.hostname, text: raw.slice(0, 12000) }));
    } catch (error) {
      res.statusCode = error.status || 502;
      return res.end(JSON.stringify({ error: error.status ? error.message : 'Could not read that web page.' }));
    }
  }
  if (req.method === 'POST' && req.url === '/api/reminders') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const input = await readJsonBody(req);
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
      const user = await verifyGoogleToken(token);
      if (!user) {
        res.statusCode = 401;
        return res.end(JSON.stringify({ error: 'Sign in again to manage reminders.' }));
      }
      return res.end(JSON.stringify(reminderService.dispatch(user.email, input)));
    } catch (error) {
      res.statusCode = error.status || 500;
      return res.end(JSON.stringify({ error: error.status ? error.message : 'Reminder service unavailable.' }));
    }
  }
  const assetTypes = {
    '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png'
  };
  if (req.method === 'GET' && req.url.startsWith('/assets/')) {
    const assetName = req.url.split('?')[0].slice('/assets/'.length);
    const type = assetTypes[path.extname(assetName)];
    if (!type || path.basename(assetName) !== assetName) {
      res.writeHead(404);
      return res.end('Not found');
    }
    fs.readFile(path.join(__dirname, 'assets', assetName), (error, contents) => {
      if (error) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': (type.includes('css') || type.includes('javascript')) ? 'no-cache, must-revalidate' : 'public, max-age=3600' });
      res.end(contents);
    });
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, model, x-target-url');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === 'GET' && req.url.startsWith('/api/img-proxy')) {
    try {
      const requestUrl = new URL(req.url, 'http://localhost');
      let target = new URL(requestUrl.searchParams.get('url') || '');
      const allowedHosts = new Set(['s4.anilist.co', 'cdn.myanimelist.net', 'static.wikia.nocookie.net', 'public-platform.r2.fish.audio']);
      let upstream;
      for (let redirect = 0; redirect < 4; redirect++) {
        if (target.protocol !== 'https:' || !allowedHosts.has(target.hostname) || target.port || target.username || target.password) {
          res.writeHead(400);
          return res.end('Bad image URL');
        }
        upstream = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'manual' });
        if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
        if (!upstream.headers.get('location')) throw new Error('Missing redirect target');
        target = new URL(upstream.headers.get('location'), target);
        if (redirect === 3) throw new Error('Too many redirects');
      }
      const imageType = upstream.headers.get('content-type')?.split(';')[0];
      if (!upstream.ok || !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(imageType)) {
        res.writeHead(502);
        return res.end('Image unavailable');
      }
      const declaredLength = Number(upstream.headers.get('content-length') || 0);
      if (declaredLength > 5 * MAX_BODY_BYTES) {
        res.writeHead(413);
        return res.end('Image too large');
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of upstream.body) {
        size += chunk.length;
        if (size > 5 * MAX_BODY_BYTES) {
          res.writeHead(413);
          return res.end('Image too large');
        }
        chunks.push(chunk);
      }
      res.writeHead(200, {
        'Content-Type': imageType,
        'Cache-Control': 'public, max-age=86400'
      });
      return res.end(Buffer.concat(chunks));
    } catch (_) {
      res.writeHead(400);
      return res.end('Bad image URL');
    }
  }

  const VERIFIED_AVATARS = {
  "urabe": "https://s4.anilist.co/file/anilistcdn/character/large/56527.jpg",
  "eren": "https://cdn.myanimelist.net/images/characters/10/216895.jpg",
  "frieren": "https://s4.anilist.co/file/anilistcdn/character/large/b176754-PCnpqIOkjhFk.png",
  "gojo": "https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png",
  "reze": "https://s4.anilist.co/file/anilistcdn/character/large/b137080-UHcynYNjb5ZU.png",
  "hori": "",
  "levi": "https://s4.anilist.co/file/anilistcdn/character/large/b45627-CR68RyZmddGG.png",
  "miku": "https://s4.anilist.co/file/anilistcdn/character/large/b7156-DUwViOmpWw2B.jpg",
  "naoya": "https://s4.anilist.co/file/anilistcdn/character/large/b215883-rlnsgS00HW13.jpg",
  "aizen": "https://s4.anilist.co/file/anilistcdn/character/large/b1086-qR9218BjZTC0.png",
  "rei": "https://s4.anilist.co/file/anilistcdn/character/large/86-cA1zL7fyls8E.jpg",
  "asuka": "https://s4.anilist.co/file/anilistcdn/character/large/b94-d631a3Z2KPvd.png",
  "lelouch": "https://s4.anilist.co/file/anilistcdn/character/large/b417-gVLmIJu9phcK.png",
  "sukuna": "",
  "urahara": "https://s4.anilist.co/file/anilistcdn/character/large/b209-NOAbiLvJt1QA.png",
  "yoruichi": "https://s4.anilist.co/file/anilistcdn/character/large/b907-kgnDKeMtEN5y.png",
  "cc": "https://s4.anilist.co/file/anilistcdn/character/large/b1111-UhmlFtRFrnWa.png",
  "megumi": "https://s4.anilist.co/file/anilistcdn/character/large/b126635-L0y3I92JSUkN.png",
  "megumin": "https://s4.anilist.co/file/anilistcdn/character/large/b89361-tq8PQQ4MmF0M.png",
  "choso": "https://s4.anilist.co/file/anilistcdn/character/large/b157116-2jYQf3y8NeTZ.png",
  "light": "https://s4.anilist.co/file/anilistcdn/character/large/b80-26EhwSsSqQ50.png",
  "l": "https://s4.anilist.co/file/anilistcdn/character/large/b71-1W4panC53vfs.png",
  "madara": "https://s4.anilist.co/file/anilistcdn/character/large/b53901-HnRKSoHMG5Vg.png",
  "dio": "https://s4.anilist.co/file/anilistcdn/character/large/b4004-w0OtWuvjhftG.png",
  "jotaro": "https://s4.anilist.co/file/anilistcdn/character/large/b4003-gWDSEGbeOAll.png",
  "geto": "https://s4.anilist.co/file/anilistcdn/character/large/b133700-f6sOO3TcgLV6.png",
  "kaneki": "https://s4.anilist.co/file/anilistcdn/character/large/b87275-mb13EWZBdbh3.png",
  "dante": "",
  "vergil": "https://s4.anilist.co/file/anilistcdn/character/large/b135376-S8IqAxkfuU66.png",
  "mai": "https://s4.anilist.co/file/anilistcdn/character/large/b127222-Jh5hhP7vZ7s1.png",
  "nobara": "",
  "grimmjow": "",
  "rukia": "",
  "lucy": "",
  "subaru": "",
  "rem": "",
  "ayano": "https://static.wikia.nocookie.net/yandere-simulator/images/3/38/Ayano_Aishi_Portrait.png",
  "demenishki": "https://cdn.myanimelist.net/images/characters/16/525222.jpg"
};

  if (req.method === 'GET' && req.url.startsWith('/api/avatar')) {
    try {
      const u = new URL(req.url, 'http://localhost');
      const id = (u.searchParams.get('id') || '').trim().toLowerCase();
      const name = (u.searchParams.get('name') || '').trim();
      let imageUrl = VERIFIED_AVATARS[id] || '';
      if (!imageUrl && name) {
        const r2 = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: 'query($s:String){Character(search:$s,sort:FAVOURITES_DESC){image{large medium}}}',
            variables: { s: name }
          })
        });
        if (r2.ok) {
          const d2 = await r2.json();
          imageUrl = d2?.data?.Character?.image?.large || d2?.data?.Character?.image?.medium || '';
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' });
      return res.end(JSON.stringify({ url: imageUrl }));
    } catch (_) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ url: '' }));
    }
  }

  if (req.method === 'POST' && req.url === '/api/sync') {
    try {
      const parsed = await readJsonBody(req);
      const auth = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
      const user = await verifyGoogleToken(auth);

      if (!user) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Invalid or expired Google session' }));
      }

      const db = readDB();
      if (parsed.action === 'load') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        const saved = db[user.email];
        const payload = saved ? { ...saved, payload: withoutProviderKeys(saved.payload || {}) } : null;
        return res.end(JSON.stringify({ user, payload }));
      }

      if (parsed.action === 'save' && parsed.payload && typeof parsed.payload === 'object' && !Array.isArray(parsed.payload)) {
        db[user.email] = {
          updatedAt: Date.now(),
          payload: withoutProviderKeys(parsed.payload)
        };
        writeDB(db);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
      }

      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Bad sync request' }));
    } catch (err) {
      res.writeHead(err.status || 500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.status ? err.message : 'Request failed' }));
    }
  }

  if (req.method === 'POST' && req.url === '/api/tts') {
    try {
      const parsed = await readJsonBody(req);

      const auth = req.headers.authorization || '';
      if (!/^Bearer [^\s]+$/.test(auth)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Fish Audio API key required' }));
      }

      const payload = {
        text: parsed.text,
        format: parsed.format || 'mp3'
      };
      if (parsed.reference_id && String(parsed.reference_id).trim()) {
        payload.reference_id = String(parsed.reference_id).trim();
      }

      const upstream = await fetch('https://api.fish.audio/v1/tts', {
        redirect: 'error',
        method: 'POST',
        headers: {
          'Authorization': auth,
          'Content-Type': 'application/json',
          'model': ['s2.1-pro-free', 's2.1-pro', 'drama-3', 's2-pro', 's1'].includes(parsed.model) ? parsed.model : 's2.1-pro-free'
        },
        body: JSON.stringify(payload)
      });

      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      return res.end(buf);
    } catch (err) {
      res.writeHead(err.status || 500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.status ? err.message : 'Request failed' }));
    }
  }

  if (req.method === 'POST' && req.url === '/api/chat') {
    try {
      const parsed = await readJsonBody(req);
      const allowedTargets = new Set([
        'https://api.groq.com/openai/v1/chat/completions',
        'https://router.huggingface.co/v1/chat/completions'
      ]);
      const targetUrl = req.headers['x-target-url'] || (parsed.provider === 'hf' ? 'https://router.huggingface.co/v1/chat/completions' : 'https://api.groq.com/openai/v1/chat/completions');
      if (!allowedTargets.has(targetUrl)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Unsupported chat provider' } }));
      }
      const auth = req.headers['authorization'] || '';
      if (!/^Bearer [^\s]+$/.test(auth)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Provider API key required' } }));
      }

      const upstream = await fetch(targetUrl, {
        redirect: 'error',
        method: 'POST',
        headers: {
          'Authorization': auth,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(parsed)
      });

      const text = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'application/json'
      });
      return res.end(text);
    } catch (err) {
      res.writeHead(err.status || 502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: err.status ? err.message : 'Chat provider unavailable' } }));
    }
  }

  fs.readFile(path.join(__dirname, 'index.html'), (err, html) => {
    if (err) {
      res.writeHead(500);
      return res.end('Error loading index.html');
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.end(html);
  });
});

const stopReminders = reminderService.start();
server.on('close', stopReminders);
server.listen(PORT, () => console.log(`Listening on ${PORT}`));

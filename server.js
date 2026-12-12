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

// For voices with missing or unrelated cover art, accept only the roster's
// exact identity. Never substitute the most popular result from a series.
const portraits = new Map([
  ['miku', ['Miku Hatsune', '初音ミク', 'Vocaloid']],
  ['lelouch', ['Lelouch Lamperouge', 'ルルーシュ・ランペルージ', 'Code Geass']],
  ['naoya', ['Naoya Zenin', '禪院直哉', 'Jujutsu Kaisen']],
  ['yoruichi', ['Yoruichi Shihouin', '四楓院夜一', 'Bleach']],
  ['urahara', ['Kisuke Urahara', '浦原喜助', 'Bleach']],
  ['frieren', ['Frieren', 'フリーレン', 'Frieren']]
]);
const portraitCache = new Map();

async function lookupPortrait([search, native, series]) {
  const result = await fetch('https://graphql.anilist.co', {
    method: 'POST', signal: AbortSignal.timeout(6000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `query($name: String) {
        Page(perPage: 8) {
          characters(search: $name) {
            name { full native }
            image { large }
            media(perPage: 15) { nodes { title { romaji english } } }
          }
        }
      }`,
      variables: { name: search }
    })
  });
  if (!result.ok) throw new Error('Portrait lookup unavailable');
  const data = await result.json();
  const match = data.data?.Page?.characters.find(character =>
    character.name.native === native ||
    (character.name.full === search && character.media.nodes.some(({ title }) =>
      [title.romaji, title.english].some(value => value?.includes(series))))
  );
  const url = match?.image?.large;
  if (!url || !url.startsWith('https://s4.anilist.co/file/anilistcdn/character/large/') ||
      url.includes('default.')) throw new Error('No matching portrait');
  return url;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.method === 'GET' && ['/Yume.apk', '/Yume-2.1.apk', '/Yume-2.2.apk'].includes(req.url)) {
    const apk = path.join(__dirname, 'android', 'Yume.apk');
    fs.readFile(apk, (error, bytes) => {
      if (error) return res.writeHead(404).end();
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="Yume-2.2.apk"',
        'Cache-Control': 'no-cache'
      });
      res.end(bytes);
    });
    return;
  }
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

  if (req.method === 'GET' && req.url.startsWith('/api/portrait/')) {
    const id = req.url.slice('/api/portrait/'.length);
    if (!portraits.has(id)) {
      res.writeHead(404);
      return res.end();
    }
    let entry = portraitCache.get(id);
    if (!entry || entry.expires <= Date.now()) {
      entry = { expires: Date.now() + 86400000, pending: lookupPortrait(portraits.get(id)) };
      portraitCache.set(id, entry);
    }
    try {
      const url = await entry.pending;
      res.writeHead(302, { Location: url, 'Cache-Control': 'public, max-age=3600' });
    } catch {
      entry.expires = Math.min(entry.expires, Date.now() + 60000);
      res.writeHead(404, { 'Cache-Control': 'no-store' });
    }
    return res.end();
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

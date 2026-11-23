const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'users_db.json');

function readDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (_) {
    return {};
  }
}

function writeDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

async function verifyGoogleToken(idToken) {
  if (!idToken) return null;
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!res.ok) return null;
  const info = await res.json();
  if (!info.email || info.email_verified !== 'true') return null;
  return {
    email: info.email.toLowerCase(),
    name: info.name || info.email.split('@')[0],
    picture: info.picture || ''
  };
}

// Curated official AniList character IDs (guaranteed official anime/vocaloid portraits, zero fanart)
const OFFICIAL_ANILIST_IDS = {
  urabe: 56821,       // Mikoto Urabe (Nazo no Kanojo X)
  eren: 40882,        // Eren Yeager (Attack on Titan)
  frieren: 176754,    // Frieren (Sousou no Frieren)
  gojo: 127691,       // Satoru Gojo (Jujutsu Kaisen)
  reze: 137080,       // Reze (Chainsaw Man)
  hori: 66963,        // Kyoko Hori (Horimiya)
  levi: 45627,        // Levi Ackerman (Attack on Titan)
  miku: 7156,         // Hatsune Miku
  naoya: 196682,      // Naoya Zenin (Jujutsu Kaisen)
  aizen: 1086,        // Sosuke Aizen (Bleach)
  maki: 127219,       // Maki Zenin (Jujutsu Kaisen)
  toji: 136841,       // Toji Fushiguro (Jujutsu Kaisen)
  astolfo: 88572,     // Astolfo (Fate/Apocrypha)
  miku_nakano: 126635 // Miku Nakano (Gotoubun no Hanayome)
};

const avatarCache = {};

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, model, x-target-url');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  // Official character avatar lookup via AniList ID
  if (req.method === 'GET' && req.url.startsWith('/api/avatar')) {
    try {
      const u = new URL(req.url, 'http://localhost');
      const id = (u.searchParams.get('id') || '').toLowerCase();
      const name = u.searchParams.get('name') || '';

      if (avatarCache[id]) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' });
        return res.end(JSON.stringify({ url: avatarCache[id] }));
      }

      const anilistId = OFFICIAL_ANILIST_IDS[id];
      const query = anilistId
        ? 'query($id:Int){Character(id:$id){image{medium}}}'
        : 'query($s:String){Character(search:$s,sort:FAVOURITES_DESC){image{medium}}}';
      const variables = anilistId ? { id: anilistId } : { s: name };

      const upstream = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables })
      });
      const json = await upstream.json();
      const imgUrl = json?.data?.Character?.image?.medium || '';
      if (imgUrl && !imgUrl.includes('default.jpg')) {
        avatarCache[id || name] = imgUrl;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' });
      return res.end(JSON.stringify({ url: avatarCache[id || name] || '' }));
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ url: '' }));
    }
  }

  // Per-email cloud sync for chats, memories, and settings
  if (req.method === 'POST' && req.url === '/api/sync') {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const auth = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
      const user = await verifyGoogleToken(auth);

      if (!user) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Invalid or expired Google session' }));
      }

      const db = readDB();
      if (parsed.action === 'load') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ user, payload: db[user.email] || null }));
      }

      if (parsed.action === 'save' && parsed.payload) {
        db[user.email] = {
          updatedAt: Date.now(),
          payload: parsed.payload
        };
        writeDB(db);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
      }

      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Bad sync request' }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.message }));
    }
  }

  if (req.method === 'POST' && req.url === '/api/tts') {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');

      const auth = req.headers['authorization'] || (parsed.apiKey ? `Bearer ${parsed.apiKey}` : '');
      const model = req.headers['model'] || parsed.model || 's1';

      const upstream = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          'Authorization': auth,
          'Content-Type': 'application/json',
          'model': model
        },
        body: JSON.stringify({
          text: parsed.text,
          format: parsed.format || 'mp3',
          reference_id: parsed.reference_id
        })
      });

      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg'
      });
      return res.end(buf);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.message }));
    }
  }

  if (req.method === 'POST' && req.url === '/api/chat') {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString('utf8') || '{}';
      const parsed = JSON.parse(rawBody);
      const targetUrl = req.headers['x-target-url'] || 'https://api.groq.com/openai/v1/chat/completions';
      const auth = req.headers['authorization'] || '';

      const upstream = await fetch(targetUrl, {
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
      res.writeHead(502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: err.message } }));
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

server.listen(PORT, () => console.log(`Listening on ${PORT}`));

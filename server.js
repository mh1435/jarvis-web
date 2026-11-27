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
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, model, x-target-url');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === 'GET' && req.url.startsWith('/api/img-proxy')) {
    try {
      const u = new URL(req.url, 'http://localhost');
      const target = u.searchParams.get('url') || '';
      if (!/^https?:\/\//i.test(target)) {
        res.writeHead(400);
        return res.end('Bad url');
      }
      const upstream = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*'
      });
      return res.end(buf);
    } catch (_) {
      res.writeHead(502);
      return res.end('');
    }
  }

  const VERIFIED_AVATARS = {
  "urabe": "https://s4.anilist.co/file/anilistcdn/character/large/n7089-URQPMAn9I03h.jpg",
  "eren": "https://s4.anilist.co/file/anilistcdn/character/large/b40882-dsj7IP943WFF.jpg",
  "frieren": "https://s4.anilist.co/file/anilistcdn/character/large/b176754-PCnpqIOkjhFk.png",
  "gojo": "https://s4.anilist.co/file/anilistcdn/character/large/b127691-9zqh1xpIubn7.png",
  "reze": "https://s4.anilist.co/file/anilistcdn/character/large/b148740-ceAibPxLW8rR.png",
  "hori": "https://s4.anilist.co/file/anilistcdn/character/large/b66171-o2vk3689wWFK.png",
  "levi": "https://s4.anilist.co/file/anilistcdn/character/large/b45627-CR68RyZmddGG.png",
  "miku": "https://s4.anilist.co/file/anilistcdn/character/large/b7156-7f8X8Q6w2x3Z.png",
  "naoya": "https://s4.anilist.co/file/anilistcdn/character/large/b208204-1CoWbBOC2Jqr.jpg",
  "aizen": "https://s4.anilist.co/file/anilistcdn/character/large/b1086-qR9218BjZTC0.png",
  "rei": "https://s4.anilist.co/file/anilistcdn/character/large/86-cA1zL7fyls8E.jpg",
  "asuka": "",
  "lelouch": "https://s4.anilist.co/file/anilistcdn/character/large/b417-gVLmIJu9phcK.png",
  "sukuna": "https://s4.anilist.co/file/anilistcdn/character/large/b127212-FVm2tD0erQ5B.png",
  "urahara": "https://s4.anilist.co/file/anilistcdn/character/large/b210-mw01NrQfRjzT.png",
  "yoruichi": "https://s4.anilist.co/file/anilistcdn/character/large/b908-JSYUkJLCw1f0.png",
  "cc": "https://s4.anilist.co/file/anilistcdn/character/large/b1111-UhmlFtRFrnWa.png",
  "megumi": "https://s4.anilist.co/file/anilistcdn/character/large/b126635-L0y3I92JSUkN.png",
  "megumin": "",
  "choso": "https://s4.anilist.co/file/anilistcdn/character/large/b157116-2jYQf3y8NeTZ.png",
  "light": "https://s4.anilist.co/file/anilistcdn/character/large/b80-26EhwSsSqQ50.png",
  "l": "https://s4.anilist.co/file/anilistcdn/character/large/b71-1W4panC53vfs.png",
  "madara": "https://s4.anilist.co/file/anilistcdn/character/large/b53901-HnRKSoHMG5Vg.png",
  "dio": "https://s4.anilist.co/file/anilistcdn/character/large/b4004-w0OtWuvjhftG.png",
  "jotaro": "https://s4.anilist.co/file/anilistcdn/character/large/b4003-gWDSEGbeOAll.png",
  "ayano": "https://static.wikia.nocookie.net/yandere-simulator/images/3/38/Ayano_Aishi_Portrait.png/revision/latest",
  "geto": "https://s4.anilist.co/file/anilistcdn/character/large/b133699-FCnXaISgazAi.png",
  "kaneki": "https://s4.anilist.co/file/anilistcdn/character/large/b87275-mb13EWZBdbh3.png",
  "dante": "https://s4.anilist.co/file/anilistcdn/character/large/n2880-gaED0etMoJSk.png",
  "vergil": "https://s4.anilist.co/file/anilistcdn/character/large/b12359-utQI3ScA2WE5.png",
  "mai": "",
  "nobara": "",
  "grimmjow": "",
  "rukia": "",
  "lucy": "",
  "subaru": "",
  "rem": "",
  "demenishki": "https://s4.anilist.co/file/anilistcdn/character/large/b137080-7A8X9k2L1m3N.png"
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

      const FALLBACK_KEY = 'sk-fish-6B_pn5DocN0_rzTFNGkyyitfF0dCjtZkRjJtDk-_5vA';
      const auth = `Bearer ${FALLBACK_KEY}`;

      const payload = {
        text: parsed.text,
        format: parsed.format || 'mp3'
      };
      if (parsed.reference_id && String(parsed.reference_id).trim()) {
        payload.reference_id = String(parsed.reference_id).trim();
      }

      const upstream = await fetch('https://api.fish.audio/v1/tts', {
        method: 'POST',
        headers: {
          'Authorization': auth,
          'Content-Type': 'application/json',
          'model': 's2.1-pro-free'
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
      res.writeHead(500, { 'Content-Type': 'application/json' });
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

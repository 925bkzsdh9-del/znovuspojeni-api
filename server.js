import crypto from "node:crypto";
import express from "express";
import pg from "pg";

const { Pool } = pg;
const app = express();
const PORT = process.env.PORT || 3000;
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString("hex");
const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_USERS = new Set(
  (process.env.ADMIN_USERS || "dusan112")
    .split(",")
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean)
);

app.use(express.json());
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

const pool = DATABASE_URL
  ? new Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false },
    })
  : null;

const memoryUsers = new Map();
const memoryPosts = [];
const memoryReplies = new Map();

async function initDb() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS posts (
      id SERIAL PRIMARY KEY,
      author_username TEXT NOT NULL,
      city TEXT NOT NULL,
      place TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL,
      person_desc TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS replies (
      id SERIAL PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_username TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
}

function normalizeUsername(raw) {
  return String(raw || "").trim().toLowerCase();
}

function isAdmin(username) {
  return Boolean(username && ADMIN_USERS.has(normalizeUsername(username)));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(username) {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.u || !data.exp || Date.now() > data.exp) return null;
    return normalizeUsername(data.u);
  } catch {
    return null;
  }
}

function getAuthUser(req) {
  const auth = req.headers.authorization || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return verifyToken(match[1].trim());
}

app.get("/health", async (req, res) => {
  try {
    if (pool) await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/auth/register", async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = String(req.body?.password || "");

  if (!/^[a-z0-9._-]{3,24}$/.test(username)) {
    return res.status(400).json({
      error: "Uživatelské jméno musí mít 3–24 znaků (písmena, čísla, tečka, pomlčka, podtržítko).",
    });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Heslo musí mít alespoň 6 znaků." });
  }

  try {
    const passwordHash = hashPassword(password);
    if (pool) {
      const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: "Toto uživatelské jméno už existuje." });
      }
      await pool.query("INSERT INTO users (username, password_hash) VALUES ($1, $2)", [
        username,
        passwordHash,
      ]);
    } else {
      if (memoryUsers.has(username)) {
        return res.status(409).json({ error: "Toto uživatelské jméno už existuje." });
      }
      memoryUsers.set(username, passwordHash);
    }

    const token = signToken(username);
    res.json({ token, username, isAdmin: isAdmin(username) });
  } catch (err) {
    res.status(500).json({ error: "Registrace se nezdařila." });
  }
});

app.post("/auth/login", async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = String(req.body?.password || "");

  if (!username || !password) {
    return res.status(400).json({ error: "Vyplň uživatelské jméno i heslo." });
  }

  try {
    let passwordHash = null;
    if (pool) {
      const result = await pool.query("SELECT password_hash FROM users WHERE username = $1", [
        username,
      ]);
      if (result.rows.length > 0) passwordHash = result.rows[0].password_hash;
    } else {
      passwordHash = memoryUsers.get(username) || null;
    }

    if (!passwordHash || !verifyPassword(password, passwordHash)) {
      return res.status(401).json({ error: "Nesprávné uživatelské jméno nebo heslo." });
    }

    const token = signToken(username);
    res.json({ token, username, isAdmin: isAdmin(username) });
  } catch (err) {
    res.status(500).json({ error: "Přihlášení se nezdařilo." });
  }
});

app.get("/auth/me", (req, res) => {
  const username = getAuthUser(req);
  res.json({ username, isAdmin: isAdmin(username) });
});

app.get("/posts", async (req, res) => {
  try {
    if (pool) {
      const result = await pool.query(
        `SELECT id, author_username, city, place, event_date, event_time, person_desc, message, created_at
         FROM posts ORDER BY id DESC`
      );
      return res.json({ posts: result.rows });
    }
    res.json({ posts: [...memoryPosts].reverse() });
  } catch (err) {
    res.status(500).json({ error: "Nepodařilo se načíst vzkazy." });
  }
});

app.post("/posts", async (req, res) => {
  const username = getAuthUser(req);
  if (!username) {
    return res.status(401).json({ error: "Nejdřív se přihlas uživatelským jménem a heslem." });
  }

  const city = String(req.body?.city || "").trim();
  const place = String(req.body?.place || "").trim();
  const eventDate = String(req.body?.event_date || "").trim();
  const eventTime = String(req.body?.event_time || "").trim();
  const personDesc = String(req.body?.person_desc || "").trim();
  const message = String(req.body?.message || "").trim();

  if (!city || !place || !eventDate || !eventTime || !personDesc || !message) {
    return res.status(400).json({ error: "Vyplň všechna povinná pole vzkazu." });
  }

  try {
    if (pool) {
      const result = await pool.query(
        `INSERT INTO posts (author_username, city, place, event_date, event_time, person_desc, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, author_username, city, place, event_date, event_time, person_desc, message, created_at`,
        [username, city, place, eventDate, eventTime, personDesc, message]
      );
      return res.status(201).json({ post: result.rows[0] });
    }

    const post = {
      id: memoryPosts.length + 1,
      author_username: username,
      city,
      place,
      event_date: eventDate,
      event_time: eventTime,
      person_desc: personDesc,
      message,
      created_at: new Date().toISOString(),
    };
    memoryPosts.push(post);
    res.status(201).json({ post });
  } catch (err) {
    res.status(500).json({ error: "Nepodařilo se zveřejnit vzkaz." });
  }
});

app.delete("/posts/:id", async (req, res) => {
  const username = getAuthUser(req);
  if (!username) return res.status(401).json({ error: "Nejsi přihlášen." });
  const id = Number(req.params.id);
  const admin = isAdmin(username);

  try {
    if (pool) {
      const existing = await pool.query("SELECT author_username FROM posts WHERE id = $1", [id]);
      if (existing.rows.length === 0) return res.status(404).json({ error: "Vzkaz nenalezen." });
      if (existing.rows[0].author_username !== username && !admin) {
        return res.status(403).json({ error: "Můžeš smazat jen vlastní vzkaz." });
      }
      await pool.query("DELETE FROM posts WHERE id = $1", [id]);
      return res.json({ ok: true });
    }

    const idx = memoryPosts.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: "Vzkaz nenalezen." });
    if (memoryPosts[idx].author_username !== username && !admin) {
      return res.status(403).json({ error: "Můžeš smazat jen vlastní vzkaz." });
    }
    memoryPosts.splice(idx, 1);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Nepodařilo se smazat vzkaz." });
  }
});

app.get("/posts/:id/replies", async (req, res) => {
  const postId = Number(req.params.id);
  try {
    if (pool) {
      const result = await pool.query(
        "SELECT id, post_id, author_username, text, created_at FROM replies WHERE post_id = $1 ORDER BY id ASC",
        [postId]
      );
      return res.json({ replies: result.rows });
    }
    res.json({ replies: memoryReplies.get(postId) || [] });
  } catch (err) {
    res.status(500).json({ error: "Nepodařilo se načíst reakce." });
  }
});

app.post("/posts/:id/replies", async (req, res) => {
  const username = getAuthUser(req);
  if (!username) return res.status(401).json({ error: "Nejdřív se přihlas." });
  const postId = Number(req.params.id);
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "Napiš text reakce." });

  try {
    if (pool) {
      const result = await pool.query(
        "INSERT INTO replies (post_id, author_username, text) VALUES ($1, $2, $3) RETURNING id, post_id, author_username, text, created_at",
        [postId, username, text]
      );
      return res.status(201).json({ reply: result.rows[0] });
    }

    const list = memoryReplies.get(postId) || [];
    const reply = {
      id: list.length + 1,
      post_id: postId,
      author_username: username,
      text,
      created_at: new Date().toISOString(),
    };
    list.push(reply);
    memoryReplies.set(postId, list);
    res.status(201).json({ reply });
  } catch (err) {
    res.status(500).json({ error: "Nepodařilo se odeslat reakci." });
  }
});

app.delete("/replies/:id", async (req, res) => {
  const username = getAuthUser(req);
  if (!username) return res.status(401).json({ error: "Nejsi přihlášen." });
  const replyId = Number(req.params.id);
  const admin = isAdmin(username);

  try {
    if (pool) {
      const existing = await pool.query("SELECT author_username FROM replies WHERE id = $1", [
        replyId,
      ]);
      if (existing.rows.length === 0) return res.status(404).json({ error: "Reakce nenalezena." });
      if (existing.rows[0].author_username !== username && !admin) {
        return res.status(403).json({ error: "Nemáš právo smazat tuto reakci." });
      }
      await pool.query("DELETE FROM replies WHERE id = $1", [replyId]);
      return res.json({ ok: true });
    }

    for (const [postId, list] of memoryReplies.entries()) {
      const idx = list.findIndex((r) => r.id === replyId);
      if (idx !== -1) {
        if (list[idx].author_username !== username && !admin) {
          return res.status(403).json({ error: "Nemáš právo smazat tuto reakci." });
        }
        list.splice(idx, 1);
        memoryReplies.set(postId, list);
        return res.json({ ok: true });
      }
    }
    res.status(404).json({ error: "Reakce nenalezena." });
  } catch (err) {
    res.status(500).json({ error: "Nepodařilo se smazat reakci." });
  }
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server běží na portu ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Chyba inicializace DB:", err);
    app.listen(PORT, () => {
      console.log(`Server běží na portu ${PORT} (bez DB)`);
    });
  });

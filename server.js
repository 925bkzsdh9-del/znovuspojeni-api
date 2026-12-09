import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import pg from "pg";

const { Pool } = pg;

const app = express();
const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString("hex");
const ADMIN_USERS = new Set(
  String(process.env.ADMIN_USERS || "dusan112")
    .split(",")
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean)
);

if (!DATABASE_URL) {
  console.error("Chybí proměnná prostředí DATABASE_URL.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false },
});

app.use(cors());
app.use(express.json());

function normalizeUsername(raw) {
  return String(raw || "").trim().toLowerCase();
}

function isAdminUser(username) {
  return ADMIN_USERS.has(normalizeUsername(username));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signToken(payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data || !data.username) return null;
    if (data.exp && Date.now() > Number(data.exp)) return null;
    return {
      username: normalizeUsername(data.username),
      isAdmin: isAdminUser(data.username),
    };
  } catch {
    return null;
  }
}

// Middleware pro vytažení uživatele z Bearer tokenu (pokud je přítomen)
app.use((req, _res, next) => {
  const authHeader = String(req.headers.authorization || "");
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    req.user = verifyToken(token);
  } else {
    req.user = null;
  }
  next();
});

// Middleware vyžadující přihlášení
function requireAuth(req, res, next) {
  if (!req.user || !req.user.username) {
    return res.status(401).json({ error: "Pro tento krok se musíš přihlásit." });
  }
  next();
}

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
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
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS replies (
      id SERIAL PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_username TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS direct_messages (
      id SERIAL PRIMARY KEY,
      sender_username TEXT NOT NULL,
      recipient_username TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
}

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Registrace nového účtu
app.post("/auth/register", async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const password = String(req.body?.password || "");

    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      return res.status(400).json({
        error: "Uživatelské jméno musí mít 3–30 znaků (malá písmena, číslice, tečka, pomlčka nebo podtržítko).",
      });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Heslo musí mít alespoň 6 znaků." });
    }

    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "Toto uživatelské jméno už existuje." });
    }

    const passwordHash = hashPassword(password);
    await pool.query("INSERT INTO users (username, password_hash) VALUES ($1, $2)", [username, passwordHash]);

    const admin = isAdminUser(username);
    const token = signToken({
      username,
      isAdmin: admin,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 30,
    });

    res.status(201).json({ username, isAdmin: admin, token });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ error: "Chyba při registraci účtu." });
  }
});

// Přihlášení
app.post("/auth/login", async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const password = String(req.body?.password || "");

    if (!username || !password) {
      return res.status(400).json({ error: "Vyplň uživatelské jméno i heslo." });
    }

    const result = await pool.query(
      "SELECT username, password_hash FROM users WHERE username = $1",
      [username]
    );
    const user = result.rows[0];

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Neplatné uživatelské jméno nebo heslo." });
    }

    const admin = isAdminUser(user.username);
    const token = signToken({
      username: user.username,
      isAdmin: admin,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 30,
    });

    res.json({ username: user.username, isAdmin: admin, token });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Chyba při přihlašování." });
  }
});

// Ověření aktuálního přihlášení
app.get("/auth/me", (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: "Nepřihlášen." });
  }
  res.json({
    username: req.user.username,
    isAdmin: isAdminUser(req.user.username),
  });
});

// Seznam uživatelů pro přímé zprávy
app.get("/users", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT username FROM users WHERE username <> $1 ORDER BY username ASC",
      [req.user.username]
    );
    res.json({ users: result.rows.map((r) => r.username) });
  } catch (err) {
    console.error("Users error:", err);
    res.status(500).json({ error: "Chyba při načítání uživatelů." });
  }
});

// Načtení všech vzkazů – pouze pro přihlášené
app.get("/posts", requireAuth, async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, author_username, city, place, event_date, event_time, person_desc, message, created_at FROM posts ORDER BY id DESC"
    );
    res.json({ posts: result.rows });
  } catch (err) {
    console.error("Get posts error:", err);
    res.status(500).json({ error: "Chyba při načítání vzkazů." });
  }
});

// Vytvoření nového vzkazu – pouze pro přihlášené
app.post("/posts", requireAuth, async (req, res) => {
  try {
    const city = String(req.body?.city || "").trim();
    const place = String(req.body?.place || "").trim();
    const eventDate = String(req.body?.event_date || "").trim();
    const eventTime = String(req.body?.event_time || "").trim();
    const personDesc = String(req.body?.person_desc || "").trim();
    const message = String(req.body?.message || "").trim();

    if (!city || !place || !eventDate || !eventTime || !personDesc || !message) {
      return res.status(400).json({ error: "Vyplň všechna povinná pole vzkazu." });
    }

    const result = await pool.query(
      `INSERT INTO posts (author_username, city, place, event_date, event_time, person_desc, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, author_username, city, place, event_date, event_time, person_desc, message, created_at`,
      [req.user.username, city, place, eventDate, eventTime, personDesc, message]
    );

    res.status(201).json({ post: result.rows[0] });
  } catch (err) {
    console.error("Create post error:", err);
    res.status(500).json({ error: "Chyba při zveřejňování vzkazu." });
  }
});

// Smazání vzkazu (autor nebo správce)
app.delete("/posts/:id", requireAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }

    const found = await pool.query("SELECT id, author_username FROM posts WHERE id = $1", [postId]);
    const post = found.rows[0];
    if (!post) {
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }

    const canDelete = post.author_username === req.user.username || isAdminUser(req.user.username);
    if (!canDelete) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tento vzkaz." });
    }

    await pool.query("DELETE FROM posts WHERE id = $1", [postId]);
    res.json({ ok: true });
  } catch (err) {
    console.error("Delete post error:", err);
    res.status(500).json({ error: "Chyba při mazání vzkazu." });
  }
});

// Načtení reakcí ke vzkazu – pouze pro přihlášené
app.get("/posts/:id/replies", requireAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }

    const result = await pool.query(
      "SELECT id, post_id, author_username, text, created_at FROM replies WHERE post_id = $1 ORDER BY id ASC",
      [postId]
    );
    res.json({ replies: result.rows });
  } catch (err) {
    console.error("Get replies error:", err);
    res.status(500).json({ error: "Chyba při načítání reakcí." });
  }
});

// Přidání reakce ke vzkazu – pouze pro přihlášené
app.post("/posts/:id/replies", requireAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const text = String(req.body?.text || "").trim();

    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }
    if (!text) {
      return res.status(400).json({ error: "Reakce nesmí být prázdná." });
    }

    const postCheck = await pool.query("SELECT id FROM posts WHERE id = $1", [postId]);
    if (postCheck.rows.length === 0) {
      return res.status(404).json({ error: "Vzkaz neexistuje." });
    }

    const result = await pool.query(
      `INSERT INTO replies (post_id, author_username, text)
       VALUES ($1, $2, $3)
       RETURNING id, post_id, author_username, text, created_at`,
      [postId, req.user.username, text]
    );

    res.status(201).json({ reply: result.rows[0] });
  } catch (err) {
    console.error("Create reply error:", err);
    res.status(500).json({ error: "Chyba při ukládání reakce." });
  }
});

// Smazání reakce (autor nebo správce)
app.delete("/replies/:id", requireAuth, async (req, res) => {
  try {
    const replyId = Number(req.params.id);
    if (!Number.isInteger(replyId) || replyId <= 0) {
      return res.status(400).json({ error: "Neplatné ID reakce." });
    }

    const found = await pool.query("SELECT id, author_username FROM replies WHERE id = $1", [replyId]);
    const reply = found.rows[0];
    if (!reply) {
      return res.status(404).json({ error: "Reakce nebyla nalezena." });
    }

    const canDelete = reply.author_username === req.user.username || isAdminUser(req.user.username);
    if (!canDelete) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tuto reakci." });
    }

    await pool.query("DELETE FROM replies WHERE id = $1", [replyId]);
    res.json({ ok: true });
  } catch (err) {
    console.error("Delete reply error:", err);
    res.status(500).json({ error: "Chyba při mazání reakce." });
  }
});

// Načtení přímé konverzace mezi přihlášeným uživatelem a :username
app.get("/dm/:username", requireAuth, async (req, res) => {
  try {
    const me = req.user.username;
    const other = normalizeUsername(req.params.username);
    if (!other) {
      return res.status(400).json({ error: "Chybí uživatelské jméno příjemce." });
    }

    const result = await pool.query(
      `SELECT id, sender_username, recipient_username, text, created_at
       FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)
       ORDER BY id ASC`,
      [me, other]
    );

    res.json({ messages: result.rows });
  } catch (err) {
    console.error("Get DM error:", err);
    res.status(500).json({ error: "Chyba při načítání přímých zpráv." });
  }
});

// Odeslání přímé zprávy uživateli :username
app.post("/dm/:username", requireAuth, async (req, res) => {
  try {
    const me = req.user.username;
    const other = normalizeUsername(req.params.username);
    const text = String(req.body?.text || "").trim();

    if (!other) {
      return res.status(400).json({ error: "Chybí uživatelské jméno příjemce." });
    }
    if (other === me) {
      return res.status(400).json({ error: "Nemůžeš poslat zprávu sám sobě." });
    }
    if (!text) {
      return res.status(400).json({ error: "Zpráva nesmí být prázdná." });
    }

    const recipientCheck = await pool.query("SELECT username FROM users WHERE username = $1", [other]);
    if (recipientCheck.rows.length === 0) {
      return res.status(404).json({ error: "Uživatel s tímto jménem neexistuje." });
    }

    const inserted = await pool.query(
      `INSERT INTO direct_messages (sender_username, recipient_username, text)
       VALUES ($1, $2, $3)
       RETURNING id, sender_username, recipient_username, text, created_at`,
      [me, other, text]
    );

    res.status(201).json({ message: inserted.rows[0] });
  } catch (err) {
    console.error("Send DM error:", err);
    res.status(500).json({ error: "Chyba při odesílání zprávy." });
  }
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`ZnovuSpojení API běží na portu ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Chyba inicializace databáze:", err);
    process.exit(1);
  });

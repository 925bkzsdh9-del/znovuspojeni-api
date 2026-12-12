const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "znovuspojeni-tajny-klic-zmen-v-renderu";

const ADMIN_USERS = new Set(["dusan112", "dusan_admin"]);
const BOOTSTRAP_ADMIN_USERNAME = "dusan_admin";
const BOOTSTRAP_ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD || "abbyabby";

if (!process.env.DATABASE_URL) {
  console.error("Chybí proměnná prostředí DATABASE_URL.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.PGSSLMODE === "disable"
      ? false
      : { rejectUnauthorized: false },
});

app.use(cors());
app.use(express.json());

function normalizeUsername(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase();
}

function isAdminUser(username) {
  return ADMIN_USERS.has(normalizeUsername(username));
}

async function ensureBootstrapAdmin() {
  const adminUser = normalizeUsername(BOOTSTRAP_ADMIN_USERNAME);
  const adminPass = String(BOOTSTRAP_ADMIN_PASSWORD || "");
  if (!adminUser || adminPass.length < 6) return;

  const passwordHash = await bcrypt.hash(adminPass, 10);
  const existing = await pool.query("SELECT id FROM users WHERE username = $1", [adminUser]);

  if (existing.rows.length === 0) {
    await pool.query("INSERT INTO users (username, password_hash) VALUES ($1, $2)", [
      adminUser,
      passwordHash,
    ]);
  } else {
    await pool.query("UPDATE users SET password_hash = $1 WHERE username = $2", [
      passwordHash,
      adminUser,
    ]);
  }
}

async function initDb() {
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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS direct_messages (
      id SERIAL PRIMARY KEY,
      sender_username TEXT NOT NULL,
      recipient_username TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      read_at TIMESTAMPTZ DEFAULT NULL
    );
  `);

  await pool.query(`
    ALTER TABLE direct_messages
    ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ DEFAULT NULL;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_dm_pair
    ON direct_messages (sender_username, recipient_username, created_at);
  `);

  await ensureBootstrapAdmin();
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
    return res.status(401).json({ error: "Chybí přihlašovací token." });
  }

  try {
    const payload = jwt.verify(parts[1], JWT_SECRET);
    const username = normalizeUsername(payload.username);
    if (!username) {
      return res.status(401).json({ error: "Neplatný token." });
    }
    req.user = {
      id: payload.id,
      username,
      isAdmin: isAdminUser(username),
    };
    return next();
  } catch {
    return res.status(401).json({ error: "Token je neplatný nebo vypršel." });
  }
}

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, status: "healthy" });
  } catch (err) {
    console.error("Health check error:", err);
    res.status(500).json({ ok: false, error: "Databáze není dostupná." });
  }
});

// --- AUTH ---
app.post("/auth/register", async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const password = String(req.body?.password || "");

    if (!username || !/^[a-z0-9._-]{2,32}$/.test(username)) {
      return res.status(400).json({
        error: "Uživatelské jméno musí mít 2–32 znaků (malá písmena, čísla, ., _, -).",
      });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Heslo musí mít alespoň 6 znaků." });
    }

    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "Toto uživatelské jméno už existuje." });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await pool.query(
      "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
      [username, passwordHash]
    );

    const user = created.rows[0];
    const isAdmin = isAdminUser(user.username);
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
      expiresIn: "30d",
    });

    return res.status(201).json({
      token,
      username: user.username,
      isAdmin,
    });
  } catch (err) {
    console.error("Register error:", err);
    return res.status(500).json({ error: "Nepodařilo se vytvořit účet." });
  }
});

app.post("/auth/login", async (req, res) => {
  try {
    const username = normalizeUsername(req.body?.username);
    const password = String(req.body?.password || "");

    if (!username || !password) {
      return res.status(400).json({ error: "Vyplň uživatelské jméno i heslo." });
    }

    const found = await pool.query(
      "SELECT id, username, password_hash FROM users WHERE username = $1",
      [username]
    );
    if (found.rows.length === 0) {
      return res.status(401).json({ error: "Nesprávné uživatelské jméno nebo heslo." });
    }

    const user = found.rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: "Nesprávné uživatelské jméno nebo heslo." });
    }

    const isAdmin = isAdminUser(user.username);
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
      expiresIn: "30d",
    });

    return res.json({
      token,
      username: user.username,
      isAdmin,
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ error: "Chyba při přihlašování." });
  }
});

app.get("/auth/me", authMiddleware, (req, res) => {
  res.json({
    id: req.user.id,
    username: req.user.username,
    isAdmin: req.user.isAdmin,
  });
});

app.get("/users", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query("SELECT username FROM users ORDER BY username ASC");
    res.json({ users: result.rows.map((r) => r.username) });
  } catch (err) {
    console.error("Users list error:", err);
    res.status(500).json({ error: "Nepodařilo se načíst seznam uživatelů." });
  }
});

// --- POSTS ---
app.get("/posts", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, author_username, city, place, event_date, event_time, person_desc, message, created_at
       FROM posts
       ORDER BY id DESC`
    );
    res.json({ posts: result.rows });
  } catch (err) {
    console.error("Get posts error:", err);
    res.status(500).json({ error: "Nepodařilo se načíst vzkazy." });
  }
});

app.post("/posts", authMiddleware, async (req, res) => {
  try {
    const city = String(req.body?.city || "").trim();
    const place = String(req.body?.place || "").trim();
    const event_date = String(req.body?.event_date || "").trim();
    const event_time = String(req.body?.event_time || "").trim();
    const person_desc = String(req.body?.person_desc || "").trim();
    const message = String(req.body?.message || "").trim();

    if (!city || !place || !event_date || !event_time || !person_desc || !message) {
      return res.status(400).json({ error: "Vyplň všechna povinná pole vzkazu." });
    }

    const inserted = await pool.query(
      `INSERT INTO posts (author_username, city, place, event_date, event_time, person_desc, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, author_username, city, place, event_date, event_time, person_desc, message, created_at`,
      [req.user.username, city, place, event_date, event_time, person_desc, message]
    );

    res.status(201).json({ post: inserted.rows[0] });
  } catch (err) {
    console.error("Create post error:", err);
    res.status(500).json({ error: "Nepodařilo se zveřejnit vzkaz." });
  }
});

// Smazat vzkaz (může autor vzkazu nebo správce)
app.delete("/posts/:id", authMiddleware, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }

    const found = await pool.query("SELECT id, author_username FROM posts WHERE id = $1", [postId]);
    if (found.rows.length === 0) {
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }

    const post = found.rows[0];
    if (post.author_username !== req.user.username && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tento vzkaz." });
    }

    await pool.query("DELETE FROM posts WHERE id = $1", [postId]);
    res.json({ ok: true, deletedId: postId });
  } catch (err) {
    console.error("Delete post error:", err);
    res.status(500).json({ error: "Nepodařilo se smazat vzkaz." });
  }
});

// --- REPLIES ---
app.get("/posts/:postId/replies", authMiddleware, async (req, res) => {
  try {
    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }

    const result = await pool.query(
      `SELECT id, post_id, author_username, text, created_at
       FROM replies
       WHERE post_id = $1
       ORDER BY id ASC`,
      [postId]
    );

    res.json({ replies: result.rows });
  } catch (err) {
    console.error("Get replies error:", err);
    res.status(500).json({ error: "Nepodařilo se načíst reakce." });
  }
});

app.post("/posts/:postId/replies", authMiddleware, async (req, res) => {
  try {
    const postId = Number(req.params.postId);
    const text = String(req.body?.text || "").trim();

    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }
    if (!text) {
      return res.status(400).json({ error: "Text reakce nesmí být prázdný." });
    }

    const postExists = await pool.query("SELECT id FROM posts WHERE id = $1", [postId]);
    if (postExists.rows.length === 0) {
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }

    const inserted = await pool.query(
      `INSERT INTO replies (post_id, author_username, text)
       VALUES ($1, $2, $3)
       RETURNING id, post_id, author_username, text, created_at`,
      [postId, req.user.username, text]
    );

    res.status(201).json({ reply: inserted.rows[0] });
  } catch (err) {
    console.error("Create reply error:", err);
    res.status(500).json({ error: "Nepodařilo se přidat reakci." });
  }
});

// Smazat reakci (může autor reakce nebo správce)
app.delete("/replies/:id", authMiddleware, async (req, res) => {
  try {
    const replyId = Number(req.params.id);
    if (!Number.isInteger(replyId) || replyId <= 0) {
      return res.status(400).json({ error: "Neplatné ID reakce." });
    }

    const found = await pool.query("SELECT id, author_username FROM replies WHERE id = $1", [
      replyId,
    ]);
    if (found.rows.length === 0) {
      return res.status(404).json({ error: "Reakce nebyla nalezena." });
    }

    const reply = found.rows[0];
    if (reply.author_username !== req.user.username && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tuto reakci." });
    }

    await pool.query("DELETE FROM replies WHERE id = $1", [replyId]);
    res.json({ ok: true, deletedId: replyId });
  } catch (err) {
    console.error("Delete reply error:", err);
    res.status(500).json({ error: "Nepodařilo se smazat reakci." });
  }
});

// --- DIRECT MESSAGES ---
app.get("/dm/inbox", authMiddleware, async (req, res) => {
  try {
    const me = req.user.username;
    const result = await pool.query(
      `SELECT
         partner,
         COUNT(*)::int AS message_count,
         SUM(CASE WHEN sender_username = partner AND recipient_username = $1 THEN 1 ELSE 0 END)::int AS received_count,
         SUM(CASE WHEN sender_username = partner AND recipient_username = $1 AND read_at IS NULL THEN 1 ELSE 0 END)::int AS unread_count,
         MAX(created_at) AS last_created_at
       FROM (
         SELECT
           CASE WHEN sender_username = $1 THEN recipient_username ELSE sender_username END AS partner,
           sender_username,
           recipient_username,
           created_at,
           read_at
         FROM direct_messages
         WHERE sender_username = $1 OR recipient_username = $1
       ) sub
       GROUP BY partner
       ORDER BY unread_count DESC, last_created_at DESC NULLS LAST, received_count DESC, partner ASC`,
      [me]
    );

    const conversations = result.rows
      .filter((r) => r.partner && r.partner !== me && Number(r.message_count || 0) > 0)
      .map((r) => ({
        username: r.partner,
        messageCount: Number(r.message_count || 0),
        receivedCount: Number(r.received_count || 0),
        unreadCount: Number(r.unread_count || 0),
        lastCreatedAt: r.last_created_at,
      }));

    const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

    res.json({ conversations, totalUnread });
  } catch (err) {
    console.error("DM inbox error:", err);
    res.status(500).json({ error: "Nepodařilo se načíst přehled konverzací." });
  }
});

app.post("/dm/:username/read", authMiddleware, async (req, res) => {
  try {
    const me = req.user.username;
    const partner = normalizeUsername(req.params.username);

    if (!partner) {
      return res.status(400).json({ error: "Chybí uživatelské jméno partnera." });
    }

    const updated = await pool.query(
      `UPDATE direct_messages
       SET read_at = NOW()
       WHERE sender_username = $2 AND recipient_username = $1 AND read_at IS NULL
       RETURNING id`,
      [me, partner]
    );

    res.json({ ok: true, partner, markedReadCount: updated.rowCount || 0 });
  } catch (err) {
    console.error("Mark DM read error:", err);
    res.status(500).json({ error: "Nepodařilo se označit zprávy jako přečtené." });
  }
});

app.get("/dm/:username", authMiddleware, async (req, res) => {
  try {
    const me = req.user.username;
    const partner = normalizeUsername(req.params.username);

    if (!partner) {
      return res.status(400).json({ error: "Chybí uživatelské jméno příjemce." });
    }

    await pool.query(
      `UPDATE direct_messages
       SET read_at = NOW()
       WHERE sender_username = $2 AND recipient_username = $1 AND read_at IS NULL`,
      [me, partner]
    );

    const result = await pool.query(
      `SELECT id, sender_username, recipient_username, text, created_at, read_at
       FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)
       ORDER BY id ASC`,
      [me, partner]
    );

    res.json({ messages: result.rows });
  } catch (err) {
    console.error("Get DM error:", err);
    res.status(500).json({ error: "Nepodařilo se načíst soukromé zprávy." });
  }
});

app.post("/dm/:username", authMiddleware, async (req, res) => {
  try {
    const me = req.user.username;
    const recipient = normalizeUsername(req.params.username);
    const text = String(req.body?.text || "").trim();

    if (!recipient) {
      return res.status(400).json({ error: "Vyplň příjemce zprávy." });
    }
    if (!text) {
      return res.status(400).json({ error: "Text zprávy nesmí být prázdný." });
    }
    if (recipient === me) {
      return res.status(400).json({ error: "Nemůžeš poslat zprávu sám sobě." });
    }

    const targetUser = await pool.query("SELECT username FROM users WHERE username = $1", [
      recipient,
    ]);
    if (targetUser.rows.length === 0) {
      return res.status(404).json({ error: `Uživatel „${recipient}“ neexistuje.` });
    }

    const inserted = await pool.query(
      `INSERT INTO direct_messages (sender_username, recipient_username, text)
       VALUES ($1, $2, $3)
       RETURNING id, sender_username, recipient_username, text, created_at, read_at`,
      [me, recipient, text]
    );

    res.status(201).json({ message: inserted.rows[0] });
  } catch (err) {
    console.error("Send DM error:", err);
    res.status(500).json({ error: "Nepodařilo se odeslat zprávu." });
  }
});

// Smazat jednu konkrétní přímou zprávu (může odesílatel, příjemce nebo správce)
app.delete("/dm/message/:id", authMiddleware, async (req, res) => {
  try {
    const msgId = Number(req.params.id);
    if (!Number.isInteger(msgId) || msgId <= 0) {
      return res.status(400).json({ error: "Neplatné ID zprávy." });
    }

    const found = await pool.query(
      "SELECT id, sender_username, recipient_username FROM direct_messages WHERE id = $1",
      [msgId]
    );
    if (found.rows.length === 0) {
      return res.status(404).json({ error: "Zpráva nebyla nalezena." });
    }

    const msg = found.rows[0];
    const isParticipant =
      msg.sender_username === req.user.username || msg.recipient_username === req.user.username;

    if (!isParticipant && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tuto zprávu." });
    }

    await pool.query("DELETE FROM direct_messages WHERE id = $1", [msgId]);
    res.json({ ok: true, deletedId: msgId });
  } catch (err) {
    console.error("Delete single DM error:", err);
    res.status(500).json({ error: "Nepodařilo se smazat zprávu." });
  }
});

// Smazat přímé zprávy / konverzaci s uživatelem :username
app.delete("/dm/:username", authMiddleware, async (req, res) => {
  try {
    const me = req.user.username;
    const partner = normalizeUsername(req.params.username);

    if (!partner) {
      return res.status(400).json({ error: "Chybí uživatelské jméno konverzace." });
    }

    const deleted = await pool.query(
      `DELETE FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)
       RETURNING id`,
      [me, partner]
    );

    res.json({
      ok: true,
      partner,
      deletedCount: deleted.rowCount || 0,
    });
  } catch (err) {
    console.error("Delete DM conversation error:", err);
    res.status(500).json({ error: "Nepodařilo se smazat konverzaci." });
  }
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`ZnovuSpojení API běží na portu ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Chyba při inicializaci databáze:", err);
    process.exit(1);
  });

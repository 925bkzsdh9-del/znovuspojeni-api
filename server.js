const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const webpush = require("web-push");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "znovuspojeni-secret-change-me";
const ADMIN_USERNAME = String(process.env.ADMIN_USERNAME || "dusan_admin").trim().toLowerCase();

const VAPID_PUBLIC_KEY = String(process.env.VAPID_PUBLIC_KEY || "").trim();
const VAPID_PRIVATE_KEY = String(process.env.VAPID_PRIVATE_KEY || "").trim();
const VAPID_SUBJECT = String(process.env.VAPID_SUBJECT || "mailto:dusan.pisar@seznam.cz").trim();

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  } catch (err) {
    console.error("Chyba při nastavování VAPID klíčů:", err.message);
  }
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes("localhost")
    ? false
    : { rejectUnauthorized: false },
});

app.use(cors());
app.use(express.json({ limit: "1mb" }));

async function getTableColumns(tableName) {
  const r = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  return new Set(r.rows.map((row) => String(row.column_name).toLowerCase()));
}

async function alignDirectMessagesSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS direct_messages (
      id SERIAL PRIMARY KEY,
      sender_username TEXT NOT NULL,
      recipient_username TEXT NOT NULL,
      text TEXT NOT NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await pool.query(`
    ALTER TABLE direct_messages
      ADD COLUMN IF NOT EXISTS sender_username TEXT,
      ADD COLUMN IF NOT EXISTS recipient_username TEXT,
      ADD COLUMN IF NOT EXISTS text TEXT,
      ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
  `);

  const cols = await getTableColumns("direct_messages");

  if (cols.has("sender")) {
    await pool.query(`
      UPDATE direct_messages
      SET sender_username = LOWER(TRIM(sender))
      WHERE (sender_username IS NULL OR sender_username = '')
        AND sender IS NOT NULL;
    `);
    await pool.query(`
      ALTER TABLE direct_messages ALTER COLUMN sender DROP NOT NULL;
    `).catch(() => {});
  }

  if (cols.has("recipient")) {
    await pool.query(`
      UPDATE direct_messages
      SET recipient_username = LOWER(TRIM(recipient))
      WHERE (recipient_username IS NULL OR recipient_username = '')
        AND recipient IS NOT NULL;
    `);
    await pool.query(`
      ALTER TABLE direct_messages ALTER COLUMN recipient DROP NOT NULL;
    `).catch(() => {});
  }

  if (cols.has("body")) {
    await pool.query(`
      UPDATE direct_messages
      SET text = body
      WHERE (text IS NULL OR text = '')
        AND body IS NOT NULL;
    `);
    await pool.query(`
      ALTER TABLE direct_messages ALTER COLUMN body DROP NOT NULL;
    `).catch(() => {});
  }

  if (cols.has("content")) {
    await pool.query(`
      UPDATE direct_messages
      SET text = content
      WHERE (text IS NULL OR text = '')
        AND content IS NOT NULL;
    `);
    await pool.query(`
      ALTER TABLE direct_messages ALTER COLUMN content DROP NOT NULL;
    `).catch(() => {});
  }

  await pool.query(`
    UPDATE direct_messages
    SET sender_username = LOWER(TRIM(sender_username))
    WHERE sender_username IS NOT NULL;
  `);

  await pool.query(`
    UPDATE direct_messages
    SET recipient_username = LOWER(TRIM(recipient_username))
    WHERE recipient_username IS NOT NULL;
  `);

  await pool.query(`
    UPDATE direct_messages
    SET is_read = FALSE
    WHERE is_read IS NULL;
  `);
}

async function alignPushSubscriptionsSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      endpoint TEXT UNIQUE NOT NULL,
      subscription_json TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await pool.query(`
    ALTER TABLE push_subscriptions
      ADD COLUMN IF NOT EXISTS username TEXT,
      ADD COLUMN IF NOT EXISTS endpoint TEXT,
      ADD COLUMN IF NOT EXISTS subscription_json TEXT,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
  `);

  const cols = await getTableColumns("push_subscriptions");

  if (cols.has("user_username")) {
    await pool.query(`
      UPDATE push_subscriptions
      SET username = LOWER(TRIM(user_username))
      WHERE (username IS NULL OR username = '')
        AND user_username IS NOT NULL;
    `);
    await pool.query(`
      ALTER TABLE push_subscriptions ALTER COLUMN user_username DROP NOT NULL;
    `).catch(() => {});
  }

  for (const legacyCol of ["subscription", "subscription_data", "data", "payload"]) {
    if (cols.has(legacyCol)) {
      await pool.query(`
        UPDATE push_subscriptions
        SET subscription_json = ${legacyCol}::text
        WHERE (subscription_json IS NULL OR subscription_json = '')
          AND ${legacyCol} IS NOT NULL;
      `).catch(() => {});
      await pool.query(`
        ALTER TABLE push_subscriptions ALTER COLUMN ${legacyCol} DROP NOT NULL;
      `).catch(() => {});
    }
  }

  if (cols.has("p256dh")) {
    await pool.query(`
      UPDATE push_subscriptions
      SET p256dh = COALESCE(
        NULLIF(TRIM(p256dh), ''),
        NULLIF(TRIM(subscription_json::jsonb #>> '{keys,p256dh}'), ''),
        ''
      )
      WHERE p256dh IS NULL OR TRIM(p256dh) = '';
    `).catch(() => {});
    await pool.query(`
      ALTER TABLE push_subscriptions ALTER COLUMN p256dh DROP NOT NULL;
    `).catch(() => {});
  }

  if (cols.has("auth")) {
    await pool.query(`
      UPDATE push_subscriptions
      SET auth = COALESCE(
        NULLIF(TRIM(auth), ''),
        NULLIF(TRIM(subscription_json::jsonb #>> '{keys,auth}'), ''),
        ''
      )
      WHERE auth IS NULL OR TRIM(auth) = '';
    `).catch(() => {});
    await pool.query(`
      ALTER TABLE push_subscriptions ALTER COLUMN auth DROP NOT NULL;
    `).catch(() => {});
  }

  await pool.query(`
    UPDATE push_subscriptions
    SET endpoint = COALESCE(
      NULLIF(TRIM(endpoint), ''),
      (subscription_json::jsonb ->> 'endpoint')
    )
    WHERE (endpoint IS NULL OR TRIM(endpoint) = '')
      AND subscription_json IS NOT NULL
      AND subscription_json <> '';
  `).catch(() => {});

  await pool.query(`
    UPDATE push_subscriptions
    SET username = LOWER(TRIM(username))
    WHERE username IS NOT NULL;
  `);
}

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS posts (
      id SERIAL PRIMARY KEY,
      author_username TEXT NOT NULL,
      city TEXT NOT NULL,
      place TEXT DEFAULT '',
      event_date TEXT DEFAULT '',
      event_time TEXT DEFAULT '',
      person_desc TEXT DEFAULT '',
      message TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS replies (
      id SERIAL PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_username TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS blocked_users (
      id SERIAL PRIMARY KEY,
      blocker_username TEXT NOT NULL,
      blocked_username TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (blocker_username, blocked_username)
    );
  `);

  await alignDirectMessagesSchema();
  await alignPushSubscriptionsSchema();
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return res.status(401).json({ error: "Chybí přihlašovací token." });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = {
      id: payload.id,
      username: String(payload.username || "").trim().toLowerCase(),
      isAdmin: String(payload.username || "").trim().toLowerCase() === ADMIN_USERNAME,
    };
    return next();
  } catch {
    return res.status(401).json({ error: "Neplatný nebo expirovaný token." });
  }
}

async function isBlockedEitherWay(userA, userB) {
  const a = String(userA || "").trim().toLowerCase();
  const b = String(userB || "").trim().toLowerCase();
  if (!a || !b) return false;
  const r = await pool.query(
    `SELECT 1 FROM blocked_users
     WHERE (blocker_username = $1 AND blocked_username = $2)
        OR (blocker_username = $2 AND blocked_username = $1)
     LIMIT 1`,
    [a, b]
  );
  return r.rowCount > 0;
}

async function sendPushToUser(targetUsername, payload) {
  const user = String(targetUsername || "").trim().toLowerCase();
  if (!user || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;

  try {
    const subsRes = await pool.query(
      `SELECT id, endpoint, subscription_json FROM push_subscriptions WHERE username = $1`,
      [user]
    );
    console.log(`sendPushToUser: pro uživatele '${user}' nalezeno odběrů: ${subsRes.rowCount}`);
    if (!subsRes.rowCount) return;

    const bodyStr = JSON.stringify(payload);

    for (const row of subsRes.rows) {
      let subObj = null;
      try {
        subObj = typeof row.subscription_json === "string"
          ? JSON.parse(row.subscription_json)
          : row.subscription_json;
      } catch {
        subObj = null;
      }
      if (!subObj || !subObj.endpoint) continue;

      try {
        await webpush.sendNotification(subObj, bodyStr);
        console.log(`sendPushToUser: push odeslán pro '${user}' (sub id=${row.id})`);
      } catch (err) {
        const status = err && err.statusCode ? err.statusCode : 0;
        console.error(
          `sendPushToUser: selhalo odeslání pro '${user}' (sub id=${row.id}, status=${status}): ${err && err.message ? err.message : err}`
        );
        if (status === 403 || status === 404 || status === 410) {
          await pool.query(`DELETE FROM push_subscriptions WHERE id = $1`, [row.id]).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error(`sendPushToUser: chyba dotazu pro '${user}':`, err && err.message ? err.message : err);
  }
}

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/auth/register", async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!username || password.length < 6) {
    return res.status(400).json({ error: "Zadej uživatelské jméno a heslo alespoň na 6 znaků." });
  }
  try {
    const existing = await pool.query(`SELECT id FROM users WHERE username = $1`, [username]);
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: "Uživatelské jméno už existuje." });
    }
    const hash = await bcrypt.hash(password, 10);
    const ins = await pool.query(
      `INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username`,
      [username, hash]
    );
    const created = ins.rows[0];
    const isAdmin = created.username === ADMIN_USERNAME;
    const token = jwt.sign({ id: created.id, username: created.username }, JWT_SECRET, { expiresIn: "30d" });
    return res.status(201).json({ token, username: created.username, isAdmin });
  } catch (err) {
    console.error("POST /auth/register:", err);
    return res.status(500).json({ error: "Chyba při registraci." });
  }
});

app.post("/auth/login", async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!username || !password) {
    return res.status(400).json({ error: "Vyplň uživatelské jméno a heslo." });
  }
  try {
    const q = await pool.query(`SELECT id, username, password_hash FROM users WHERE username = $1`, [username]);
    if (!q.rowCount) {
      return res.status(401).json({ error: "Neplatné přihlašovací údaje." });
    }
    const user = q.rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: "Neplatné přihlašovací údaje." });
    }
    const isAdmin = user.username === ADMIN_USERNAME;
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: "30d" });
    return res.json({ token, username: user.username, isAdmin });
  } catch (err) {
    console.error("POST /auth/login:", err);
    return res.status(500).json({ error: "Chyba při přihlašování." });
  }
});

app.get("/posts", authMiddleware, async (req, res) => {
  try {
    const q = await pool.query(
      `SELECT id, author_username, city, place, event_date, event_time, person_desc, message, created_at
       FROM posts ORDER BY id DESC`
    );
    return res.json({ posts: q.rows });
  } catch (err) {
    console.error("GET /posts:", err);
    return res.status(500).json({ error: "Chyba při načítání vzkazů." });
  }
});

app.post("/posts", authMiddleware, async (req, res) => {
  const city = String(req.body.city || "").trim();
  const place = String(req.body.place || "").trim();
  const event_date = String(req.body.event_date || "").trim();
  const event_time = String(req.body.event_time || "").trim();
  const person_desc = String(req.body.person_desc || "").trim();
  const message = String(req.body.message || "").trim();
  if (!city || !message) {
    return res.status(400).json({ error: "Město a vzkaz jsou povinné." });
  }
  try {
    const ins = await pool.query(
      `INSERT INTO posts (author_username, city, place, event_date, event_time, person_desc, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, author_username, city, place, event_date, event_time, person_desc, message, created_at`,
      [req.user.username, city, place, event_date, event_time, person_desc, message]
    );
    return res.status(201).json({ post: ins.rows[0] });
  } catch (err) {
    console.error("POST /posts:", err);
    return res.status(500).json({ error: "Chyba při ukládání vzkazu." });
  }
});

app.delete("/posts/:id", authMiddleware, async (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId <= 0) {
    return res.status(400).json({ error: "Neplatné ID." });
  }
  try {
    const q = await pool.query(`SELECT id, author_username FROM posts WHERE id = $1`, [postId]);
    if (!q.rowCount) return res.status(404).json({ error: "Záznam nenalezen." });
    const post = q.rows[0];
    if (String(post.author_username).toLowerCase() !== req.user.username && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tento záznam." });
    }
    await pool.query(`DELETE FROM posts WHERE id = $1`, [postId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /posts/:id:", err);
    return res.status(500).json({ error: "Chyba při mazání záznamu." });
  }
});

app.get("/posts/:id/replies", authMiddleware, async (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId <= 0) {
    return res.status(400).json({ error: "Neplatné ID." });
  }
  try {
    const q = await pool.query(
      `SELECT id, post_id, author_username, text, created_at
       FROM replies WHERE post_id = $1 ORDER BY id ASC`,
      [postId]
    );
    return res.json({ replies: q.rows });
  } catch (err) {
    console.error("GET /posts/:id/replies:", err);
    return res.status(500).json({ error: "Chyba při načítání reakcí." });
  }
});

app.post("/posts/:id/replies", authMiddleware, async (req, res) => {
  const postId = Number(req.params.id);
  const text = String(req.body.text || "").trim();
  if (!Number.isInteger(postId) || postId <= 0 || !text) {
    return res.status(400).json({ error: "Neplatný vstup." });
  }
  try {
    const postQ = await pool.query(`SELECT id, author_username, city FROM posts WHERE id = $1`, [postId]);
    if (!postQ.rowCount) return res.status(404).json({ error: "Záznam nenalezen." });
    const post = postQ.rows[0];

    const ins = await pool.query(
      `INSERT INTO replies (post_id, author_username, text) VALUES ($1, $2, $3)
       RETURNING id, post_id, author_username, text, created_at`,
      [postId, req.user.username, text]
    );

    const postAuthor = String(post.author_username || "").trim().toLowerCase();
    if (postAuthor && postAuthor !== req.user.username) {
      const blocked = await isBlockedEitherWay(req.user.username, postAuthor);
      if (!blocked) {
        await sendPushToUser(postAuthor, {
          title: "ZnovuSpojení – Nová reakce",
          body: `${req.user.username} reagoval na tvé hledání (${post.city}): ${text}`,
          url: "./",
        });
      }
    }

    return res.status(201).json({ reply: ins.rows[0] });
  } catch (err) {
    console.error("POST /posts/:id/replies:", err);
    return res.status(500).json({ error: "Chyba při ukládání reakce." });
  }
});

app.delete("/replies/:id", authMiddleware, async (req, res) => {
  const replyId = Number(req.params.id);
  if (!Number.isInteger(replyId) || replyId <= 0) {
    return res.status(400).json({ error: "Neplatné ID." });
  }
  try {
    const q = await pool.query(`SELECT id, author_username FROM replies WHERE id = $1`, [replyId]);
    if (!q.rowCount) return res.status(404).json({ error: "Reakce nenalezena." });
    if (String(q.rows[0].author_username).toLowerCase() !== req.user.username && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tuto reakci." });
    }
    await pool.query(`DELETE FROM replies WHERE id = $1`, [replyId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /replies/:id:", err);
    return res.status(500).json({ error: "Chyba při mazání reakce." });
  }
});

app.get("/dm/blocked", authMiddleware, async (req, res) => {
  try {
    const q = await pool.query(
      `SELECT blocked_username FROM blocked_users WHERE blocker_username = $1 ORDER BY blocked_username ASC`,
      [req.user.username]
    );
    return res.json({ blockedUsers: q.rows.map((r) => r.blocked_username) });
  } catch (err) {
    console.error("GET /dm/blocked:", err);
    return res.status(500).json({ error: "Chyba při načítání blokovaných uživatelů." });
  }
});

app.post("/dm/block", authMiddleware, async (req, res) => {
  const target = String(req.body.username || "").trim().toLowerCase();
  if (!target || target === req.user.username) {
    return res.status(400).json({ error: "Neplatné uživatelské jméno." });
  }
  try {
    await pool.query(
      `INSERT INTO blocked_users (blocker_username, blocked_username)
       VALUES ($1, $2)
       ON CONFLICT (blocker_username, blocked_username) DO NOTHING`,
      [req.user.username, target]
    );
    return res.json({ ok: true, blockedUsername: target });
  } catch (err) {
    console.error("POST /dm/block:", err);
    return res.status(500).json({ error: "Chyba při blokování uživatele." });
  }
});

app.post("/dm/unblock", authMiddleware, async (req, res) => {
  const target = String(req.body.username || "").trim().toLowerCase();
  if (!target) {
    return res.status(400).json({ error: "Neplatné uživatelské jméno." });
  }
  try {
    await pool.query(
      `DELETE FROM blocked_users WHERE blocker_username = $1 AND blocked_username = $2`,
      [req.user.username, target]
    );
    return res.json({ ok: true, unblockedUsername: target });
  } catch (err) {
    console.error("POST /dm/unblock:", err);
    return res.status(500).json({ error: "Chyba při odblokování uživatele." });
  }
});

app.get("/dm/conversations", authMiddleware, async (req, res) => {
  const me = req.user.username;
  try {
    const q = await pool.query(
      `SELECT
         peer,
         MAX(id) AS last_message_id,
         COUNT(*) FILTER (WHERE recipient_username = $1 AND sender_username = peer AND COALESCE(is_read, FALSE) = FALSE) AS unread_count
       FROM (
         SELECT
           id,
           sender_username,
           recipient_username,
           is_read,
           CASE WHEN sender_username = $1 THEN recipient_username ELSE sender_username END AS peer
         FROM direct_messages
         WHERE sender_username = $1 OR recipient_username = $1
       ) sub
       WHERE peer IS NOT NULL
         AND peer <> ''
         AND peer NOT IN (
           SELECT blocked_username FROM blocked_users WHERE blocker_username = $1
         )
       GROUP BY peer
       ORDER BY last_message_id DESC`,
      [me]
    );
    return res.json({
      conversations: q.rows.map((r) => ({
        username: r.peer,
        last_message_id: Number(r.last_message_id),
        unread_count: Number(r.unread_count || 0),
      })),
    });
  } catch (err) {
    console.error("GET /dm/conversations:", err);
    return res.status(500).json({ error: "Chyba při načítání konverzací." });
  }
});

app.get("/dm/:peer", authMiddleware, async (req, res) => {
  const me = req.user.username;
  const peer = String(req.params.peer || "").trim().toLowerCase();
  if (!peer) return res.status(400).json({ error: "Chybí příjemce." });
  try {
    await pool.query(
      `UPDATE direct_messages SET is_read = TRUE
       WHERE sender_username = $1 AND recipient_username = $2 AND COALESCE(is_read, FALSE) = FALSE`,
      [peer, me]
    );
    const q = await pool.query(
      `SELECT id, sender_username, recipient_username, text, COALESCE(is_read, FALSE) AS is_read, created_at
       FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)
       ORDER BY id ASC`,
      [me, peer]
    );
    return res.json({ messages: q.rows });
  } catch (err) {
    console.error("GET /dm/:peer:", err);
    return res.status(500).json({ error: "Chyba při načítání zpráv." });
  }
});

app.post("/dm/:recipient", authMiddleware, async (req, res) => {
  const sender = req.user.username;
  const recipient = String(req.params.recipient || "").trim().toLowerCase();
  const text = String(req.body.text || "").trim();
  if (!recipient || !text) {
    return res.status(400).json({ error: "Chybí příjemce nebo text zprávy." });
  }
  try {
    const userQ = await pool.query(`SELECT username FROM users WHERE username = $1`, [recipient]);
    if (!userQ.rowCount) {
      return res.status(404).json({ error: `Uživatel '${recipient}' neexistuje.` });
    }

    const blockedByRecipient = await pool.query(
      `SELECT 1 FROM blocked_users WHERE blocker_username = $1 AND blocked_username = $2 LIMIT 1`,
      [recipient, sender]
    );
    if (blockedByRecipient.rowCount > 0) {
      return res.status(403).json({ error: "Tento uživatel si tě zablokoval." });
    }

    const blockedBySender = await pool.query(
      `SELECT 1 FROM blocked_users WHERE blocker_username = $1 AND blocked_username = $2 LIMIT 1`,
      [sender, recipient]
    );
    if (blockedBySender.rowCount > 0) {
      return res.status(400).json({ error: "Máš tohoto uživatele zablokovaného. Nejprve ho odblokuj." });
    }

    const ins = await pool.query(
      `INSERT INTO direct_messages (sender_username, recipient_username, text, is_read)
       VALUES ($1, $2, $3, FALSE)
       RETURNING id, sender_username, recipient_username, text, COALESCE(is_read, FALSE) AS is_read, created_at`,
      [sender, recipient, text]
    );

    await sendPushToUser(recipient, {
      title: `ZnovuSpojení – ${sender}`,
      body: text,
      url: "./",
    });

    return res.status(201).json({ message: ins.rows[0] });
  } catch (err) {
    console.error("POST /dm/:recipient:", err);
    return res.status(500).json({ error: "Chyba při odesílání zprávy." });
  }
});

app.delete("/dm/message/:id", authMiddleware, async (req, res) => {
  const msgId = Number(req.params.id);
  if (!Number.isInteger(msgId) || msgId <= 0) {
    return res.status(400).json({ error: "Neplatné ID." });
  }
  try {
    const q = await pool.query(`SELECT id, sender_username, recipient_username FROM direct_messages WHERE id = $1`, [msgId]);
    if (!q.rowCount) return res.status(404).json({ error: "Zpráva nenalezena." });
    const msg = q.rows[0];
    const allowed =
      String(msg.sender_username).toLowerCase() === req.user.username ||
      String(msg.recipient_username).toLowerCase() === req.user.username ||
      req.user.isAdmin;
    if (!allowed) return res.status(403).json({ error: "Nemáš oprávnění smazat tuto zprávu." });
    await pool.query(`DELETE FROM direct_messages WHERE id = $1`, [msgId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /dm/message/:id:", err);
    return res.status(500).json({ error: "Chyba při mazání zprávy." });
  }
});

app.delete("/dm/conversation/:peer", authMiddleware, async (req, res) => {
  const me = req.user.username;
  const peer = String(req.params.peer || "").trim().toLowerCase();
  if (!peer) return res.status(400).json({ error: "Chybí uživatel." });
  try {
    await pool.query(
      `DELETE FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)`,
      [me, peer]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /dm/conversation/:peer:", err);
    return res.status(500).json({ error: "Chyba při mazání konverzace." });
  }
});

app.post("/push/subscribe", authMiddleware, async (req, res) => {
  const sub = req.body && req.body.subscription ? req.body.subscription : null;
  if (!sub || !sub.endpoint) {
    return res.status(400).json({ error: "Neplatný push odběr." });
  }
  try {
    const cols = await getTableColumns("push_subscriptions");
    const subJsonStr = JSON.stringify(sub);
    const p256dh = sub.keys && sub.keys.p256dh ? String(sub.keys.p256dh) : "";
    const authKey = sub.keys && sub.keys.auth ? String(sub.keys.auth) : "";

    if (cols.has("p256dh") && cols.has("auth")) {
      await pool.query(
        `INSERT INTO push_subscriptions (username, endpoint, subscription_json, p256dh, auth)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (endpoint) DO UPDATE
           SET username = EXCLUDED.username,
               subscription_json = EXCLUDED.subscription_json,
               p256dh = EXCLUDED.p256dh,
               auth = EXCLUDED.auth`,
        [req.user.username, sub.endpoint, subJsonStr, p256dh, authKey]
      );
    } else {
      await pool.query(
        `INSERT INTO push_subscriptions (username, endpoint, subscription_json)
         VALUES ($1, $2, $3)
         ON CONFLICT (endpoint) DO UPDATE
           SET username = EXCLUDED.username,
               subscription_json = EXCLUDED.subscription_json`,
        [req.user.username, sub.endpoint, subJsonStr]
      );
    }

    console.log(`POST /push/subscribe: uložen odběr pro '${req.user.username}'`);
    return res.status(201).json({ ok: true });
  } catch (err) {
    console.error("POST /push/subscribe:", err);
    return res.status(500).json({ error: "Chyba při ukládání push odběru." });
  }
});

app.post("/push/unsubscribe", authMiddleware, async (req, res) => {
  const endpoint = req.body && req.body.endpoint ? String(req.body.endpoint).trim() : "";
  try {
    if (endpoint) {
      await pool.query(
        `DELETE FROM push_subscriptions WHERE username = $1 AND endpoint = $2`,
        [req.user.username, endpoint]
      );
    } else {
      await pool.query(
        `DELETE FROM push_subscriptions WHERE username = $1`,
        [req.user.username]
      );
    }
    console.log(`POST /push/unsubscribe: odebrán push odběr pro '${req.user.username}'`);
    return res.json({ ok: true });
  } catch (err) {
    console.error("POST /push/unsubscribe:", err);
    return res.status(500).json({ error: "Chyba při rušení push odběru." });
  }
});

initDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server běží na portu ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Nepodařilo se inicializovat databázi:", err);
    process.exit(1);
  });

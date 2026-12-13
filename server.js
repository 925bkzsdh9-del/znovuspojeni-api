const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const webpush = require("web-push");

const app = express();
const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL || "";
const JWT_SECRET = process.env.JWT_SECRET || "znovuspojeni_dev_secret_change_me";
const ADMIN_USERNAME = String(process.env.ADMIN_USERNAME || "").trim().toLowerCase();
const VAPID_PUBLIC_KEY = String(process.env.VAPID_PUBLIC_KEY || "").trim();
const VAPID_PRIVATE_KEY = String(process.env.VAPID_PRIVATE_KEY || "").trim();
const VAPID_SUBJECT = String(process.env.VAPID_SUBJECT || "mailto:admin@znovuspojeni.cz").trim();

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
} else {
  console.warn("VAPID_PUBLIC_KEY nebo VAPID_PRIVATE_KEY není nastaveno – Web Push je neaktivní.");
}

if (!DATABASE_URL) {
  console.error("Chybí proměnná prostředí DATABASE_URL.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: false },
});

app.use(cors());
app.use(express.json({ limit: "1mb" }));

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      is_admin BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    CREATE TABLE IF NOT EXISTS posts (
      id SERIAL PRIMARY KEY,
      author_username TEXT NOT NULL,
      city TEXT NOT NULL,
      place TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_time TEXT NOT NULL,
      person_desc TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS replies (
      id SERIAL PRIMARY KEY,
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_username TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS direct_messages (
      id SERIAL PRIMARY KEY,
      sender_username TEXT NOT NULL,
      recipient_username TEXT NOT NULL,
      text TEXT NOT NULL,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE direct_messages
      ADD COLUMN IF NOT EXISTS sender_username TEXT,
      ADD COLUMN IF NOT EXISTS recipient_username TEXT,
      ADD COLUMN IF NOT EXISTS text TEXT,
      ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    CREATE INDEX IF NOT EXISTS idx_dm_recipient_read ON direct_messages (recipient_username, is_read);
    CREATE INDEX IF NOT EXISTS idx_dm_pair ON direct_messages (sender_username, recipient_username);

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_username ON push_subscriptions (username);
  `);
}

function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || "");
  const parts = header.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
    return res.status(401).json({ error: "Chybí přihlašovací token." });
  }
  try {
    const payload = jwt.verify(parts[1], JWT_SECRET);
    const username = String(payload.username || "").trim().toLowerCase();
    if (!username) {
      return res.status(401).json({ error: "Neplatný token." });
    }
    req.user = {
      username,
      isAdmin: Boolean(payload.isAdmin) || (ADMIN_USERNAME && username === ADMIN_USERNAME),
    };
    return next();
  } catch {
    return res.status(401).json({ error: "Platnost přihlášení vypršela nebo je token neplatný." });
  }
}

async function sendPushToUser(targetUsername, payload) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.warn("sendPushToUser: chybí VAPID klíče na serveru.");
    return;
  }

  const user = String(targetUsername || "").trim().toLowerCase();
  if (!user) return;

  try {
    const { rows } = await pool.query(
      "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE username = $1",
      [user]
    );

    console.log(`sendPushToUser: pro uživatele '${user}' nalezeno odběrů: ${rows.length}`);
    if (!rows.length) return;

    const bodyStr = JSON.stringify(payload);

    await Promise.all(
      rows.map(async (row) => {
        const subscription = {
          endpoint: row.endpoint,
          keys: {
            p256dh: row.p256dh,
            auth: row.auth,
          },
        };

        try {
          await webpush.sendNotification(subscription, bodyStr);
          console.log(`sendPushToUser: push odeslán (sub id=${row.id}) pro '${user}'`);
        } catch (err) {
          const statusCode = err && err.statusCode;
          console.error(
            `sendPushToUser: selhalo odeslání pro '${user}' (sub id=${row.id}, status=${statusCode}):`,
            err && err.message ? err.message : err
          );
          if (statusCode === 403 || statusCode === 404 || statusCode === 410) {
            await pool
              .query("DELETE FROM push_subscriptions WHERE id = $1", [row.id])
              .catch(() => {});
          }
        }
      })
    );
  } catch (err) {
    console.error("sendPushToUser DB error:", err);
  }
}

async function getConversationsForUser(me) {
  const { rows } = await pool.query(
    `WITH partners AS (
       SELECT DISTINCT CASE
         WHEN sender_username = $1 THEN recipient_username
         ELSE sender_username
       END AS username
       FROM direct_messages
       WHERE sender_username = $1 OR recipient_username = $1
     )
     SELECT
       p.username,
       COUNT(dm.id)::int AS message_count,
       COUNT(dm.id) FILTER (WHERE dm.sender_username = p.username AND dm.recipient_username = $1)::int AS received_count,
       COUNT(dm.id) FILTER (WHERE dm.sender_username = p.username AND dm.recipient_username = $1 AND dm.is_read = FALSE)::int AS unread_count,
       MAX(dm.id)::int AS last_message_id
     FROM partners p
     LEFT JOIN direct_messages dm
       ON (dm.sender_username = $1 AND dm.recipient_username = p.username)
       OR (dm.sender_username = p.username AND dm.recipient_username = $1)
     WHERE p.username <> $1
     GROUP BY p.username
     ORDER BY unread_count DESC, last_message_id DESC NULLS LAST, p.username ASC`,
    [me]
  );

  return rows.map((r) => ({
    username: r.username,
    messageCount: Number(r.message_count || 0),
    receivedCount: Number(r.received_count || 0),
    unreadCount: Number(r.unread_count || 0),
    unread_count: Number(r.unread_count || 0),
    last_message_id: r.last_message_id ? Number(r.last_message_id) : null,
  }));
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ ok: false });
  }
});

// --- AUTH ---
app.post("/auth/register", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!username || username.length < 2) {
      return res.status(400).json({ error: "Uživatelské jméno musí mít alespoň 2 znaky." });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Heslo musí mít alespoň 6 znaků." });
    }

    const existing = await pool.query("SELECT id FROM users WHERE username = $1", [username]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "Toto uživatelské jméno už existuje." });
    }

    const isAdmin = Boolean(ADMIN_USERNAME && username === ADMIN_USERNAME);
    const passwordHash = await bcrypt.hash(password, 10);

    await pool.query(
      "INSERT INTO users (username, password_hash, is_admin) VALUES ($1, $2, $3)",
      [username, passwordHash, isAdmin]
    );

    const token = jwt.sign({ username, isAdmin }, JWT_SECRET, { expiresIn: "30d" });
    return res.status(201).json({ token, username, isAdmin });
  } catch (err) {
    console.error("POST /auth/register error:", err);
    return res.status(500).json({ error: "Nepodařilo se vytvořit účet." });
  }
});

app.post("/auth/login", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!username || !password) {
      return res.status(400).json({ error: "Vyplň uživatelské jméno a heslo." });
    }

    const { rows } = await pool.query(
      "SELECT id, username, password_hash, is_admin FROM users WHERE username = $1",
      [username]
    );

    if (!rows.length) {
      return res.status(401).json({ error: "Neplatné přihlašovací údaje." });
    }

    const user = rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: "Neplatné přihlašovací údaje." });
    }

    const isAdmin = Boolean(user.is_admin) || (ADMIN_USERNAME && username === ADMIN_USERNAME);
    const token = jwt.sign({ username: user.username, isAdmin }, JWT_SECRET, { expiresIn: "30d" });
    return res.json({ token, username: user.username, isAdmin });
  } catch (err) {
    console.error("POST /auth/login error:", err);
    return res.status(500).json({ error: "Přihlášení selhalo." });
  }
});

// --- POSTS & REPLIES ---
app.get("/posts", requireAuth, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT id, author_username, city, place, event_date, event_time, person_desc, message, created_at FROM posts ORDER BY id DESC"
    );
    return res.json({ posts: rows });
  } catch (err) {
    console.error("GET /posts error:", err);
    return res.status(500).json({ error: "Nepodařilo se načíst vzkazy." });
  }
});

app.post("/posts", requireAuth, async (req, res) => {
  try {
    const city = String(req.body?.city || "").trim();
    const place = String(req.body?.place || "").trim();
    const eventDate = String(req.body?.event_date || "").trim();
    const eventTime = String(req.body?.event_time || "").trim();
    const personDesc = String(req.body?.person_desc || "").trim();
    const message = String(req.body?.message || "").trim();

    if (!city || !place || !eventDate || !eventTime || !personDesc || !message) {
      return res.status(400).json({ error: "Vyplň všechna pole vzkazu." });
    }

    const { rows } = await pool.query(
      `INSERT INTO posts (author_username, city, place, event_date, event_time, person_desc, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, author_username, city, place, event_date, event_time, person_desc, message, created_at`,
      [req.user.username, city, place, eventDate, eventTime, personDesc, message]
    );
    return res.status(201).json({ post: rows[0] });
  } catch (err) {
    console.error("POST /posts error:", err);
    return res.status(500).json({ error: "Nepodařilo se zveřejnit vzkaz." });
  }
});

app.delete("/posts/:id", requireAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }

    const { rows } = await pool.query("SELECT id, author_username FROM posts WHERE id = $1", [postId]);
    if (!rows.length) {
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }

    const post = rows[0];
    if (String(post.author_username).toLowerCase() !== req.user.username && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tento vzkaz." });
    }

    await pool.query("DELETE FROM posts WHERE id = $1", [postId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /posts/:id error:", err);
    return res.status(500).json({ error: "Nepodařilo se smazat vzkaz." });
  }
});

app.get("/posts/:id/replies", requireAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }

    const { rows } = await pool.query(
      "SELECT id, post_id, author_username, text, created_at FROM replies WHERE post_id = $1 ORDER BY id ASC",
      [postId]
    );
    return res.json({ replies: rows });
  } catch (err) {
    console.error("GET /posts/:id/replies error:", err);
    return res.status(500).json({ error: "Nepodařilo se načíst reakce." });
  }
});

app.post("/posts/:id/replies", requireAuth, async (req, res) => {
  try {
    const postId = Number(req.params.id);
    const text = String(req.body?.text || "").trim();

    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: "Neplatné ID vzkazu." });
    }
    if (!text) {
      return res.status(400).json({ error: "Text reakce nesmí být prázdný." });
    }

    const postRes = await pool.query(
      "SELECT id, author_username, city, place FROM posts WHERE id = $1",
      [postId]
    );
    if (!postRes.rows.length) {
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }

    const post = postRes.rows[0];
    const { rows } = await pool.query(
      `INSERT INTO replies (post_id, author_username, text)
       VALUES ($1, $2, $3)
       RETURNING id, post_id, author_username, text, created_at`,
      [postId, req.user.username, text]
    );

    const postAuthorLower = String(post.author_username || "").trim().toLowerCase();
    const replyAuthorLower = String(req.user.username || "").trim().toLowerCase();
    if (postAuthorLower && replyAuthorLower && postAuthorLower !== replyAuthorLower) {
      await sendPushToUser(postAuthorLower, {
        title: "ZnovuSpojení – Nová reakce",
        body: `Nová reakce od ${replyAuthorLower} u vzkazu (${post.city} · ${post.place}).`,
        url: "./#mine",
      });
    }

    return res.status(201).json({ reply: rows[0] });
  } catch (err) {
    console.error("POST /posts/:id/replies error:", err);
    return res.status(500).json({ error: "Nepodařilo se odeslat reakci." });
  }
});

app.delete("/replies/:id", requireAuth, async (req, res) => {
  try {
    const replyId = Number(req.params.id);
    if (!Number.isInteger(replyId) || replyId <= 0) {
      return res.status(400).json({ error: "Neplatné ID reakce." });
    }

    const { rows } = await pool.query("SELECT id, author_username FROM replies WHERE id = $1", [replyId]);
    if (!rows.length) {
      return res.status(404).json({ error: "Reakce nebyla nalezena." });
    }

    const reply = rows[0];
    if (String(reply.author_username).toLowerCase() !== req.user.username && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tuto reakci." });
    }

    await pool.query("DELETE FROM replies WHERE id = $1", [replyId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /replies/:id error:", err);
    return res.status(500).json({ error: "Nepodařilo se smazat reakci." });
  }
});

// --- DIRECT MESSAGES ---
app.get("/dm/conversations", requireAuth, async (req, res) => {
  try {
    const conversations = await getConversationsForUser(req.user.username);
    return res.json({ conversations });
  } catch (err) {
    console.error("GET /dm/conversations error:", err);
    return res.status(500).json({ error: "Nepodařilo se načíst přehled zpráv." });
  }
});

app.get("/dm/inbox", requireAuth, async (req, res) => {
  try {
    const conversations = await getConversationsForUser(req.user.username);
    return res.json({ conversations });
  } catch (err) {
    console.error("GET /dm/inbox error:", err);
    return res.status(500).json({ error: "Nepodařilo se načíst přehled zpráv." });
  }
});

app.delete("/dm/message/:id", requireAuth, async (req, res) => {
  try {
    const msgId = Number(req.params.id);
    if (!Number.isInteger(msgId) || msgId <= 0) {
      return res.status(400).json({ error: "Neplatné ID zprávy." });
    }

    const { rows } = await pool.query(
      "SELECT id, sender_username, recipient_username FROM direct_messages WHERE id = $1",
      [msgId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: "Zpráva nebyla nalezena." });
    }

    const msg = rows[0];
    const isParticipant =
      String(msg.sender_username).toLowerCase() === req.user.username ||
      String(msg.recipient_username).toLowerCase() === req.user.username;
    if (!isParticipant && !req.user.isAdmin) {
      return res.status(403).json({ error: "Nemáš oprávnění smazat tuto zprávu." });
    }

    await pool.query("DELETE FROM direct_messages WHERE id = $1", [msgId]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /dm/message/:id error:", err);
    return res.status(500).json({ error: "Nepodařilo se smazat zprávu." });
  }
});

app.delete("/dm/conversation/:partner", requireAuth, async (req, res) => {
  try {
    const me = req.user.username;
    const partner = String(req.params.partner || "").trim().toLowerCase();
    if (!partner) {
      return res.status(400).json({ error: "Chybí uživatelské jméno." });
    }

    await pool.query(
      `DELETE FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)`,
      [me, partner]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /dm/conversation/:partner error:", err);
    return res.status(500).json({ error: "Nepodařilo se smazat konverzaci." });
  }
});

app.get("/dm/:partner", requireAuth, async (req, res) => {
  try {
    const me = req.user.username;
    const partner = String(req.params.partner || "").trim().toLowerCase();
    if (!partner) {
      return res.status(400).json({ error: "Chybí uživatelské jméno příjemce." });
    }

    await pool.query(
      "UPDATE direct_messages SET is_read = TRUE WHERE sender_username = $1 AND recipient_username = $2 AND is_read = FALSE",
      [partner, me]
    );

    const { rows } = await pool.query(
      `SELECT id, sender_username, recipient_username, text, is_read, created_at
       FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)
       ORDER BY id ASC`,
      [me, partner]
    );
    return res.json({ messages: rows });
  } catch (err) {
    console.error("GET /dm/:partner error:", err);
    return res.status(500).json({ error: "Nepodařilo se načíst konverzaci." });
  }
});

app.post("/dm/:recipient", requireAuth, async (req, res) => {
  try {
    const senderLower = req.user.username;
    const recipientLower = String(req.params.recipient || "").trim().toLowerCase();
    const text = String(req.body?.text || "").trim();

    if (!recipientLower) {
      return res.status(400).json({ error: "Zadej uživatelské jméno příjemce." });
    }
    if (!text) {
      return res.status(400).json({ error: "Zpráva nesmí být prázdná." });
    }

    const userCheck = await pool.query("SELECT username FROM users WHERE username = $1", [recipientLower]);
    if (!userCheck.rows.length) {
      return res.status(404).json({ error: "Uživatel s tímto jménem neexistuje." });
    }

    const { rows } = await pool.query(
      `INSERT INTO direct_messages (sender_username, recipient_username, text, is_read)
       VALUES ($1, $2, $3, FALSE)
       RETURNING id, sender_username, recipient_username, text, is_read, created_at`,
      [senderLower, recipientLower, text]
    );

    if (recipientLower !== senderLower) {
      await sendPushToUser(recipientLower, {
        title: "ZnovuSpojení – Nová zpráva",
        body: `Nová soukromá zpráva od uživatele ${senderLower}.`,
        url: "./#dm",
      });
    }

    return res.status(201).json({ message: rows[0] });
  } catch (err) {
    console.error("POST /dm/:recipient error:", err);
    return res.status(500).json({ error: "Nepodařilo se odeslat zprávu." });
  }
});

app.delete("/dm/:partner", requireAuth, async (req, res) => {
  try {
    const me = req.user.username;
    const partner = String(req.params.partner || "").trim().toLowerCase();
    if (!partner) {
      return res.status(400).json({ error: "Chybí uživatelské jméno." });
    }

    await pool.query(
      `DELETE FROM direct_messages
       WHERE (sender_username = $1 AND recipient_username = $2)
          OR (sender_username = $2 AND recipient_username = $1)`,
      [me, partner]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /dm/:partner error:", err);
    return res.status(500).json({ error: "Nepodařilo se smazat konverzaci." });
  }
});

// --- WEB PUSH SUBSCRIPTIONS ---
app.post("/push/subscribe", requireAuth, async (req, res) => {
  try {
    const username = req.user.username;
    const sub = req.body?.subscription;
    const endpoint = String(sub?.endpoint || "").trim();
    const p256dh = String(sub?.keys?.p256dh || "").trim();
    const auth = String(sub?.keys?.auth || "").trim();

    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({ error: "Neplatný push odběr." });
    }

    await pool.query(
      `INSERT INTO push_subscriptions (username, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE
         SET username = EXCLUDED.username,
             p256dh = EXCLUDED.p256dh,
             auth = EXCLUDED.auth,
             created_at = NOW()`,
      [username, endpoint, p256dh, auth]
    );

    console.log(`POST /push/subscribe: uložen odběr pro '${username}'`);
    return res.json({ ok: true });
  } catch (err) {
    console.error("POST /push/subscribe error:", err);
    return res.status(500).json({ error: "Nepodařilo se uložit push odběr." });
  }
});

app.post("/push/unsubscribe", requireAuth, async (req, res) => {
  try {
    const username = req.user.username;
    const endpoint = String(req.body?.endpoint || "").trim();

    if (endpoint) {
      await pool.query(
        "DELETE FROM push_subscriptions WHERE username = $1 AND endpoint = $2",
        [username, endpoint]
      );
    } else {
      await pool.query("DELETE FROM push_subscriptions WHERE username = $1", [username]);
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("POST /push/unsubscribe error:", err);
    return res.status(500).json({ error: "Nepodařilo se zrušit push odběr." });
  }
});

initDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`ZnovuSpojení API běží na portu ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Chyba při inicializaci databáze:", err);
    process.exit(1);
  });

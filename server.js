import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import pg from "pg";

const { Pool } = pg;
const app = express();
const port = process.env.PORT || 3000;

const AUTH_SECRET =
  process.env.AUTH_SECRET ||
  crypto.createHash("sha256").update(process.env.DATABASE_URL || "dev-secret-change-me").digest("hex");

const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const MAIL_FROM = process.env.MAIL_FROM || "ZnovuSpojení <onboarding@resend.dev>";

const CODE_TTL_MINUTES = 10;
const MAX_CODE_ATTEMPTS = 5;

const LIMITS = {
  maxPostsPerDay: 5,
  maxInitialRepliesPerDay: 10,
  maxUnlockedMessagesPerDay: 60,
  maxEncounterChars: 500,
  maxInitialReplyChars: 300,
  maxMessageChars: 600
};

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

app.use(cors());
app.use(express.json());

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeEmail(raw) {
  return String(raw || "").trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function signSessionToken(email) {
  const payload = Buffer.from(
    JSON.stringify({
      email,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 30
    })
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(payload)
    .digest("base64url");

  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", AUTH_SECRET)
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed?.email || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return normalizeEmail(parsed.email);
  } catch {
    return null;
  }
}

function getAuthenticatedEmail(req) {
  const authHeader = String(req.header("Authorization") || "");
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  return verifySessionToken(token);
}

function requireAuth(req, res, next) {
  const email = getAuthenticatedEmail(req);
  if (!email) {
    return res.status(401).json({ error: "Nejdříve se přihlas a ověř kód z e-mailu." });
  }
  req.userEmail = email;
  next();
}

async function sendOtpEmail(toEmail, code) {
  if (!RESEND_API_KEY) {
    console.log(`[DEV OTP] Kód pro ${toEmail}: ${code} (platí ${CODE_TTL_MINUTES} min)`);
    return;
  }

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: MAIL_FROM,
      to: [toEmail],
      subject: `Tvůj ověřovací kód pro ZnovuSpojení: ${code}`,
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">
          <h2>Přihlášení do ZnovuSpojení</h2>
          <p>Tvůj jednorázový ověřovací kód je:</p>
          <p style="font-size: 28px; font-weight: 700; letter-spacing: 6px; margin: 16px 0;">${code}</p>
          <p>Kód je platný ${CODE_TTL_MINUTES} minut. Pokud jsi o něj nežádal/a, tento e-mail ignoruj.</p>
        </div>
      `
    })
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`Chyba při odesílání e-mailu (${resp.status}): ${errText}`);
  }
}

function formatMessage(m, viewerUserId) {
  const isMine = String(m.sender_id || "") === String(viewerUserId || "");
  return {
    id: m.id,
    isMine,
    senderLabel: isMine ? "Ty" : "Druhá strana",
    body: m.body,
    createdAt: m.created_at
  };
}

async function ensureUsageRow(client, userId, date = todayISO()) {
  await client.query(
    `INSERT INTO daily_usage (usage_date, user_id)
     VALUES ($1, $2)
     ON CONFLICT (usage_date, user_id) DO NOTHING`,
    [date, userId]
  );
  const res = await client.query(
    `SELECT posts_count, initial_replies_count, unlocked_messages_count
     FROM daily_usage
     WHERE usage_date = $1 AND user_id = $2`,
    [date, userId]
  );
  const row = res.rows[0];
  return {
    posts: row.posts_count,
    initialReplies: row.initial_replies_count,
    unlockedMessages: row.unlocked_messages_count
  };
}

function mapEncounterRow(r) {
  return {
    id: r.id,
    authorId: r.author_id,
    city: r.city,
    locationLabel: r.location_label,
    encounterDate: r.encounter_date instanceof Date
      ? r.encounter_date.toISOString().slice(0, 10)
      : String(r.encounter_date).slice(0, 10),
    timeWindow: r.time_window,
    personDescription: r.person_description,
    message: r.message,
    status: r.status,
    createdAt: r.created_at
  };
}

async function getThreadsForUser(client, userId) {
  const tRes = await client.query(
    `SELECT id, encounter_id, author_id, respondent_id, status, created_at
     FROM threads
     WHERE author_id = $1 OR respondent_id = $1
     ORDER BY created_at DESC`,
    [userId]
  );
  if (!tRes.rows.length) return [];

  const threadIds = tRes.rows.map((t) => t.id);
  const mRes = await client.query(
    `SELECT id, thread_id, sender_id, body, created_at
     FROM messages
     WHERE thread_id = ANY($1::text[])
     ORDER BY created_at ASC`,
    [threadIds]
  );

  const byThread = new Map();
  for (const m of mRes.rows) {
    if (!byThread.has(m.thread_id)) byThread.set(m.thread_id, []);
    byThread.get(m.thread_id).push(formatMessage(m, userId));
  }

  return tRes.rows.map((t) => ({
    id: t.id,
    encounterId: t.encounter_id,
    role: t.author_id === userId ? "author" : "respondent",
    status: t.status,
    createdAt: t.created_at,
    messages: byThread.get(t.id) || []
  }));
}

app.post("/api/auth/request-code", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: "Zadej platnou e-mailovou adresu." });
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = sha256(`${email}:${code}`);
  const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);

  const client = await pool.connect();
  try {
    await client.query(
      `INSERT INTO auth_codes (email, code_hash, expires_at, attempts, updated_at)
       VALUES ($1, $2, $3, 0, NOW())
       ON CONFLICT (email) DO UPDATE
       SET code_hash = EXCLUDED.code_hash,
           expires_at = EXCLUDED.expires_at,
           attempts = 0,
           updated_at = NOW()`,
      [email, codeHash, expiresAt]
    );

    await sendOtpEmail(email, code);

    res.json({
      ok: true,
      message: `Ověřovací kód byl odeslán na ${email} (platí ${CODE_TTL_MINUTES} minut).`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se odeslat ověřovací kód." });
  } finally {
    client.release();
  }
});

app.post("/api/auth/verify-code", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || "").trim();

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Zadej platný e-mail a 6místný kód." });
  }

  const client = await pool.connect();
  try {
    const rowRes = await client.query(
      `SELECT email, code_hash, expires_at, attempts FROM auth_codes WHERE email = $1`,
      [email]
    );
    if (!rowRes.rows.length) {
      return res.status(400).json({ error: "Kód nebyl nalezen. Požádej o nový kód." });
    }

    const record = rowRes.rows[0];
    if (new Date(record.expires_at).getTime() < Date.now()) {
      await client.query(`DELETE FROM auth_codes WHERE email = $1`, [email]);
      return res.status(400).json({ error: "Platnost kódu vypršela. Požádej o nový." });
    }

    if (record.attempts >= MAX_CODE_ATTEMPTS) {
      await client.query(`DELETE FROM auth_codes WHERE email = $1`, [email]);
      return res.status(429).json({ error: "Příliš mnoho chybných pokusů. Požádej o nový kód." });
    }

    const expectedHash = sha256(`${email}:${code}`);
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(record.code_hash),
      Buffer.from(expectedHash)
    );

    if (!isMatch) {
      await client.query(
        `UPDATE auth_codes SET attempts = attempts + 1 WHERE email = $1`,
        [email]
      );
      return res.status(400).json({ error: "Nesprávný ověřovací kód." });
    }

    await client.query(`DELETE FROM auth_codes WHERE email = $1`, [email]);

    const token = signSessionToken(email);
    res.json({
      ok: true,
      token,
      email
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se ověřit kód." });
  } finally {
    client.release();
  }
});

app.get("/api/bootstrap", async (req, res) => {
  const userEmail = getAuthenticatedEmail(req);
  const client = await pool.connect();
  try {
    const encRes = await client.query(
      `SELECT * FROM encounters WHERE status = 'active' ORDER BY created_at DESC LIMIT 100`
    );

    if (!userEmail) {
      return res.json({
        authenticated: false,
        userId: null,
        encounters: encRes.rows.map(mapEncounterRow),
        threads: [],
        usage: { posts: 0, initialReplies: 0, unlockedMessages: 0 }
      });
    }

    const threads = await getThreadsForUser(client, userEmail);
    const usage = await ensureUsageRow(client, userEmail);

    res.json({
      authenticated: true,
      userId: userEmail,
      encounters: encRes.rows.map(mapEncounterRow),
      threads,
      usage
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se načíst data z databáze." });
  } finally {
    client.release();
  }
});

app.post("/api/encounters", requireAuth, async (req, res) => {
  const userId = req.userEmail;
  const { city, locationLabel, encounterDate, timeWindow, personDescription, message } = req.body || {};

  if (!city || !locationLabel || !encounterDate || !timeWindow || !personDescription || !message) {
    return res.status(400).json({ error: "Vyplň všechna povinná pole." });
  }
  if (String(message).length > LIMITS.maxEncounterChars) {
    return res.status(400).json({ error: `Vzkaz může mít nejvýše ${LIMITS.maxEncounterChars} znaků.` });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const usage = await ensureUsageRow(client, userId);
    if (usage.posts >= LIMITS.maxPostsPerDay) {
      await client.query("ROLLBACK");
      return res.status(429).json({ error: `Dosáhl/a jsi denního limitu ${LIMITS.maxPostsPerDay} vzkazů.` });
    }

    const id = `enc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const ins = await client.query(
      `INSERT INTO encounters (id, author_id, city, location_label, encounter_date, time_window, person_description, situation_note, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '', $8)
       RETURNING *`,
      [
        id,
        userId,
        String(city).trim(),
        String(locationLabel).trim(),
        String(encounterDate).slice(0, 10),
        String(timeWindow).trim(),
        String(personDescription).trim(),
        String(message).trim()
      ]
    );

    const updUsage = await client.query(
      `UPDATE daily_usage
       SET posts_count = posts_count + 1
       WHERE usage_date = $1 AND user_id = $2
       RETURNING posts_count, initial_replies_count, unlocked_messages_count`,
      [todayISO(), userId]
    );

    await client.query("COMMIT");
    const u = updUsage.rows[0];
    res.status(201).json({
      encounter: mapEncounterRow(ins.rows[0]),
      usage: {
        posts: u.posts_count,
        initialReplies: u.initial_replies_count,
        unlockedMessages: u.unlocked_messages_count
      }
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se uložit vzkaz." });
  } finally {
    client.release();
  }
});

app.delete("/api/encounters/:id", requireAuth, async (req, res) => {
  const userId = req.userEmail;
  const encounterId = String(req.params.id || "");

  const client = await pool.connect();
  try {
    const encRes = await client.query(
      `SELECT id, author_id FROM encounters WHERE id = $1 AND status = 'active'`,
      [encounterId]
    );
    if (!encRes.rows.length) {
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }
    if (encRes.rows[0].author_id !== userId) {
      return res.status(403).json({ error: "Můžeš smazat jen svůj vlastní vzkaz." });
    }

    await client.query(
      `UPDATE encounters SET status = 'deleted' WHERE id = $1`,
      [encounterId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se smazat vzkaz." });
  } finally {
    client.release();
  }
});

app.post("/api/encounters/:id/threads", requireAuth, async (req, res) => {
  const userId = req.userEmail;
  const encounterId = String(req.params.id || "");
  const text = String(req.body?.message || "").trim();

  if (!text) {
    return res.status(400).json({ error: "Napiš úvodní zprávu." });
  }
  if (text.length > LIMITS.maxInitialReplyChars) {
    return res.status(400).json({ error: `Úvodní zpráva může mít nejvýše ${LIMITS.maxInitialReplyChars} znaků.` });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const encRes = await client.query(`SELECT id, author_id FROM encounters WHERE id = $1`, [encounterId]);
    if (!encRes.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Vzkaz nebyl nalezen." });
    }
    const authorId = encRes.rows[0].author_id;
    if (authorId === userId) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Nelze reagovat na vlastní vzkaz." });
    }

    const usage = await ensureUsageRow(client, userId);
    if (usage.initialReplies >= LIMITS.maxInitialRepliesPerDay) {
      await client.query("ROLLBACK");
      return res.status(429).json({ error: `Dosáhl/a jsi denního limitu ${LIMITS.maxInitialRepliesPerDay} úvodních reakcí.` });
    }

    const threadId = `thr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const tIns = await client.query(
      `INSERT INTO threads (id, encounter_id, author_id, respondent_id, status)
       VALUES ($1, $2, $3, $4, 'pending_first_reply')
       RETURNING *`,
      [threadId, encounterId, authorId, userId]
    );

    const mIns = await client.query(
      `INSERT INTO messages (id, thread_id, sender_id, body)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [msgId, threadId, userId, text]
    );

    const updUsage = await client.query(
      `UPDATE daily_usage
       SET initial_replies_count = initial_replies_count + 1
       WHERE usage_date = $1 AND user_id = $2
       RETURNING posts_count, initial_replies_count, unlocked_messages_count`,
      [todayISO(), userId]
    );

    await client.query("COMMIT");
    const u = updUsage.rows[0];
    res.status(201).json({
      thread: {
        id: tIns.rows[0].id,
        encounterId: tIns.rows[0].encounter_id,
        role: "respondent",
        status: tIns.rows[0].status,
        createdAt: tIns.rows[0].created_at,
        messages: [formatMessage(mIns.rows[0], userId)]
      },
      usage: {
        posts: u.posts_count,
        initialReplies: u.initial_replies_count,
        unlockedMessages: u.unlocked_messages_count
      }
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se vytvořit konverzaci." });
  } finally {
    client.release();
  }
});

app.post("/api/threads/:id/messages", requireAuth, async (req, res) => {
  const userId = req.userEmail;
  const threadId = String(req.params.id || "");
  const body = String(req.body?.body || "").trim();

  if (!body) {
    return res.status(400).json({ error: "Zpráva nesmí být prázdná." });
  }
  if (body.length > LIMITS.maxMessageChars) {
    return res.status(400).json({ error: `Zpráva může mít nejvýše ${LIMITS.maxMessageChars} znaků.` });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const tRes = await client.query(`SELECT * FROM threads WHERE id = $1`, [threadId]);
    if (!tRes.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Konverzace nebyla nalezena." });
    }
    const thread = tRes.rows[0];
    const isAuthor = thread.author_id === userId;
    const isRespondent = thread.respondent_id === userId;

    if (!isAuthor && !isRespondent) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Nemáš přístup do této konverzace." });
    }

    if (thread.status === "pending_first_reply" && !isAuthor) {
      await client.query("ROLLBACK");
      return res.status(403).json({ error: "Čeká se na první odpověď autora vzkazu." });
    }

    const usage = await ensureUsageRow(client, userId);
    if (usage.unlockedMessages >= LIMITS.maxUnlockedMessagesPerDay) {
      await client.query("ROLLBACK");
      return res.status(429).json({ error: `Dosáhl/a jsi denního limitu ${LIMITS.maxUnlockedMessagesPerDay} zpráv.` });
    }

    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await client.query(
      `INSERT INTO messages (id, thread_id, sender_id, body)
       VALUES ($1, $2, $3, $4)`,
      [msgId, threadId, userId, body]
    );

    let nextStatus = thread.status;
    if (thread.status === "pending_first_reply" && isAuthor) {
      nextStatus = "unlocked";
      await client.query(`UPDATE threads SET status = 'unlocked' WHERE id = $1`, [threadId]);
    }

    const updUsage = await client.query(
      `UPDATE daily_usage
       SET unlocked_messages_count = unlocked_messages_count + 1
       WHERE usage_date = $1 AND user_id = $2
       RETURNING posts_count, initial_replies_count, unlocked_messages_count`,
      [todayISO(), userId]
    );

    const msgsRes = await client.query(
      `SELECT id, thread_id, sender_id, body, created_at FROM messages WHERE thread_id = $1 ORDER BY created_at ASC`,
      [threadId]
    );

    await client.query("COMMIT");
    const u = updUsage.rows[0];
    res.status(201).json({
      thread: {
        id: thread.id,
        encounterId: thread.encounter_id,
        role: isAuthor ? "author" : "respondent",
        status: nextStatus,
        createdAt: thread.created_at,
        messages: msgsRes.rows.map((m) => formatMessage(m, userId))
      },
      usage: {
        posts: u.posts_count,
        initialReplies: u.initial_replies_count,
        unlockedMessages: u.unlocked_messages_count
      }
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se odeslat zprávu." });
  } finally {
    client.release();
  }
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

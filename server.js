import express from "express";
import cors from "cors";
import pg from "pg";

const { Pool } = pg;
const app = express();
const port = process.env.PORT || 3000;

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

function getUserId(req) {
  const raw = String(req.header("X-User-Id") || "user_demo_1").trim();
  return raw.slice(0, 80) || "user_demo_1";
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

app.get("/api/bootstrap", async (req, res) => {
  const userId = getUserId(req);
  const client = await pool.connect();
  try {
    const encRes = await client.query(
      `SELECT * FROM encounters WHERE status = 'active' ORDER BY created_at DESC LIMIT 100`
    );
    const threads = await getThreadsForUser(client, userId);
    const usage = await ensureUsageRow(client, userId);
    res.json({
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

app.post("/api/encounters", async (req, res) => {
  const userId = getUserId(req);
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

app.delete("/api/encounters/:id", async (req, res) => {
  const userId = getUserId(req);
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

app.post("/api/encounters/:id/threads", async (req, res) => {
  const userId = getUserId(req);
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

app.post("/api/threads/:id/messages", async (req, res) => {
  const userId = getUserId(req);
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

app.delete("/api/messages", async (_req, res) => {
  const client = await pool.connect();
  try {
    const delRes = await client.query(`DELETE FROM messages`);
    res.json({ ok: true, deletedCount: delRes.rowCount || 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Nepodařilo se smazat všechny zprávy." });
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

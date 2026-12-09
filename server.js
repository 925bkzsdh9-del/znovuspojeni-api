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
    byThread.get(m.thread_id).push({
      id: m.id,
      senderId: m.sender_id,
      body: m.body,
      createdAt: m.created_at
    });
  }

  return tRes.rows.map((t) => ({
    id: t.id,
    encounterId: t.encounter_id,
    authorId: t.author_id,
    respondentId: t.respondent_id,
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
    return res.status

const webpush = require("web-push");

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:admin@znovuspojeni.cz";

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

async function initPushTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_push_subscriptions_username
      ON push_subscriptions (username);
  `);
}

function registerPushRoutes(app, pool, requireAuth) {
  app.post("/push/subscribe", requireAuth, async (req, res) => {
    try {
      const username = String(req.user.username || "").trim().toLowerCase();
      const sub = req.body && req.body.subscription;
      const endpoint = sub && String(sub.endpoint || "").trim();
      const p256dh = sub && sub.keys && String(sub.keys.p256dh || "").trim();
      const auth = sub && sub.keys && String(sub.keys.auth || "").trim();

      if (!username || !endpoint || !p256dh || !auth) {
        return res.status(400).json({ error: "Neplatný push odběr." });
      }

      await pool.query(
        `
        INSERT INTO push_subscriptions (username, endpoint, p256dh, auth)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (endpoint) DO UPDATE
          SET username = EXCLUDED.username,
              p256dh = EXCLUDED.p256dh,
              auth = EXCLUDED.auth,
              created_at = NOW()
        `,
        [username, endpoint, p256dh, auth]
      );

      return res.json({ ok: true });
    } catch (err) {
      console.error("POST /push/subscribe error:", err);
      return res.status(500).json({ error: "Nepodařilo se uložit push odběr." });
    }
  });

  app.post("/push/unsubscribe", requireAuth, async (req, res) => {
    try {
      const username = String(req.user.username || "").trim().toLowerCase();
      const endpoint = req.body && String(req.body.endpoint || "").trim();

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
}

async function sendPushToUser(pool, targetUsername, payload) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;
  const user = String(targetUsername || "").trim().toLowerCase();
  if (!user) return;

  const { rows } = await pool.query(
    "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE username = $1",
    [user]
  );
  if (!rows.length) return;

  const bodyStr = JSON.stringify(payload);

  await Promise.all(
    rows.map(async (row) => {
      const pushSub = {
        endpoint: row.endpoint,
        keys: {
          p256dh: row.p256dh,
          auth: row.auth,
        },
      };
      try {
        await webpush.sendNotification(pushSub, bodyStr);
      } catch (err) {
        const statusCode = err && err.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [row.id]).catch(() => {});
        }
      }
    })
  );
}

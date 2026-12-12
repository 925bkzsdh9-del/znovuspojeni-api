<!DOCTYPE html>
<html lang="cs">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ZnovuSpojení</title>
  <style>
    :root {
      --bg: #060a13;
      --card: rgba(15, 23, 42, 0.9);
      --card-inner: rgba(11, 18, 34, 0.86);
      --border: rgba(148, 163, 184, 0.18);
      --border-strong: rgba(148, 163, 184, 0.3);
      --text: #f8fafc;
      --muted: #94a3b8;
      --primary: #3b82f6;
      --primary-grad: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
      --danger: #ef4444;
      --danger-bg: rgba(239, 68, 68, 0.18);
      --ok: #4ade80;
      --err: #fca5a5;
      --shadow: 0 16px 36px rgba(2, 6, 23, 0.65);
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background-color: var(--bg);
      background-image:
        linear-gradient(180deg, rgba(6, 10, 19, 0.55) 0%, rgba(6, 10, 19, 0.88) 100%),
        url("https://raw.githubusercontent.com/925bkzsdh9-del/znovuspojeni--web/main/bg.jpg"),
        radial-gradient(circle at top right, #172554 0%, #060a13 60%);
      background-repeat: no-repeat;
      background-position: center top;
      background-size: cover;
      color: var(--text);
      line-height: 1.5;
    }

    .wrap {
      max-width: 700px;
      margin: 0 auto;
      padding: 16px 14px 42px;
      display: grid;
      gap: 14px;
    }

    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 18px;
      box-shadow: var(--shadow);
    }

    .hero {
      background: linear-gradient(145deg, rgba(30, 58, 138, 0.52) 0%, rgba(15, 23, 42, 0.94) 75%);
      border-color: rgba(59, 130, 246, 0.3);
    }

    .brand { display: flex; align-items: center; gap: 12px; }

    .logo-dot {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: var(--primary-grad);
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 1.05rem;
      color: #fff;
      flex-shrink: 0;
    }

    h1 { margin: 0; font-size: 1.4rem; font-weight: 800; color: #f8fafc; }
    h2 { margin: 0; font-size: 1.15rem; font-weight: 700; color: #f8fafc; }
    .subtitle { color: var(--muted); font-size: 0.86rem; margin: 2px 0 0; }
    .muted { color: var(--muted); font-size: 0.9rem; margin: 0; }

    label {
      display: block;
      font-size: 0.84rem;
      font-weight: 600;
      margin: 12px 0 5px;
      color: #cbd5e1;
    }

    input, textarea, select {
      width: 100%;
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid var(--border-strong);
      background: var(--card-inner);
      color: var(--text);
      font-size: 0.98rem;
    }

    input:focus, textarea:focus, select:focus {
      outline: none;
      border-color: var(--primary);
    }

    textarea { min-height: 92px; resize: vertical; font-family: inherit; }

    .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .filter-row { display: flex; gap: 8px; margin-top: 12px; }
    .btns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }

    button {
      border: 0;
      border-radius: 10px;
      padding: 10px 16px;
      font-size: 0.92rem;
      font-weight: 600;
      cursor: pointer;
      color: #fff;
      background: var(--primary-grad);
    }

    button.secondary {
      background: rgba(51, 65, 85, 0.8);
      border: 1px solid var(--border);
      color: #e2e8f0;
    }

    button.ghost-sm {
      background: rgba(59, 130, 246, 0.16);
      border: 1px solid rgba(59, 130, 246, 0.35);
      color: #93c5fd;
      padding: 5px 10px;
      font-size: 0.8rem;
      border-radius: 8px;
    }

    button.danger {
      background: var(--danger-bg);
      color: #fca5a5;
      border: 1px solid rgba(239, 68, 68, 0.35);
      padding: 5px 10px;
      font-size: 0.8rem;
      border-radius: 8px;
    }

    button.danger-lg {
      background: var(--danger-bg);
      color: #fca5a5;
      border: 1px solid rgba(239, 68, 68, 0.4);
      padding: 9px 13px;
      font-size: 0.85rem;
      border-radius: 10px;
      white-space: nowrap;
    }

    button.mini-del {
      background: transparent;
      color: #f87171;
      padding: 2px 6px;
      font-size: 0.95rem;
      font-weight: 700;
    }

    .tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      background: rgba(15, 23, 42, 0.9);
      padding: 5px;
      border-radius: 14px;
      border: 1px solid var(--border);
    }

    .tab-btn {
      background: transparent;
      color: var(--muted);
      padding: 9px 6px;
      font-size: 0.82rem;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
    }

    .tab-btn.active {
      background: var(--primary-grad);
      color: #fff;
    }

    .pill-count {
      font-size: 0.72rem;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
    }

    .pill-recv {
      background: rgba(59, 130, 246, 0.28);
      color: #bfdbfe;
      border: 1px solid rgba(96, 165, 250, 0.45);
      font-weight: 700;
    }

    .status-ok { color: var(--ok); font-size: 0.88rem; margin-top: 10px; font-weight: 500; }
    .status-err { color: var(--err); font-size: 0.88rem; margin-top: 10px; font-weight: 500; }
    .topbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; }

    .post {
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px;
      margin-top: 12px;
      background: var(--card-inner);
    }

    .post-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .post-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }

    .tag {
      font-size: 0.78rem;
      font-weight: 600;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(59, 130, 246, 0.16);
      color: #93c5fd;
      border: 1px solid rgba(59, 130, 246, 0.3);
    }

    .tag-time {
      background: rgba(148, 163, 184, 0.1);
      color: #cbd5e1;
      border-color: var(--border);
    }

    .badge {
      display: inline-flex;
      align-items: center;
      font-size: 0.78rem;
      font-weight: 600;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(30, 41, 59, 0.95);
      color: #cbd5e1;
      border: 1px solid var(--border);
    }

    .badge-admin {
      background: linear-gradient(135deg, #ea580c 0%, #c2410c 100%);
      color: #fff7ed;
      border-color: #fb923c;
      margin-left: 6px;
      font-weight: 700;
    }

    .person-box {
      font-size: 0.86rem;
      color: #cbd5e1;
      background: rgba(30, 41, 59, 0.55);
      border-left: 3px solid var(--primary);
      padding: 7px 10px;
      border-radius: 6px;
      margin: 8px 0;
    }

    .post-message {
      font-size: 0.98rem;
      color: #f8fafc;
      white-space: pre-wrap;
      margin: 8px 0 4px;
    }

    .replies {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid rgba(148, 163, 184, 0.14);
      display: grid;
      gap: 6px;
    }

    .reply {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 0.88rem;
      color: #cbd5e1;
      background: rgba(15, 23, 42, 0.75);
      padding: 6px 10px;
      border-radius: 8px;
    }

    .reply-form { display: flex; gap: 8px; margin-top: 10px; }
    .reply-form input { padding: 9px 11px; font-size: 0.9rem; }
    .reply-form button { padding: 9px 13px; font-size: 0.86rem; white-space: nowrap; }

    .conv-list {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }

    .conv-chip {
      background: rgba(30, 41, 59, 0.92);
      border: 1px solid var(--border-strong);
      color: #f1f5f9;
      padding: 7px 12px;
      border-radius: 999px;
      font-size: 0.84rem;
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }

    .conv-chip.active {
      background: var(--primary-grad);
      border-color: #60a5fa;
      color: #fff;
    }

    .conv-num {
      font-size: 0.74rem;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(59, 130, 246, 0.3);
      color: #dbeafe;
    }

    .conv-chip.active .conv-num {
      background: rgba(255, 255, 255, 0.24);
      color: #fff;
    }

    .recipient-bar {
      display: flex;
      gap: 8px;
      align-items: center;
    }

    .dm-thread {
      margin-top: 12px;
      padding: 12px;
      border-radius: 12px;
      background: var(--card-inner);
      border: 1px solid var(--border);
      max-height: 320px;
      overflow-y: auto;
      display: grid;
      gap: 8px;
    }

    .dm-msg {
      max-width: 82%;
      padding: 8px 12px;
      border-radius: 12px;
      font-size: 0.9rem;
      line-height: 1.4;
      word-break: break-word;
    }

    .dm-me {
      justify-self: end;
      background: rgba(59, 130, 246, 0.28);
      border: 1px solid rgba(59, 130, 246, 0.45);
      color: #f8fafc;
    }

    .dm-other {
      justify-self: start;
      background: rgba(30, 41, 59, 0.9);
      border: 1px solid var(--border);
      color: #e2e8f0;
    }

    .dm-meta {
      font-size: 0.72rem;
      color: var(--muted);
      margin-bottom: 2px;
    }

    .empty-state {
      text-align: center;
      padding: 24px 12px;
      color: var(--muted);
      font-size: 0.92rem;
      border: 1px dashed var(--border);
      border-radius: 12px;
      margin-top: 12px;
    }

    .footer-note { text-align: center; color: #64748b; font-size: 0.78rem; margin-top: 4px; }

    @media (max-width: 520px) {
      .row2 { grid-template-columns: 1fr; }
      .tabs { grid-template-columns: repeat(2, 1fr); }
      .tab-btn { font-size: 0.8rem; padding: 8px 6px; }
      .recipient-bar { flex-direction: column; align-items: stretch; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card hero">
      <div class="topbar">
        <div class="brand">
          <div class="logo-dot">ZS</div>
          <div>
            <h1>ZnovuSpojení</h1>
            <p id="authStatus" class="subtitle">Přihlas se pro zobrazení vzkazů a soukromých zpráv</p>
          </div>
        </div>
        <button id="logoutBtn" class="secondary" style="display:none;">Odhlásit</button>
      </div>

      <div id="authBox" style="margin-top: 10px;">
        <div class="row2">
          <div>
            <label for="usernameInput">Uživatelské jméno</label>
            <input id="usernameInput" type="text" placeholder="např. dusan112" autocomplete="username" />
          </div>
          <div>
            <label for="passwordInput">Heslo (min. 6 znaků)</label>
            <input id="passwordInput" type="password" placeholder="Zadej heslo" autocomplete="current-password" />
          </div>
        </div>

        <div class="btns">
          <button id="loginBtn" type="button">Přihlásit se</button>
          <button id="registerBtn" type="button" class="secondary">Vytvořit nový účet</button>
        </div>
      </div>

      <div id="authMsg"></div>
    </div>

    <div class="tabs" role="tablist">
      <button type="button" class="tab-btn active" data-tab="all">
        Aktivní <span id="allCount" class="pill-count">0</span>
      </button>
      <button type="button" class="tab-btn" data-tab="new">
        + Nový vzkaz
      </button>
      <button type="button" class="tab-btn" data-tab="mine">
        Moje <span id="mineCount" class="pill-count">0</span>
      </button>
      <button type="button" class="tab-btn" data-tab="dm">
        Zprávy <span id="dmReceivedCount" class="pill-count pill-recv">0</span>
      </button>
    </div>

    <div id="tab-all" class="card">
      <div class="topbar">
        <div>
          <h2>Aktivní vzkazy</h2>
          <p class="subtitle">Viditelné pouze po přihlášení · filtr podle města</p>
        </div>
        <button id="refreshBtn" type="button" class="secondary">Obnovit</button>
      </div>

      <div id="allLockedBox" class="empty-state">
        Pro zobrazení aktivních vzkazů se nejdříve přihlas v horním panelu.
      </div>

      <div id="allUnlockedBox" style="display:none;">
        <div class="filter-row">
          <input id="cityFilterInput" type="text" list="czechCitiesList" placeholder="Město (např. Šenov, Ostrava)..." />
          <button id="clearFilterBtn" type="button" class="secondary">Vymazat</button>
        </div>
        <div id="allPosts"></div>
      </div>
    </div>

    <div id="tab-new" class="card" style="display:none;">
      <h2>Nový vzkaz</h2>
      <p class="subtitle">Popiš místo a čas setkání, ať se poznáte</p>
      <form id="postForm">
        <div class="row2">
          <div>
            <label for="cityInput">Město *</label>
            <input id="cityInput" type="text" list="czechCitiesList" placeholder="např. Šenov" required />
          </div>
          <div>
            <label for="placeInput">Místo *</label>
            <input id="placeInput" type="text" placeholder="např. Radniční náměstí" required />
          </div>
        </div>

        <div class="row2">
          <div>
            <label for="dateInput">Datum *</label>
            <input id="dateInput" type="text" placeholder="např. 9. 12. 2026" required />
          </div>
          <div>
            <label for="timeInput">Čas *</label>
            <input id="timeInput" type="text" placeholder="např. 9hod." required />
          </div>
        </div>

        <label for="personInput">Popis osoby *</label>
        <input id="personInput" type="text" placeholder="např. Červená bunda a černé kalhoty" required />

        <label for="messageInput">Vzkaz *</label>
        <textarea id="messageInput" placeholder="Napiš svůj vzkaz..." required></textarea>

        <div class="btns">
          <button type="submit">Zveřejnit vzkaz</button>
        </div>
      </form>
      <div id="postMsg"></div>
    </div>

    <div id="tab-mine" class="card" style="display:none;">
      <h2>Moje vzkazy</h2>
      <p class="subtitle">Přehled a správa tvých zveřejněných vzkazů</p>
      <div id="myPosts"></div>
    </div>

    <div id="tab-dm" class="card" style="display:none;">
      <div class="topbar">
        <div>
          <h2>Přímé zprávy</h2>
          <p class="subtitle">Automatická aktualizace každých 5 s · číslo = přijaté zprávy</p>
        </div>
        <button id="refreshDmBtn" type="button" class="secondary">Obnovit chat</button>
      </div>

      <div id="dmLockedBox" class="empty-state">
        Pro psaní a čtení přímých zpráv se nejdříve přihlas.
      </div>

      <div id="dmUnlockedBox" style="display:none;">
        <label>Konverzace a přijaté zprávy (kliknutím otevřeš)</label>
        <div id="dmConversations" class="conv-list">
          <div class="muted" style="font-size:0.84rem;">Načítám přehled konverzací...</div>
        </div>

        <label for="dmRecipientInput">Příjemce (uživatelské jméno)</label>
        <div class="recipient-bar">
          <input id="dmRecipientInput" type="text" list="knownUsersList" placeholder="např. dencorpse" />
          <button id="deleteConvBtn" type="button" class="danger-lg">Smazat konverzaci</button>
        </div>
        <datalist id="knownUsersList"></datalist>

        <div id="dmThread" class="dm-thread">
          <div class="muted">Vyber konverzaci výše nebo zadej příjemce pro načtení zpráv.</div>
        </div>

        <form id="dmForm" class="reply-form">
          <input id="dmTextInput" type="text" placeholder="Napiš soukromou zprávu..." required />
          <button type="submit">Odeslat</button>
        </form>
        <div id="dmMsg"></div>
      </div>
    </div>

    <datalist id="czechCitiesList">
      <option value="Šenov"></option>
      <option value="Ostrava"></option>
      <option value="Havířov"></option>
      <option value="Frýdek-Místek"></option>
      <option value="Karviná"></option>
      <option value="Opava"></option>
      <option value="Bohumín"></option>
      <option value="Orlová"></option>
      <option value="Český Těšín"></option>
      <option value="Kopřivnice"></option>
      <option value="Nový Jičín"></option>
      <option value="Třinec"></option>
      <option value="Praha"></option>
      <option value="Brno"></option>
      <option value="Plzeň"></option>
      <option value="Liberec"></option>
      <option value="Olomouc"></option>
      <option value="České Budějovice"></option>
      <option value="Hradec Králové"></option>
      <option value="Ústí nad Labem"></option>
      <option value="Pardubice"></option>
      <option value="Zlín"></option>
      <option value="Kladno"></option>
      <option value="Most"></option>
      <option value="Karlovy Vary"></option>
      <option value="Jihlava"></option>
      <option value="Teplice"></option>
      <option value="Děčín"></option>
      <option value="Chomutov"></option>
      <option value="Přerov"></option>
      <option value="Mladá Boleslav"></option>
      <option value="Tábor"></option>
      <option value="Znojmo"></option>
      <option value="Kroměříž"></option>
      <option value="Kutná Hora"></option>
      <option value="Čáslav"></option>
    </datalist>

    <div class="footer-note">ZnovuSpojení · verze v6.3-dm-live-delete</div>
  </div>

  <script>
    const API_URL = "https://znovuspojeni-api.onrender.com";
    const TOKEN_KEY = "znovuspojeni_token";
    let currentUser = null;
    let currentIsAdmin = false;
    let cachedPosts = [];
    let cachedUsers = [];
    let cachedConversations = [];
    let lastRenderedThreadKey = "";
    let pollTimer = null;

    const authStatus = document.getElementById("authStatus");
    const authBox = document.getElementById("authBox");
    const logoutBtn = document.getElementById("logoutBtn");
    const usernameInput = document.getElementById("usernameInput");
    const passwordInput = document.getElementById("passwordInput");
    const loginBtn = document.getElementById("loginBtn");
    const registerBtn = document.getElementById("registerBtn");
    const authMsg = document.getElementById("authMsg");

    const postForm = document.getElementById("postForm");
    const postMsg = document.getElementById("postMsg");
    const myPostsEl = document.getElementById("myPosts");
    const allPostsEl = document.getElementById("allPosts");
    const allLockedBox = document.getElementById("allLockedBox");
    const allUnlockedBox = document.getElementById("allUnlockedBox");
    const refreshBtn = document.getElementById("refreshBtn");
    const cityFilterInput = document.getElementById("cityFilterInput");
    const clearFilterBtn = document.getElementById("clearFilterBtn");
    const allCountEl = document.getElementById("allCount");
    const mineCountEl = document.getElementById("mineCount");
    const dmReceivedCountEl = document.getElementById("dmReceivedCount");

    const dmLockedBox = document.getElementById("dmLockedBox");
    const dmUnlockedBox = document.getElementById("dmUnlockedBox");
    const dmConversationsEl = document.getElementById("dmConversations");
    const dmRecipientInput = document.getElementById("dmRecipientInput");
    const deleteConvBtn = document.getElementById("deleteConvBtn");
    const knownUsersList = document.getElementById("knownUsersList");
    const dmThread = document.getElementById("dmThread");
    const dmForm = document.getElementById("dmForm");
    const dmTextInput = document.getElementById("dmTextInput");
    const dmMsg = document.getElementById("dmMsg");
    const refreshDmBtn = document.getElementById("refreshDmBtn");

    function getActiveTab() {
      const activeBtn = document.querySelector(".tab-btn.active");
      return activeBtn ? activeBtn.dataset.tab : "all";
    }

    function switchTab(tabName) {
      document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
      });
      ["all", "new", "mine", "dm"].forEach((name) => {
        document.getElementById(`tab-${name}`).style.display = name === tabName ? "block" : "none";
      });
      if (tabName === "dm" && currentUser) {
        loadUsersList();
        loadDmInbox();
        loadDirectMessages({ silent: true });
      }
    }

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    function escapeHtml(str) {
      return String(str || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    }

    function normalizeText(str) {
      return String(str || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
    }

    function getToken() {
      return localStorage.getItem(TOKEN_KEY) || "";
    }

    function setToken(token) {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    }

    function setMsg(el, text, isError = false) {
      el.className = text ? (isError ? "status-err" : "status-ok") : "";
      el.textContent = text || "";
    }

    function updateAuthUI() {
      if (currentUser) {
        const adminBadge = currentIsAdmin ? `<span class="badge badge-admin">Správce</span>` : "";
        authStatus.innerHTML = `Přihlášen jako <strong style="color:#f8fafc;">${escapeHtml(currentUser)}</strong>${adminBadge}`;
        authBox.style.display = "none";
        logoutBtn.style.display = "inline-block";
        allLockedBox.style.display = "none";
        allUnlockedBox.style.display = "block";
        dmLockedBox.style.display = "none";
        dmUnlockedBox.style.display = "block";
      } else {
        authStatus.textContent = "Přihlas se pro zobrazení vzkazů a soukromých zpráv";
        authBox.style.display = "block";
        logoutBtn.style.display = "none";
        allLockedBox.style.display = "block";
        allUnlockedBox.style.display = "none";
        dmLockedBox.style.display = "block";
        dmUnlockedBox.style.display = "none";
        allCountEl.textContent = "0";
        mineCountEl.textContent = "0";
        dmReceivedCountEl.textContent = "0";
        cachedPosts = [];
        cachedConversations = [];
        lastRenderedThreadKey = "";
        allPostsEl.innerHTML = "";
        myPostsEl.innerHTML = `<div class="empty-state">Přihlas se pro zobrazení svých vzkazů.</div>`;
      }
    }

    async function apiFetch(path, options = {}) {
      const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${API_URL}${path}`, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Chyba serveru (${res.status})`);
      return data;
    }

    async function checkSession() {
      const token = getToken();
      if (!token) {
        currentUser = null;
        currentIsAdmin = false;
        updateAuthUI();
        return;
      }
      try {
        const data = await apiFetch("/auth/me");
        currentUser = data.username || null;
        currentIsAdmin = Boolean(data.isAdmin) || data.username === "dusan112";
        if (!currentUser) setToken("");
      } catch {
        currentUser = null;
        currentIsAdmin = false;
      }
      updateAuthUI();
    }

    async function handleAuth(endpoint) {
      setMsg(authMsg, "");
      const username = usernameInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      if (!username || !password) {
        setMsg(authMsg, "Vyplň uživatelské jméno i heslo.", true);
        return;
      }
      try {
        const data = await apiFetch(endpoint, {
          method: "POST",
          body: JSON.stringify({ username, password }),
        });
        setToken(data.token);
        currentUser = data.username;
        currentIsAdmin = Boolean(data.isAdmin) || data.username === "dusan112";
        passwordInput.value = "";
        updateAuthUI();
        setMsg(authMsg, endpoint === "/auth/register" ? "Účet vytvořen a přihlášen." : "Úspěšně přihlášeno.");
        await loadPosts();
        await loadUsersList();
        await loadDmInbox();
      } catch (err) {
        setMsg(authMsg, err.message, true);
      }
    }

    loginBtn.addEventListener("click", () => handleAuth("/auth/login"));
    registerBtn.addEventListener("click", () => handleAuth("/auth/register"));

    logoutBtn.addEventListener("click", async () => {
      setToken("");
      currentUser = null;
      currentIsAdmin = false;
      updateAuthUI();
      setMsg(authMsg, "Byl jsi odhlášen.");
    });

    async function loadReplies(postId, container) {
      if (!currentUser) return;
      try {
        const data = await apiFetch(`/posts/${postId}/replies`);
        const replies = data.replies || [];
        container.innerHTML = replies.length
          ? replies.map((r) => {
              const canDelReply = currentUser && (r.author_username === currentUser || currentIsAdmin);
              return `<div class="reply">
                <span><strong style="color:#f8fafc;">${escapeHtml(r.author_username)}:</strong> ${escapeHtml(r.text)}</span>
                ${canDelReply ? `<button class="mini-del" data-del-reply="${r.id}" title="Smazat reakci">×</button>` : ""}
              </div>`;
            }).join("")
          : `<div class="muted" style="font-size:0.82rem;">Zatím žádné reakce.</div>`;

        container.querySelectorAll("[data-del-reply]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              await apiFetch(`/replies/${btn.dataset.delReply}`, { method: "DELETE" });
              await loadReplies(postId, container);
            } catch (err) {
              alert(err.message);
            }
          });
        });
      } catch {
        container.innerHTML = `<div class="status-err" style="margin:0;">Reakce se nepodařilo načíst.</div>`;
      }
    }

    function openDmWith(targetUsername) {
      if (!targetUsername || targetUsername === currentUser) return;
      dmRecipientInput.value = targetUsername.trim().toLowerCase();
      lastRenderedThreadKey = "";
      switchTab("dm");
      renderConversationsList();
      loadDirectMessages();
    }

    function renderPostCard(post, allowDelete) {
      const div = document.createElement("div");
      div.className = "post";
      const canDeletePost = allowDelete && currentUser && (post.author_username === currentUser || currentIsAdmin);
      const canDmAuthor = currentUser && post.author_username && post.author_username !== currentUser;

      div.innerHTML = `
        <div class="post-head">
          <div class="post-tags">
            <span class="tag">${escapeHtml(post.city)} · ${escapeHtml(post.place)}</span>
            <span class="tag tag-time">${escapeHtml(post.event_date)} · ${escapeHtml(post.event_time)}</span>
          </div>
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px; flex-shrink:0;">
            <span class="badge">${escapeHtml(post.author_username)}</span>
            ${canDmAuthor ? `<button class="ghost-sm" data-dm-user="${escapeHtml(post.author_username)}">Zpráva</button>` : ""}
            ${canDeletePost ? `<button class="danger" data-del="${post.id}">Smazat</button>` : ""}
          </div>
        </div>
        <div class="person-box"><strong>Popis osoby:</strong> ${escapeHtml(post.person_desc)}</div>
        <div class="post-message">${escapeHtml(post.message)}</div>
        <div class="replies" id="replies-${post.id}"></div>
        ${currentUser ? `
          <form class="reply-form" data-reply-post="${post.id}">
            <input type="text" placeholder="Napsat reakci..." required />
            <button type="submit">Reagovat</button>
          </form>
        ` : ""}
      `;

      const dmBtn = div.querySelector("[data-dm-user]");
      if (dmBtn) {
        dmBtn.addEventListener("click", () => openDmWith(dmBtn.dataset.dmUser));
      }

      const delBtn = div.querySelector("[data-del]");
      if (delBtn) {
        delBtn.addEventListener("click", async () => {
          try {
            await apiFetch(`/posts/${post.id}`, { method: "DELETE" });
            await loadPosts();
          } catch (err) {
            alert(err.message);
          }
        });
      }

      const replyForm = div.querySelector("[data-reply-post]");
      if (replyForm) {
        replyForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const input = replyForm.querySelector("input");
          const text = input.value.trim();
          if (!text) return;
          try {
            await apiFetch(`/posts/${post.id}/replies`, {
              method: "POST",
              body: JSON.stringify({ text }),
            });
            input.value = "";
            await loadReplies(post.id, div.querySelector(`#replies-${post.id}`));
          } catch (err) {
            alert(err.message);
          }
        });
      }

      loadReplies(post.id, div.querySelector(`#replies-${post.id}`));
      return div;
    }

    function renderPostsLists(posts) {
      if (!currentUser) {
        updateAuthUI();
        return;
      }

      allCountEl.textContent = String(posts.length);

      const mine = posts.filter((p) => p.author_username === currentUser);
      mineCountEl.textContent = String(mine.length);
      myPostsEl.innerHTML = "";
      if (!mine.length) {
        myPostsEl.innerHTML = `<div class="empty-state">Zatím nemáš žádné zveřejněné vzkazy.</div>`;
      } else {
        mine.forEach((p) => myPostsEl.appendChild(renderPostCard(p, true)));
      }

      const cityQuery = normalizeText(cityFilterInput.value);
      const filteredPosts = cityQuery
        ? posts.filter((p) => normalizeText(p.city).includes(cityQuery))
        : posts;

      allPostsEl.innerHTML = "";
      if (!filteredPosts.length) {
        allPostsEl.innerHTML = cityQuery
          ? `<div class="empty-state">Pro město „${escapeHtml(cityFilterInput.value.trim())}“ nejsou žádné aktivní vzkazy.</div>`
          : `<div class="empty-state">Zatím nejsou zveřejněny žádné vzkazy.</div>`;
      } else {
        filteredPosts.forEach((p) => allPostsEl.appendChild(renderPostCard(p, currentIsAdmin)));
      }
    }

    async function loadPosts() {
      if (!currentUser) {
        updateAuthUI();
        return;
      }
      try {
        const data = await apiFetch("/posts");
        cachedPosts = data.posts || [];
        renderPostsLists(cachedPosts);
      } catch (err) {
        allPostsEl.innerHTML = `<p class="status-err">${escapeHtml(err.message)}</p>`;
      }
    }

    async function loadUsersList() {
      if (!currentUser) return;
      try {
        const data = await apiFetch("/users");
        const users = (data.users || []).filter((u) => u && u !== currentUser);
        cachedUsers = users;
        knownUsersList.innerHTML = users.map((u) => `<option value="${escapeHtml(u)}"></option>`).join("");
        renderConversationsList();
      } catch {
        // ignorovat, pokud endpoint /users není dostupný
      }
    }

    function renderConversationsList() {
      if (!currentUser) return;
      const activeRecip = dmRecipientInput.value.trim().toLowerCase();
      const map = new Map();

      cachedConversations.forEach((c) => {
        const u = String(c.username || "").toLowerCase();
        if (!u || u === currentUser) return;
        map.set(u, {
          username: u,
          receivedCount: Number(c.receivedCount ?? c.received_count ?? 0),
        });
      });

      cachedUsers.forEach((u) => {
        const clean = String(u || "").toLowerCase();
        if (clean && clean !== currentUser && !map.has(clean)) {
          map.set(clean, { username: clean, receivedCount: 0 });
        }
      });

      const list = Array.from(map.values()).sort((a, b) => {
        if (b.receivedCount !== a.receivedCount) return b.receivedCount - a.receivedCount;
        return a.username.localeCompare(b.username, "cs");
      });

      const totalReceived = list.reduce((sum, item) => sum + item.receivedCount, 0);
      dmReceivedCountEl.textContent = String(totalReceived);

      if (!list.length) {
        dmConversationsEl.innerHTML = `<div class="muted" style="font-size:0.84rem;">Zatím žádní uživatelé ke zobrazení.</div>`;
        return;
      }

      dmConversationsEl.innerHTML = list
        .map((item) => {
          const isActive = activeRecip === item.username;
          return `<button type="button" class="conv-chip ${isActive ? "active" : ""}" data-pick-user="${escapeHtml(item.username)}">
            <span>${escapeHtml(item.username)}</span>
            <span class="conv-num" title="Počet přijatých zpráv">${item.receivedCount}</span>
          </button>`;
        })
        .join("");

      dmConversationsEl.querySelectorAll("[data-pick-user]").forEach((btn) => {
        btn.addEventListener("click", () => {
          dmRecipientInput.value = btn.dataset.pickUser;
          lastRenderedThreadKey = "";
          renderConversationsList();
          loadDirectMessages();
        });
      });
    }

    async function loadDmInbox() {
      if (!currentUser) return;
      try {
        const data = await apiFetch("/dm/inbox");
        cachedConversations = Array.isArray(data.conversations) ? data.conversations : [];
        renderConversationsList();
      } catch {
        renderConversationsList();
      }
    }

    async function loadDirectMessages({ silent = false } = {}) {
      if (!currentUser) return;
      const recipient = dmRecipientInput.value.trim().toLowerCase();
      if (!recipient) {
        if (!silent) {
          dmThread.innerHTML = `<div class="muted">Vyber konverzaci nahoře nebo zadej uživatelské jméno příjemce.</div>`;
        }
        return;
      }
      try {
        const data = await apiFetch(`/dm/${encodeURIComponent(recipient)}`);
        const messages = data.messages || [];
        const receivedFromPartner = messages.filter(
          (m) => m.sender_username === recipient && m.recipient_username === currentUser
        ).length;

        const existingIdx = cachedConversations.findIndex((c) => String(c.username).toLowerCase() === recipient);
        if (existingIdx >= 0) {
          cachedConversations[existingIdx] = {
            ...cachedConversations[existingIdx],
            receivedCount: receivedFromPartner,
          };
        } else if (receivedFromPartner > 0 || messages.length > 0) {
          cachedConversations.push({ username: recipient, receivedCount: receivedFromPartner });
        }
        renderConversationsList();

        const threadKey = `${recipient}:${messages.map((m) => `${m.id}:${m.text}`).join("|")}`;
        if (silent && threadKey === lastRenderedThreadKey) {
          return;
        }
        lastRenderedThreadKey = threadKey;

        if (!messages.length) {
          dmThread.innerHTML = `<div class="muted">Zatím žádné soukromé zprávy s uživatelem <strong>${escapeHtml(recipient)}</strong>.</div>`;
          return;
        }
        dmThread.innerHTML = messages.map((m) => {
          const isMe = m.sender_username === currentUser;
          return `<div class="dm-msg ${isMe ? "dm-me" : "dm-other"}">
            <div class="dm-meta">${escapeHtml(m.sender_username)}</div>
            <div>${escapeHtml(m.text)}</div>
          </div>`;
        }).join("");

        const isTypingInDm =
          document.activeElement === dmTextInput || document.activeElement === dmRecipientInput;
        if (!silent || !isTypingInDm) {
          dmThread.scrollTop = dmThread.scrollHeight;
        }
      } catch (err) {
        if (!silent) {
          dmThread.innerHTML = `<div class="status-err" style="margin:0;">${escapeHtml(err.message)}</div>`;
        }
      }
    }

    deleteConvBtn.addEventListener("click", async () => {
      setMsg(dmMsg, "");
      if (!currentUser) {
        setMsg(dmMsg, "Nejdřív se přihlas.", true);
        return;
      }
      const partner = dmRecipientInput.value.trim().toLowerCase();
      if (!partner) {
        setMsg(dmMsg, "Vyber nebo zadej uživatele, jehož konverzaci chceš smazat.", true);
        return;
      }
      if (!confirm(`Opravdu chceš smazat celou konverzaci s uživatelem „${partner}“?`)) {
        return;
      }
      try {
        await apiFetch(`/dm/${encodeURIComponent(partner)}`, { method: "DELETE" });
        cachedConversations = cachedConversations.filter(
          (c) => String(c.username || "").toLowerCase() !== partner
        );
        lastRenderedThreadKey = "";
        dmThread.innerHTML = `<div class="muted">Konverzace s uživatelem <strong>${escapeHtml(partner)}</strong> byla smazána.</div>`;
        renderConversationsList();
        await loadDmInbox();
        setMsg(dmMsg, `Konverzace s „${partner}“ byla smazána.`);
      } catch (err) {
        setMsg(dmMsg, err.message, true);
      }
    });

    dmRecipientInput.addEventListener("input", () => {
      lastRenderedThreadKey = "";
      renderConversationsList();
    });
    dmRecipientInput.addEventListener("change", () => {
      lastRenderedThreadKey = "";
      renderConversationsList();
      loadDirectMessages();
    });
    refreshDmBtn.addEventListener("click", async () => {
      lastRenderedThreadKey = "";
      await loadDmInbox();
      await loadDirectMessages();
    });

    dmForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      setMsg(dmMsg, "");
      if (!currentUser) {
        setMsg(dmMsg, "Nejdřív se přihlas.", true);
        return;
      }
      const recipient = dmRecipientInput.value.trim().toLowerCase();
      const text = dmTextInput.value.trim();
      if (!recipient || !text) {
        setMsg(dmMsg, "Vyplň příjemce i text zprávy.", true);
        return;
      }
      try {
        await apiFetch(`/dm/${encodeURIComponent(recipient)}`, {
          method: "POST",
          body: JSON.stringify({ text }),
        });
        dmTextInput.value = "";
        lastRenderedThreadKey = "";
        await loadDirectMessages();
        await loadDmInbox();
      } catch (err) {
        setMsg(dmMsg, err.message, true);
      }
    });

    cityFilterInput.addEventListener("input", () => renderPostsLists(cachedPosts));
    clearFilterBtn.addEventListener("click", () => {
      cityFilterInput.value = "";
      renderPostsLists(cachedPosts);
    });

    postForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      setMsg(postMsg, "");
      if (!currentUser) {
        setMsg(postMsg, "Nejdřív se nahoře přihlas uživatelským jménem a heslem.", true);
        return;
      }

      try {
        await apiFetch("/posts", {
          method: "POST",
          body: JSON.stringify({
            city: document.getElementById("cityInput").value.trim(),
            place: document.getElementById("placeInput").value.trim(),
            event_date: document.getElementById("dateInput").value.trim(),
            event_time: document.getElementById("timeInput").value.trim(),
            person_desc: document.getElementById("personInput").value.trim(),
            message: document.getElementById("messageInput").value.trim(),
          }),
        });
        document.getElementById("personInput").value = "";
        document.getElementById("messageInput").value = "";
        setMsg(postMsg, "Vzkaz byl zveřejněn.");
        await loadPosts();
        switchTab("all");
      } catch (err) {
        setMsg(postMsg, err.message, true);
      }
    });

    refreshBtn.addEventListener("click", loadPosts);

    function startLivePolling() {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(async () => {
        if (!currentUser || document.hidden) return;
        await loadDmInbox();
        if (getActiveTab() === "dm" && dmRecipientInput.value.trim()) {
          await loadDirectMessages({ silent: true });
        }
      }, 5000);
    }

    (async () => {
      await checkSession();
      if (currentUser) {
        await loadPosts();
        await loadUsersList();
        await loadDmInbox();
      }
      startLivePolling();
    })();
  </script>
</body>
</html>

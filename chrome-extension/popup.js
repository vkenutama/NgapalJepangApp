const DEFAULT_SERVER_URL = "http://localhost:3000";

let serverUrl = DEFAULT_SERVER_URL;
let bookmarkKind = "kotoba";
let immersionKind = "dokkai";
let bubbleEnabled = true;
let autoReading = true;
let disabledHosts = [];
let activeHost = "";

function todayYmd() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function showBanner(msg, type) {
  const el = document.getElementById("status-banner");
  el.textContent = msg;
  el.className = `banner ${type}`;
}

function renderBubbleControls() {
  const toggleEl = document.getElementById("toggle-bubble");
  const readingEl = document.getElementById("toggle-auto-reading");
  const siteBtn = document.getElementById("toggle-site-bubble");
  toggleEl.checked = bubbleEnabled;
  readingEl.checked = autoReading;

  if (!activeHost) {
    siteBtn.classList.add("hidden");
    return;
  }

  siteBtn.classList.remove("hidden");
  const isSiteMuted = disabledHosts.includes(activeHost);
  siteBtn.disabled = !bubbleEnabled;
  siteBtn.classList.toggle("muted", isSiteMuted);
  siteBtn.textContent = isSiteMuted
    ? `Nonaktif di ${activeHost} (klik untuk aktifkan)`
    : `Aktif di ${activeHost}`;
}

async function init() {
  const stored = await chrome.storage.sync.get([
    "serverUrl",
    "bubbleEnabled",
    "autoReading",
    "disabledHosts",
  ]);
  if (stored.serverUrl) serverUrl = stored.serverUrl.replace(/\/+$/, "");
  bubbleEnabled = stored.bubbleEnabled !== false;
  autoReading = stored.autoReading !== false;
  disabledHosts = Array.isArray(stored.disabledHosts)
    ? stored.disabledHosts
    : [];

  document.getElementById("server-url").value = serverUrl;
  document.getElementById("im-date").value = todayYmd();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && tab.url.startsWith("http")) {
    try {
      activeHost = new URL(tab.url).hostname;
    } catch {
      activeHost = "";
    }
    document.getElementById("bm-url").value = tab.url;
    document.getElementById("im-url").value = tab.url;
    document.getElementById("im-title").value = tab.title || "";
    if (tab.url.includes("youtube.com") || tab.url.includes("youtu.be")) {
      setImmersionKind("douga");
    }

    if (tab.id) {
      try {
        const ctx = await chrome.tabs.sendMessage(tab.id, {
          type: "GET_SELECTION_CONTEXT",
        });
        if (ctx?.term) {
          document.getElementById("bm-term").value = ctx.term;
        }
        if (ctx?.example) {
          document.getElementById("bm-example").value = ctx.example;
        }
        if (
          autoReading &&
          ctx?.term &&
          /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/.test(ctx.term)
        ) {
          const readingInput = document.getElementById("bm-reading");
          readingInput.placeholder = "Membuat cara baca…";
          try {
            const resp = await chrome.runtime.sendMessage({
              type: "GENERATE_READING",
              term: ctx.term,
              example: ctx.example || "",
            });
            if (resp?.ok && resp.data?.reading && !readingInput.value) {
              readingInput.value = resp.data.reading;
            }
          } finally {
            readingInput.placeholder = "contoh: おぼえる";
          }
        }
      } catch {
        // Content script may not be loaded on restricted pages
      }
    }
  }

  renderBubbleControls();
}

function setBookmarkKind(kind) {
  bookmarkKind = kind;
  document.querySelectorAll("[data-bkind]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.bkind === kind);
  });
  document.getElementById("bm-term-label").textContent =
    kind === "kotoba" ? "Kata (Kanji / Kana) *" : "Pola Kalimat *";
  document.getElementById("bm-reading-label").textContent =
    kind === "kotoba" ? "Cara Baca (Opsional)" : "Koneksi (Opsional)";
}

function setImmersionKind(kind) {
  immersionKind = kind;
  document.querySelectorAll("[data-ikind]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.ikind === kind);
  });
}

document.getElementById("toggle-bubble").addEventListener("change", async (e) => {
  bubbleEnabled = Boolean(e.target.checked);
  await chrome.storage.sync.set({ bubbleEnabled });
  renderBubbleControls();
});

document
  .getElementById("toggle-auto-reading")
  .addEventListener("change", async (e) => {
    autoReading = Boolean(e.target.checked);
    await chrome.storage.sync.set({ autoReading });
  });

document
  .getElementById("toggle-site-bubble")
  .addEventListener("click", async () => {
    if (!activeHost) return;
    if (disabledHosts.includes(activeHost)) {
      disabledHosts = disabledHosts.filter((h) => h !== activeHost);
    } else {
      disabledHosts = [...disabledHosts, activeHost];
    }
    await chrome.storage.sync.set({ disabledHosts });
    renderBubbleControls();
  });

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === target);
    });
    document
      .getElementById("bookmark-form")
      .classList.toggle("hidden", target !== "bookmark");
    document
      .getElementById("immersion-form")
      .classList.toggle("hidden", target !== "immersion");
  });
});

document.querySelectorAll("[data-bkind]").forEach((btn) => {
  btn.addEventListener("click", () => setBookmarkKind(btn.dataset.bkind));
});

document.querySelectorAll("[data-ikind]").forEach((btn) => {
  btn.addEventListener("click", () => setImmersionKind(btn.dataset.ikind));
});

document.getElementById("open-app-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: serverUrl });
});

document.getElementById("toggle-settings").addEventListener("click", () => {
  document.getElementById("settings-box").classList.toggle("hidden");
});

document.getElementById("save-server").addEventListener("click", async () => {
  const val = document.getElementById("server-url").value.trim();
  if (!val) return;
  serverUrl = val.replace(/\/+$/, "");
  await chrome.storage.sync.set({ serverUrl });
  showBanner(`Server URL disimpan: ${serverUrl}`, "ok");
});

document
  .getElementById("bookmark-form")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("bm-submit");
    const term = document.getElementById("bm-term").value.trim();
    const reading = document.getElementById("bm-reading").value.trim();
    const example = document.getElementById("bm-example").value.trim();
    const sourceUrl = document.getElementById("bm-url").value.trim();
    if (!term) return;

    btn.disabled = true;
    try {
      const res = await fetch(`${serverUrl}/api/inbox`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: bookmarkKind,
          term,
          reading,
          example,
          sourceUrl,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      document.getElementById("bm-term").value = "";
      document.getElementById("bm-reading").value = "";
      document.getElementById("bm-example").value = "";
      showBanner(`Tersimpan ke Bookmark: "${term}"`, "ok");
    } catch {
      showBanner(
        `Gagal terhubung ke ${serverUrl}. Pastikan npm run dev berjalan.`,
        "err"
      );
    } finally {
      btn.disabled = false;
    }
  });

document
  .getElementById("immersion-form")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("im-submit");
    const title = document.getElementById("im-title").value.trim();
    const jlptLevel = document.getElementById("im-jlpt").value;
    const scheduledDate = document.getElementById("im-date").value;
    const sourceUrl = document.getElementById("im-url").value.trim();
    const content = document.getElementById("im-content").value.trim();
    if (!title) return;

    btn.disabled = true;
    try {
      const res = await fetch(`${serverUrl}/api/immersion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: immersionKind,
          title,
          jlptLevel,
          scheduledDate,
          sourceUrl,
          content,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      document.getElementById("im-content").value = "";
      showBanner(`Tersimpan ke Immersion: "${title}"`, "ok");
    } catch {
      showBanner(
        `Gagal terhubung ke ${serverUrl}. Pastikan npm run dev berjalan.`,
        "err"
      );
    } finally {
      btn.disabled = false;
    }
  });

init();

const DEFAULT_SERVER_URL = "http://localhost:3000";

async function getServerUrl() {
  const res = await chrome.storage.sync.get(["serverUrl"]);
  const raw = res.serverUrl || DEFAULT_SERVER_URL;
  return raw.replace(/\/+$/, "");
}

function todayYmd() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function flashBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  setTimeout(() => {
    chrome.action.setBadgeText({ text: "" });
  }, 2200);
}

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon-128.png",
    title,
    message,
  });
}

async function saveBookmarkToServer({
  kind = "kotoba",
  term,
  reading = "",
  meaning = "",
  example = "",
  sourceUrl = "",
}) {
  const serverUrl = await getServerUrl();
  const res = await fetch(`${serverUrl}/api/inbox`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind,
      term,
      reading,
      meaning,
      example,
      sourceUrl,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function lookupTermOnServer(term) {
  const serverUrl = await getServerUrl();
  const res = await fetch(
    `${serverUrl}/api/extension/lookup?q=${encodeURIComponent(term)}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function generateReadingOnServer(term, example = "") {
  const serverUrl = await getServerUrl();
  const res = await fetch(`${serverUrl}/api/extension/reading`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ term, example }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function isAutoReadingEnabled() {
  const res = await chrome.storage.sync.get(["autoReading"]);
  return res.autoReading !== false;
}

const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/;

async function getSelectionFromTab(tabId) {
  if (!tabId) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, {
      type: "GET_SELECTION_CONTEXT",
    });
  } catch {
    return null;
  }
}

function sendToastToTab(tabId, message, variant = "ok") {
  if (!tabId) return;
  chrome.tabs
    .sendMessage(tabId, { type: "SHOW_BUBBLE_TOAST", message, variant })
    .catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "ngapal-bookmark-kotoba",
      title: 'Simpan "%s" ke Bookmark (Kotoba)',
      contexts: ["selection"],
    });

    chrome.contextMenus.create({
      id: "ngapal-bookmark-bunpou",
      title: 'Simpan "%s" ke Bookmark (Bunpou)',
      contexts: ["selection"],
    });

    chrome.contextMenus.create({
      id: "ngapal-immersion",
      title: "Simpan halaman ini ke Immersion (Dokkai / Douga)",
      contexts: ["page", "selection", "link"],
    });
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "LOOKUP_TERM") {
    const term = String(msg.term || "").trim();
    if (!term) {
      sendResponse({ ok: false, error: "Teks kosong" });
      return false;
    }
    lookupTermOnServer(term)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || "Server offline" })
      );
    return true;
  }

  if (msg?.type === "GENERATE_READING") {
    const term = String(msg.term || "").trim();
    const example = String(msg.example || "").trim();
    if (!term) {
      sendResponse({ ok: false, error: "Teks kosong" });
      return false;
    }
    generateReadingOnServer(term, example)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || "Server offline" })
      );
    return true;
  }

  if (msg?.type === "SAVE_BOOKMARK") {
    const payload = msg.payload || {};
    const term = String(payload.term || "").trim();
    if (!term) {
      sendResponse({ ok: false, error: "Kata wajib diisi" });
      return false;
    }
    saveBookmarkToServer(payload)
      .then((data) => {
        flashBadge("OK", "#10b981");
        sendResponse({ ok: true, data });
      })
      .catch((err) => {
        flashBadge("!", "#ef4444");
        sendResponse({
          ok: false,
          error: err?.message || "Gagal terhubung ke server",
        });
      });
    return true;
  }

  return false;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "quick-save-kotoba") return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const ctx = await getSelectionFromTab(tab.id);
  const term = (ctx?.term || "").trim();
  if (!term) {
    sendToastToTab(
      tab.id,
      "Blok teks terlebih dahulu lalu tekan Alt+S",
      "info"
    );
    return;
  }

  const serverUrl = await getServerUrl();
  try {
    let reading = "";
    if (KANJI_RE.test(term) && (await isAutoReadingEnabled())) {
      try {
        const r = await generateReadingOnServer(term, ctx?.example || "");
        reading = r?.reading || "";
      } catch {
        reading = "";
      }
    }

    await saveBookmarkToServer({
      kind: "kotoba",
      term,
      reading,
      example: ctx?.example || "",
      sourceUrl: ctx?.sourceUrl || tab.url || "",
    });
    flashBadge("OK", "#10b981");
    sendToastToTab(
      tab.id,
      reading
        ? `✓ Tersimpan: "${term}"【${reading}】`
        : `✓ Tersimpan ke Bookmark: "${term}"`,
      "ok"
    );
    notify(
      "Tersimpan ke Bookmark (Alt+S)",
      reading
        ? `[KOTOBA] "${term}" (${reading}) berhasil disimpan.`
        : `[KOTOBA] "${term}" berhasil disimpan.`
    );
  } catch {
    flashBadge("!", "#ef4444");
    sendToastToTab(
      tab.id,
      `Gagal terhubung ke ${serverUrl}`,
      "err"
    );
    notify(
      "Gagal Terhubung ke Ngapal Jepang",
      `Pastikan server berjalan di ${serverUrl}`
    );
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const serverUrl = await getServerUrl();
  const pageUrl = info.linkUrl || info.pageUrl || tab?.url || "";

  if (
    info.menuItemId === "ngapal-bookmark-kotoba" ||
    info.menuItemId === "ngapal-bookmark-bunpou"
  ) {
    const term = (info.selectionText || "").trim();
    if (!term) return;
    const kind =
      info.menuItemId === "ngapal-bookmark-bunpou" ? "bunpou" : "kotoba";

    const ctx = await getSelectionFromTab(tab?.id);
    const example = ctx?.term === term ? ctx.example || "" : "";

    try {
      let reading = "";
      if (KANJI_RE.test(term) && (await isAutoReadingEnabled())) {
        try {
          const r = await generateReadingOnServer(term, example);
          reading = r?.reading || "";
        } catch {
          reading = "";
        }
      }

      await saveBookmarkToServer({
        kind,
        term,
        reading,
        example,
        sourceUrl: pageUrl,
      });
      flashBadge("OK", "#10b981");
      notify(
        "Tersimpan ke Bookmark",
        `[${kind.toUpperCase()}] "${term}" berhasil disimpan.`
      );
    } catch {
      flashBadge("!", "#ef4444");
      notify(
        "Gagal Terhubung ke Ngapal Jepang",
        `Pastikan server berjalan di ${serverUrl}`
      );
    }
    return;
  }

  if (info.menuItemId === "ngapal-immersion") {
    const isYoutube =
      pageUrl.includes("youtube.com") || pageUrl.includes("youtu.be");
    const kind = isYoutube ? "douga" : "dokkai";
    const title = (tab?.title || pageUrl || "Materi Baru").trim();
    const content = (info.selectionText || "").trim();

    try {
      const res = await fetch(`${serverUrl}/api/immersion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          title,
          sourceUrl: pageUrl,
          content,
          scheduledDate: todayYmd(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      flashBadge("OK", "#10b981");
      notify(
        `Tersimpan ke Immersion (${kind === "douga" ? "Douga" : "Dokkai"})`,
        `"${title}" dijadwalkan untuk hari ini.`
      );
    } catch {
      flashBadge("!", "#ef4444");
      notify(
        "Gagal Terhubung ke Ngapal Jepang",
        `Pastikan server berjalan di ${serverUrl}`
      );
    }
  }
});

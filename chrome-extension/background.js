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

    try {
      const res = await fetch(`${serverUrl}/api/inbox`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          term,
          sourceUrl: pageUrl,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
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

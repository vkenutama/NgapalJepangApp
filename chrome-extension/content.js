(() => {
  if (window.__ngapalJepangContentLoaded) return;
  window.__ngapalJepangContentLoaded = true;

  const JAPANESE_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF]/;
  const KANJI_REGEX = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/;
  const HOST_ID = "ngapal-jepang-bubble-host";
  const TOAST_ID = "ngapal-jepang-toast-host";

  let bubbleEnabled = true;
  let autoReading = true;
  let disabledHosts = [];
  let hostEl = null;
  let shadow = null;
  let toastHostEl = null;
  let selectionTimer = null;
  let currentTerm = "";
  let currentContext = "";
  let includeContext = true;
  let showDetailInputs = false;
  let lookupToken = 0;

  function currentHostname() {
    try {
      return window.location.hostname || "";
    } catch {
      return "";
    }
  }

  function isActiveOnPage() {
    if (!bubbleEnabled) return false;
    const host = currentHostname();
    if (host && disabledHosts.includes(host)) return false;
    return true;
  }

  async function loadSettings() {
    try {
      const res = await chrome.storage.sync.get([
        "bubbleEnabled",
        "autoReading",
        "disabledHosts",
      ]);
      bubbleEnabled = res.bubbleEnabled !== false;
      autoReading = res.autoReading !== false;
      disabledHosts = Array.isArray(res.disabledHosts) ? res.disabledHosts : [];
    } catch {
      bubbleEnabled = true;
      autoReading = true;
      disabledHosts = [];
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    if (changes.bubbleEnabled) {
      bubbleEnabled = changes.bubbleEnabled.newValue !== false;
    }
    if (changes.autoReading) {
      autoReading = changes.autoReading.newValue !== false;
    }
    if (changes.disabledHosts) {
      disabledHosts = Array.isArray(changes.disabledHosts.newValue)
        ? changes.disabledHosts.newValue
        : [];
    }
    if (!isActiveOnPage()) {
      removeBubble();
    }
  });

  function isEditableTarget(node) {
    if (!node) return false;
    const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    if (!el || !(el instanceof Element)) return false;
    if (el.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']")) {
      return true;
    }
    return false;
  }

  function extractContextSentence(range, term) {
    try {
      let node = range.commonAncestorContainer;
      if (node.nodeType === Node.TEXT_NODE) {
        node = node.parentElement;
      }
      const blockTags = new Set([
        "P",
        "LI",
        "TD",
        "TH",
        "BLOCKQUOTE",
        "H1",
        "H2",
        "H3",
        "H4",
        "H5",
        "H6",
        "FIGCAPTION",
        "ARTICLE",
        "SECTION",
        "DIV",
      ]);

      let container = node;
      while (container && container !== document.body) {
        if (
          blockTags.has(container.tagName) &&
          (container.textContent || "").trim().length >= term.length
        ) {
          break;
        }
        container = container.parentElement;
      }

      const raw = ((container && container.textContent) || "")
        .replace(/\s+/g, " ")
        .trim();
      if (!raw || raw.length > 2500) return "";

      const parts = raw
        .split(/(?<=[。！？!?])|(?<=\.)\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const match = parts.find((part) => part.includes(term));
      let sentence = match || raw;

      if (sentence.length > 220) {
        const idx = sentence.indexOf(term);
        if (idx >= 0) {
          const start = Math.max(0, idx - 70);
          const end = Math.min(sentence.length, idx + term.length + 110);
          sentence =
            (start > 0 ? "…" : "") +
            sentence.slice(start, end).trim() +
            (end < sentence.length ? "…" : "");
        } else {
          sentence = sentence.slice(0, 220).trim() + "…";
        }
      }

      if (sentence === term) return "";
      return sentence;
    } catch {
      return "";
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function masteryLabel(stage) {
    switch (stage) {
      case 1:
        return "Pengenalan";
      case 2:
        return "Mengingat";
      case 3:
        return "Dikuasai";
      default:
        return "Baru";
    }
  }

  function removeBubble() {
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
      shadow = null;
    }
  }

  function ensureBubbleHost() {
    if (hostEl && document.documentElement.contains(hostEl)) {
      return shadow;
    }
    removeBubble();
    hostEl = document.createElement("div");
    hostEl.id = HOST_ID;
    hostEl.style.cssText =
      "all: initial; position: fixed; z-index: 2147483647; top: 0; left: 0; pointer-events: none;";
    shadow = hostEl.attachShadow({ mode: "open" });
    document.documentElement.appendChild(hostEl);
    return shadow;
  }

  function positionCard(cardEl, rect) {
    const pad = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardRect = cardEl.getBoundingClientRect();

    let top = rect.bottom + 8;
    if (top + cardRect.height > vh - pad) {
      const aboveTop = rect.top - cardRect.height - 8;
      top = aboveTop >= pad ? aboveTop : Math.max(pad, vh - cardRect.height - pad);
    }

    let left = rect.left;
    if (left + cardRect.width > vw - pad) {
      left = Math.max(pad, vw - cardRect.width - pad);
    }
    if (left < pad) left = pad;

    cardEl.style.top = `${Math.round(top)}px`;
    cardEl.style.left = `${Math.round(left)}px`;
  }

  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props || {})) {
      if (val === undefined || val === null || val === false) continue;
      if (key === "className") {
        node.className = val;
      } else if (key === "text") {
        node.textContent = String(val);
      } else if (key === "checked") {
        node.checked = Boolean(val);
      } else if (key === "style" && typeof val === "string") {
        node.style.cssText = val;
      } else {
        node.setAttribute(key, String(val));
      }
    }
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      node.appendChild(
        typeof child === "string" || typeof child === "number"
          ? document.createTextNode(String(child))
          : child
      );
    }
    return node;
  }

  function renderBubble(rect) {
    const root = ensureBubbleHost();
    const hostName = currentHostname();
    const hasContext = currentContext.length > 0;

    const styleEl = document.createElement("style");
    styleEl.textContent = `
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .card {
          position: fixed;
          pointer-events: auto;
          width: 312px;
          max-width: calc(100vw - 20px);
          background: #14161d;
          color: #f4f4f5;
          border: 1px solid #2c303d;
          border-radius: 14px;
          box-shadow: 0 18px 42px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(251, 191, 36, 0.08);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12.5px;
          line-height: 1.45;
          overflow: hidden;
          animation: ngapal-pop 140ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes ngapal-pop {
          from { opacity: 0; transform: translateY(4px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 10px 12px 8px;
          background: #1a1d26;
          border-bottom: 1px solid #272a35;
        }
        .term-wrap {
          display: flex;
          align-items: center;
          gap: 7px;
          min-width: 0;
        }
        .logo-dot {
          width: 20px;
          height: 20px;
          border-radius: 6px;
          background: #fbbf24;
          color: #18181b;
          font-weight: 800;
          font-size: 11px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .term-text {
          font-size: 15px;
          font-weight: 700;
          color: #fafafa;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .close-btn {
          background: transparent;
          border: none;
          color: #a1a1aa;
          width: 24px;
          height: 24px;
          border-radius: 6px;
          font-size: 16px;
          line-height: 1;
          cursor: pointer;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .close-btn:hover {
          background: #272a35;
          color: #f4f4f5;
        }
        .body {
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 9px;
        }
        .status-box {
          background: #181a22;
          border: 1px solid #272a35;
          border-radius: 10px;
          padding: 8px 10px;
          font-size: 12px;
        }
        .status-loading {
          color: #a1a1aa;
          font-size: 11.5px;
        }
        .pill-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          margin-bottom: 4px;
        }
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 10.5px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 999px;
        }
        .pill-deck {
          background: rgba(16, 185, 129, 0.16);
          color: #6ee7b7;
          border: 1px solid rgba(16, 185, 129, 0.35);
        }
        .pill-inbox {
          background: rgba(251, 191, 36, 0.15);
          color: #fcd34d;
          border: 1px solid rgba(251, 191, 36, 0.35);
        }
        .pill-new {
          background: rgba(161, 161, 170, 0.12);
          color: #a1a1aa;
          border: 1px solid rgba(161, 161, 170, 0.25);
        }
        .pill-err {
          background: rgba(239, 68, 68, 0.14);
          color: #fca5a5;
          border: 1px solid rgba(239, 68, 68, 0.3);
        }
        .meta-tag {
          font-size: 10.5px;
          color: #a1a1aa;
        }
        .match-reading {
          font-size: 12px;
          color: #fbbf24;
          font-weight: 600;
        }
        .match-meaning {
          font-size: 12px;
          color: #e4e4e7;
          margin-top: 2px;
        }
        .match-sub {
          font-size: 11px;
          color: #a1a1aa;
          margin-top: 4px;
          padding-top: 4px;
          border-top: 1px dashed #272a35;
        }
        .ctx-box {
          background: #181a22;
          border: 1px solid #272a35;
          border-radius: 9px;
          padding: 7px 9px;
        }
        .ctx-toggle {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11px;
          font-weight: 600;
          color: #d4d4d8;
          cursor: pointer;
          user-select: none;
        }
        .ctx-toggle input {
          accent-color: #fbbf24;
          cursor: pointer;
        }
        .ctx-text {
          margin-top: 4px;
          font-size: 11.5px;
          color: #a1a1aa;
          line-height: 1.4;
          max-height: 54px;
          overflow-y: auto;
        }
        .detail-toggle {
          background: none;
          border: none;
          color: #a1a1aa;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          text-align: left;
          padding: 0;
        }
        .detail-toggle:hover {
          color: #fbbf24;
        }
        .detail-fields {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .detail-fields.hidden {
          display: none;
        }
        .input {
          width: 100%;
          background: #18181b;
          border: 1px solid #2e323e;
          border-radius: 8px;
          padding: 6px 8px;
          color: #f4f4f5;
          font-size: 12px;
          outline: none;
        }
        .input:focus {
          border-color: #fbbf24;
        }
        .actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 7px;
        }
        .btn {
          border: none;
          border-radius: 9px;
          padding: 8px 10px;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: filter 120ms ease, transform 80ms ease;
        }
        .btn:hover:not(:disabled) {
          filter: brightness(1.06);
        }
        .btn:active:not(:disabled) {
          transform: scale(0.98);
        }
        .btn:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
        .btn-kotoba {
          background: #fbbf24;
          color: #18181b;
        }
        .btn-bunpou {
          background: #272a35;
          color: #f4f4f5;
          border: 1px solid #3a3f4e;
        }
        .save-msg {
          font-size: 11.5px;
          font-weight: 600;
          padding: 6px 8px;
          border-radius: 8px;
        }
        .save-msg.ok {
          background: rgba(16, 185, 129, 0.16);
          color: #6ee7b7;
          border: 1px solid rgba(16, 185, 129, 0.3);
        }
        .save-msg.err {
          background: rgba(239, 68, 68, 0.15);
          color: #fca5a5;
          border: 1px solid rgba(239, 68, 68, 0.3);
        }
        .save-msg.hidden {
          display: none;
        }
        .footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 7px 12px;
          background: #101218;
          border-top: 1px solid #222530;
          font-size: 10.5px;
          color: #71717a;
        }
        .mute-btn {
          background: none;
          border: none;
          color: #71717a;
          font-size: 10.5px;
          cursor: pointer;
        }
        .mute-btn:hover {
          color: #fca5a5;
          text-decoration: underline;
        }
        .auto-reading-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          background: rgba(251, 191, 36, 0.08);
          border: 1px solid rgba(251, 191, 36, 0.25);
          border-radius: 8px;
          padding: 5px 8px;
          font-size: 11.5px;
        }
        .auto-reading-row.hidden {
          display: none;
        }
        .auto-reading-val {
          color: #fcd34d;
          font-weight: 700;
        }
        .auto-reading-src {
          font-size: 10px;
          color: #a1a1aa;
          text-transform: uppercase;
        }
      `;

    const card = h(
      "div",
      { className: "card", id: "bubble-card" },
      h(
        "div",
        { className: "header" },
        h(
          "div",
          { className: "term-wrap" },
          h("span", { className: "logo-dot", text: "覚" }),
          h("span", { className: "term-text", title: currentTerm, text: currentTerm })
        ),
        h("button", {
          type: "button",
          className: "close-btn",
          id: "close-btn",
          "aria-label": "Tutup",
          text: "×",
        })
      ),
      h(
        "div",
        { className: "body" },
        h(
          "div",
          { className: "status-box", id: "status-box" },
          h("div", { className: "status-loading", text: "Memeriksa di Ngapal Jepang…" })
        ),
        h(
          "div",
          {
            className: `auto-reading-row ${autoReading && KANJI_REGEX.test(currentTerm) ? "" : "hidden"}`,
            id: "auto-reading-row",
          },
          h("span", { className: "auto-reading-val", id: "auto-reading-val", text: "Membuat cara baca…" }),
          h("span", { className: "auto-reading-src", id: "auto-reading-src" })
        ),
        hasContext
          ? h(
              "div",
              { className: "ctx-box" },
              h(
                "label",
                { className: "ctx-toggle" },
                h("input", { type: "checkbox", id: "ctx-check", checked: includeContext }),
                h("span", { text: "Sertakan kalimat konteks" })
              ),
              h("div", { className: "ctx-text", text: currentContext })
            )
          : null,
        h("button", {
          type: "button",
          className: "detail-toggle",
          id: "detail-toggle",
          text: showDetailInputs
            ? "▾ Sembunyikan bacaan & arti"
            : "▸ Tambah cara baca / arti (opsional)",
        }),
        h(
          "div",
          {
            className: `detail-fields ${showDetailInputs ? "" : "hidden"}`,
            id: "detail-fields",
          },
          h("input", {
            type: "text",
            className: "input",
            id: "input-reading",
            placeholder: "Cara baca / koneksi (opsional)",
          }),
          h("input", {
            type: "text",
            className: "input",
            id: "input-meaning",
            placeholder: "Arti singkat (opsional)",
          })
        ),
        h(
          "div",
          { className: "actions" },
          h("button", { type: "button", className: "btn btn-kotoba", id: "save-kotoba", text: "+ Kotoba" }),
          h("button", { type: "button", className: "btn btn-bunpou", id: "save-bunpou", text: "+ Bunpou" })
        ),
        h("div", { className: "save-msg hidden", id: "save-msg" })
      ),
      h(
        "div",
        { className: "footer" },
        h("span", { text: "Alt+S: Simpan cepat" }),
        hostName
          ? h("button", {
              type: "button",
              className: "mute-btn",
              id: "mute-site",
              text: `Matikan di ${hostName}`,
            })
          : h("span")
      )
    );

    root.replaceChildren(styleEl, card);
    positionCard(card, rect);

    const stopEvents = [
      "pointerdown",
      "pointerup",
      "mousedown",
      "mouseup",
      "click",
      "dblclick",
      "touchstart",
      "touchend",
      "contextmenu",
    ];
    for (const evtName of stopEvents) {
      card.addEventListener(evtName, (e) => {
        e.stopPropagation();
        if (evtName === "mousedown" || evtName === "pointerdown") {
          const target = e.target;
          const isInput =
            target instanceof Element &&
            Boolean(target.closest("input, textarea, select, label"));
          if (!isInput) {
            // Prevent stealing focus from host-page modals/popovers
            e.preventDefault();
          }
        }
      });
    }

    card.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        removeBubble();
        return;
      }
      e.stopPropagation();
    });
    card.addEventListener("keyup", (e) => {
      e.stopPropagation();
    });

    root.getElementById("close-btn").addEventListener("click", removeBubble);

    const ctxCheck = root.getElementById("ctx-check");
    if (ctxCheck) {
      ctxCheck.addEventListener("change", (e) => {
        includeContext = Boolean(e.target.checked);
      });
    }

    const detailToggle = root.getElementById("detail-toggle");
    const detailFields = root.getElementById("detail-fields");
    detailToggle.addEventListener("click", () => {
      showDetailInputs = !showDetailInputs;
      detailFields.classList.toggle("hidden", !showDetailInputs);
      detailToggle.textContent = showDetailInputs
        ? "▾ Sembunyikan bacaan & arti"
        : "▸ Tambah cara baca / arti (opsional)";
    });

    root.getElementById("save-kotoba").addEventListener("click", () => handleSave("kotoba"));
    root.getElementById("save-bunpou").addEventListener("click", () => handleSave("bunpou"));

    const muteBtn = root.getElementById("mute-site");
    if (muteBtn && hostName) {
      muteBtn.addEventListener("click", async () => {
        const next = Array.from(new Set([...disabledHosts, hostName]));
        disabledHosts = next;
        await chrome.storage.sync.set({ disabledHosts: next });
        removeBubble();
        showPageToast(`Floating bubble dimatikan di ${hostName}`, "info");
      });
    }
  }

  function renderLookupResult(resp, token) {
    if (token !== lookupToken || !shadow) return;
    const box = shadow.getElementById("status-box");
    if (!box) return;

    if (!resp || !resp.ok) {
      box.replaceChildren(
        h("div", { className: "pill-row" }, h("span", { className: "pill pill-err", text: "Server offline" })),
        h("div", { className: "meta-tag", text: "Jalankan Ngapal Jepang untuk deteksi & simpan." })
      );
      return;
    }

    const { notes = [], inbox = [] } = resp.data || {};
    if (notes.length > 0) {
      const top = notes[0];
      const badgeLabel = top.exact ? "✓ Sudah di Deck" : "≈ Mirip di Deck";
      box.replaceChildren(
        h(
          "div",
          { className: "pill-row" },
          h("span", { className: "pill pill-deck", text: badgeLabel }),
          h("span", { className: "meta-tag", text: `${top.deckName} · ${masteryLabel(top.masteryStage)}` })
        ),
        h("div", {
          className: "match-reading",
          text: top.reading ? `${top.term}【${top.reading}】` : top.term,
        }),
        top.meaning ? h("div", { className: "match-meaning", text: top.meaning }) : null,
        inbox.length > 0
          ? h("div", { className: "match-sub", text: `Juga ada di Bookmark (${inbox[0].status})` })
          : null
      );
      return;
    }

    if (inbox.length > 0) {
      const top = inbox[0];
      const statusText = top.status === "promoted" ? "Dipromosikan" : "Pending";
      box.replaceChildren(
        h(
          "div",
          { className: "pill-row" },
          h("span", { className: "pill pill-inbox", text: "★ Sudah di Bookmark" }),
          h("span", { className: "meta-tag", text: `${top.kind.toUpperCase()} · ${statusText}` })
        ),
        h("div", {
          className: "match-reading",
          text: top.reading ? `${top.term}【${top.reading}】` : top.term,
        }),
        top.meaning ? h("div", { className: "match-meaning", text: top.meaning }) : null
      );
      return;
    }

    box.replaceChildren(
      h("div", { className: "pill-row" }, h("span", { className: "pill pill-new", text: "Belum ada di Ngapal Jepang" })),
      h("div", { className: "meta-tag", text: "Siap disimpan ke Bookmark." })
    );
  }

  async function handleSave(kind) {
    if (!shadow || !currentTerm) return;
    const kotobaBtn = shadow.getElementById("save-kotoba");
    const bunpouBtn = shadow.getElementById("save-bunpou");
    const msgEl = shadow.getElementById("save-msg");
    const reading = (shadow.getElementById("input-reading")?.value || "").trim();
    const meaning = (shadow.getElementById("input-meaning")?.value || "").trim();

    kotobaBtn.disabled = true;
    bunpouBtn.disabled = true;

    try {
      const resp = await chrome.runtime.sendMessage({
        type: "SAVE_BOOKMARK",
        payload: {
          kind,
          term: currentTerm,
          reading,
          meaning,
          example: includeContext ? currentContext : "",
          sourceUrl: window.location.href,
        },
      });

      if (!resp || !resp.ok) {
        throw new Error(resp?.error || "Gagal menyimpan");
      }

      msgEl.textContent = `✓ Tersimpan ke Bookmark (${kind === "bunpou" ? "Bunpou" : "Kotoba"})`;
      msgEl.className = "save-msg ok";

      const token = ++lookupToken;
      const lookupResp = await chrome.runtime.sendMessage({
        type: "LOOKUP_TERM",
        term: currentTerm,
      });
      renderLookupResult(lookupResp, token);
    } catch (err) {
      msgEl.textContent = `✕ ${err.message || "Gagal terhubung ke Ngapal Jepang"}`;
      msgEl.className = "save-msg err";
    } finally {
      if (shadow) {
        if (kotobaBtn) kotobaBtn.disabled = false;
        if (bunpouBtn) bunpouBtn.disabled = false;
      }
    }
  }

  function showPageToast(message, variant = "ok") {
    if (toastHostEl) toastHostEl.remove();
    toastHostEl = document.createElement("div");
    toastHostEl.id = TOAST_ID;
    toastHostEl.style.cssText =
      "all: initial; position: fixed; bottom: 20px; right: 20px; z-index: 2147483647; pointer-events: none;";
    const s = toastHostEl.attachShadow({ mode: "open" });
    const bg = variant === "err" ? "#7f1d1d" : variant === "info" ? "#27272a" : "#064e3b";
    const border = variant === "err" ? "#ef4444" : variant === "info" ? "#52525b" : "#10b981";
    const toastEl = h("div", {
      style: `
        background: ${bg};
        color: #f4f4f5;
        border: 1px solid ${border};
        border-radius: 10px;
        padding: 9px 14px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 12.5px;
        font-weight: 600;
        box-shadow: 0 12px 28px rgba(0,0,0,0.45);
      `,
      text: message,
    });
    s.replaceChildren(toastEl);
    document.documentElement.appendChild(toastHostEl);
    setTimeout(() => {
      if (toastHostEl) {
        toastHostEl.remove();
        toastHostEl = null;
      }
    }, 2400);
  }

  async function processSelection() {
    if (!isActiveOnPage()) return;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;

    if (isEditableTarget(sel.anchorNode) || isEditableTarget(sel.focusNode)) {
      return;
    }

    const text = sel.toString().trim();
    if (!text || text.length > 100 || !JAPANESE_REGEX.test(text)) {
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;

    currentTerm = text;
    currentContext = extractContextSentence(range, text);
    includeContext = true;
    showDetailInputs = false;

    renderBubble(rect);

    const token = ++lookupToken;
    const lookupPromise = chrome.runtime
      .sendMessage({ type: "LOOKUP_TERM", term: currentTerm })
      .then((resp) => renderLookupResult(resp, token))
      .catch(() => renderLookupResult({ ok: false }, token));

    if (autoReading && KANJI_REGEX.test(currentTerm)) {
      chrome.runtime
        .sendMessage({
          type: "GENERATE_READING",
          term: currentTerm,
          example: currentContext,
        })
        .then((resp) => {
          if (token !== lookupToken || !shadow) return;
          const row = shadow.getElementById("auto-reading-row");
          const valEl = shadow.getElementById("auto-reading-val");
          const srcEl = shadow.getElementById("auto-reading-src");
          const inputEl = shadow.getElementById("input-reading");
          const reading = resp?.ok ? (resp.data?.reading || "").trim() : "";
          const source = resp?.ok ? resp.data?.source : null;
          if (!reading) {
            if (row) row.classList.add("hidden");
            return;
          }
          if (valEl) valEl.textContent = `Bacaan: ${reading}`;
          if (srcEl) {
            srcEl.textContent =
              source === "db" ? "DB" : source === "gemini" ? "AI" : source === "jisho" ? "Jisho" : "";
          }
          if (inputEl && !inputEl.value.trim()) {
            inputEl.value = reading;
          }
        })
        .catch(() => {
          if (token !== lookupToken || !shadow) return;
          const row = shadow.getElementById("auto-reading-row");
          if (row) row.classList.add("hidden");
        });
    }

    await lookupPromise;
  }

  document.addEventListener(
    "mousedown",
    (e) => {
      if (hostEl && e.composedPath().includes(hostEl)) return;
      removeBubble();
    },
    true
  );

  document.addEventListener("mouseup", (e) => {
    if (hostEl && e.composedPath().includes(hostEl)) return;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(processSelection, 120);
  });

  document.addEventListener("keyup", (e) => {
    if (e.key === "Escape") {
      removeBubble();
      return;
    }
    if (e.shiftKey && e.key.startsWith("Arrow")) {
      clearTimeout(selectionTimer);
      selectionTimer = setTimeout(processSelection, 180);
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "GET_SELECTION_CONTEXT") {
      const sel = window.getSelection();
      const text = (sel ? sel.toString() : "").trim();
      let example = "";
      if (sel && sel.rangeCount > 0 && text) {
        example = extractContextSentence(sel.getRangeAt(0), text);
      }
      sendResponse({
        term: text,
        example,
        sourceUrl: window.location.href,
      });
      return true;
    }

    if (msg?.type === "SHOW_BUBBLE_TOAST") {
      showPageToast(msg.message || "", msg.variant || "ok");
      return false;
    }

    return false;
  });

  loadSettings();
})();

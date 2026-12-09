const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

let mainWindow = null;
let serverProcess = null;
let activePort = 3000;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function getResourceBase() {
  return app.isPackaged ? process.resourcesPath : process.cwd();
}

function getStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "standalone");
  }
  return path.join(process.cwd(), ".next", "standalone");
}

function getTemplateDbPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "template.db");
  }
  return path.join(process.cwd(), "build-resources", "template.db");
}

function ensureUserDatabase() {
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });

  const dbPath = path.join(userDataDir, "ngapal-jepang.db");
  if (!fs.existsSync(dbPath)) {
    const templatePath = getTemplateDbPath();
    if (!fs.existsSync(templatePath)) {
      throw new Error(`Template database tidak ditemukan di: ${templatePath}`);
    }
    fs.copyFileSync(templatePath, dbPath);
  }

  return { userDataDir, dbPath };
}

function checkPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port }, () => {
      server.close(() => resolve(true));
    });
  });
}

async function pickPort() {
  if (await checkPortAvailable(3000)) {
    return 3000;
  }
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen({ host: "127.0.0.1", port: 0 }, () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 3000;
      server.close(() => resolve(port));
    });
  });
}

function waitForServer(port, timeoutMs = 30000) {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    const probe = () => {
      if (isQuitting) {
        reject(new Error("Aplikasi ditutup sebelum server siap."));
        return;
      }

      const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          retry();
        }
      });

      req.on("error", retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };

    const retry = () => {
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`Server Next.js tidak merespons dalam ${timeoutMs / 1000} detik.`));
        return;
      }
      setTimeout(probe, 250);
    };

    probe();
  });
}

function startNextServer(port, userDataDir, dbPath) {
  const standaloneDir = getStandaloneDir();
  const serverEntry = path.join(standaloneDir, "server.js");

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Next.js standalone server tidak ditemukan di: ${serverEntry}`);
  }

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    DATABASE_URL: `file:${dbPath}`,
    NGAPAL_DATA_DIR: userDataDir,
  };

  const child = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  const logPath = path.join(userDataDir, "server.log");
  const logStream = fs.createWriteStream(logPath, { flags: "a" });
  child.stdout?.pipe(logStream);
  child.stderr?.pipe(logStream);

  child.on("exit", (code) => {
    if (!isQuitting && code !== 0 && code !== null) {
      dialog.showErrorBox(
        "Ngapal Jepang — Server Berhenti",
        `Server lokal berhenti tiba-tiba (kode ${code}).\nLihat log di:\n${logPath}`
      );
      app.quit();
    }
  });

  return child;
}

function stopServer() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill();
    } catch {
      // Ignore kill errors on shutdown
    }
    serverProcess = null;
  }
}

function buildAppMenu() {
  const resourceBase = getResourceBase();
  const userDataDir = app.getPath("userData");
  const extensionDir = path.join(resourceBase, "chrome-extension");
  const mcpDir = path.join(resourceBase, "mcp");

  const template = [
    {
      label: "Aplikasi",
      submenu: [
        {
          label: "Buka Folder Data & Database",
          click: () => shell.openPath(userDataDir),
        },
        {
          label: "Buka Folder Chrome Extension",
          enabled: fs.existsSync(extensionDir),
          click: () => shell.openPath(extensionDir),
        },
        {
          label: "Buka Folder MCP Server",
          enabled: fs.existsSync(mcpDir),
          click: () => shell.openPath(mcpDir),
        },
        { type: "separator" },
        { role: "reload", label: "Muat Ulang" },
        { role: "forceReload", label: "Muat Ulang Paksa" },
        { role: "toggleDevTools", label: "Developer Tools" },
        { type: "separator" },
        { role: "quit", label: "Keluar" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Tampilan",
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(port) {
  const iconCandidate = path.join(getResourceBase(), "build-resources", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: "Ngapal Jepang",
    autoHideMenuBar: true,
    show: false,
    backgroundColor: "#fafaf9",
    ...(fs.existsSync(iconCandidate) ? { icon: iconCandidate } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const isLocal =
      url.startsWith(`http://127.0.0.1:${port}`) ||
      url.startsWith(`http://localhost:${port}`);
    if (isLocal) {
      return { action: "allow" };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  try {
    buildAppMenu();
    const { userDataDir, dbPath } = ensureUserDatabase();
    activePort = await pickPort();
    serverProcess = startNextServer(activePort, userDataDir, dbPath);
    await waitForServer(activePort);
    createWindow(activePort);
  } catch (err) {
    dialog.showErrorBox(
      "Ngapal Jepang — Gagal Memulai",
      err instanceof Error ? err.message : String(err)
    );
    stopServer();
    app.quit();
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  stopServer();
});

app.on("window-all-closed", () => {
  isQuitting = true;
  stopServer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

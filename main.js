// Ponto de entrada do Electron (`npm start`).
//
// O jogo usa ES Modules e faz fetch() de arquivos locais (data/*.json, all_players.csv).
// Pelo protocolo file:// o Chromium bloqueia esses fetch(), então os arquivos do
// projeto são servidos por um protocolo próprio, app://game/, que se comporta como
// um site normal (igual ao Live Server ou ao GitHub Pages).
const { app, BrowserWindow, protocol, net } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");
const { createVault, handleVault } = require("./desktop/saveVault.js");

const SCHEME = "app";
const HOST = "game";
const ROOT = __dirname;

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

function registerAppProtocol() {
  const vault = createVault();
  protocol.handle(SCHEME, async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/__saves")) {
      const out = handleVault(vault, {
        method: request.method,
        pathname,
        header: request.headers.get("x-corner"),
        body: request.method === "PUT" ? await request.text() : "",
      });
      if (out) return new Response(out.body, { status: out.status, headers: { "content-type": "application/json" } });
    }
    const relative = decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
    const filePath = path.normalize(path.join(ROOT, relative));

    // Não deixa sair da pasta do projeto (ex.: app://game/../../etc).
    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
      return new Response("Forbidden", { status: 403 });
    }
    // Arquivo ausente (ex.: apiKeys.js, que fica fora do git) vira 404, como num servidor web.
    return net.fetch(pathToFileURL(filePath).toString()).catch(
      () => new Response("Not Found", { status: 404 })
    );
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "Corner — Tactical Manager",
    backgroundColor: "#0f172a",
    webPreferences: {
      // squadSync.js usa require("better-sqlite3") quando roda no Electron.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  win.setMenuBarVisibility(false);
  win.loadURL(`${SCHEME}://${HOST}/index.html`);

  // F12 ou Ctrl+Shift+I abre/fecha o DevTools.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F12" || (input.control && input.shift && input.key.toLowerCase() === "i")) {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });
}

app.whenReady().then(() => {
  registerAppProtocol();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

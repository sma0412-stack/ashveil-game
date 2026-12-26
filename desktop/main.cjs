// Desktop wrapper: serves the built game (../dist, copied into the app as ./game) over a private
// app:// scheme so fetch() of the JSON data works, and keeps saves in the app's own storage.
const { app, BrowserWindow, protocol, net, Menu, shell, screen } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const gameDir = app.isPackaged ? path.join(__dirname, "game") : path.join(__dirname, "..", "dist");

function createWindow() {
  // the shape of one screen (480 x 320 logical) and as large as the display allows; the game fits itself
  // to any size, and asks for another shape itself when the player turns on the second screen (F2)
  const area = screen.getPrimaryDisplay().workAreaSize;
  const k = Math.min((area.width * 0.88) / 480, (area.height * 0.88 - 30) / 320);
  const win = new BrowserWindow({
    width: Math.round(480 * k), height: Math.round(320 * k), useContentSize: true, minWidth: 360, minHeight: 270,
    backgroundColor: "#111111", title: "Ashveil",
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.removeMenu?.();
  win.loadURL("app://game/index.html");
  // links open in the browser, never inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, "") || "index.html";
    const file = path.normalize(path.join(gameDir, rel));
    if (!file.startsWith(gameDir)) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: "appMenu" }, { role: "windowMenu" },
      { label: "View", submenu: [{ role: "togglefullscreen" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }] },
    ]));
  }
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => app.quit());

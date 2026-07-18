// Electron 主进程（ESM）：一人公司桌面壳。
// - 开发模式：ELECTRON_START_URL 指向 Vite 开发服务器（默认 http://localhost:5173），与 `npm run dev` 配合。
// - 生产模式：未设置 ELECTRON_START_URL 时，加载同端口 Express（生产构建后托管 dist）。
import electron from 'electron';
const { app, BrowserWindow } = electron;
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const START_URL = process.env.ELECTRON_START_URL || `http://localhost:${PORT}`;
const isDev = !!process.env.ELECTRON_START_URL;

function createWindow() {
  const win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0d1014',
    title: '一人公司 · AI Agent 作战室',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadURL(START_URL);
  if (isDev) win.webContents.openDevTools({ mode: 'detach' });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

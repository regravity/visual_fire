const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const isDev = process.env.NODE_ENV === 'development';

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 640,
    minHeight: 420,
    backgroundColor: '#050202',
    title: 'KROMA — Living Fire',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 14 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

ipcMain.handle('kroma:save-binary', async (_event, payload) => {
  const { defaultName, filters, base64Data } = payload;
  const result = await dialog.showSaveDialog({
    title: 'ファイルを書き出し',
    defaultPath: defaultName,
    filters,
  });

  if (result.canceled || !result.filePath) {
    return { saved: false };
  }

  const buffer = Buffer.from(base64Data, 'base64');
  await fs.writeFile(result.filePath, buffer);
  return { saved: true, filePath: result.filePath };
});

ipcMain.handle('kroma:save-text', async (_event, payload) => {
  const { defaultName, filters, content } = payload;
  const result = await dialog.showSaveDialog({
    title: 'パッチを保存',
    defaultPath: defaultName,
    filters,
  });

  if (result.canceled || !result.filePath) {
    return { saved: false };
  }

  await fs.writeFile(result.filePath, content, 'utf-8');
  return { saved: true, filePath: result.filePath };
});

ipcMain.handle('kroma:open-patch', async () => {
  const result = await dialog.showOpenDialog({
    title: 'パッチファイルを開く',
    properties: ['openFile'],
    filters: [
      { name: 'KROMA Patch', extensions: ['json'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const filePath = result.filePaths[0];
  const content = await fs.readFile(filePath, 'utf-8');
  return { canceled: false, filePath, content };
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

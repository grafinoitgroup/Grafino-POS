const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

let mainWindow = null;

function isAllowedSenderFrame(event) {
  const senderUrl = event?.senderFrame?.url;
  if (typeof senderUrl !== 'string' || !senderUrl) {
    return false;
  }
  if (senderUrl.startsWith('file://')) {
    return true;
  }
  try {
    const parsed = new URL(senderUrl);
    if (parsed.origin === 'https://grafino-pos.pages.dev') {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function createWindow() {
  Menu.setApplicationMenu(null);

  const iconPath = path.join(__dirname, '..', 'build', 'icon.ico');

  mainWindow = new BrowserWindow({
    title: 'Grafino POS',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  // Open only https:// external URLs (such as WhatsApp share links) in the default OS browser and always deny popups
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore invalid URLs
    }
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.maximize();
    mainWindow.show();
  });

  const LIVE_APP_URL = 'https://grafino-pos.pages.dev';
  const LOCAL_FALLBACK_FILE = path.join(__dirname, '..', 'dist', 'index.html');
  let loadedLocalFallback = false;

  const loadLocalFallback = () => {
    if (loadedLocalFallback || !mainWindow || mainWindow.isDestroyed()) return;
    loadedLocalFallback = true;
    mainWindow.loadFile(LOCAL_FALLBACK_FILE).catch((err) => {
      console.error('Failed to load local fallback dist/index.html:', err);
    });
  };

  // Automatically fall back to bundled offline dist/index.html when the PC has no internet
  mainWindow.webContents.on(
    'did-fail-load',
    (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      if (typeof validatedURL === 'string' && validatedURL.startsWith('file://')) return;
      loadLocalFallback();
    }
  );

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (!app.isPackaged && devServerUrl) {
    mainWindow.loadURL(devServerUrl).catch(() => loadLocalFallback());
  } else {
    mainWindow.loadURL(LIVE_APP_URL).catch(() => loadLocalFallback());
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// List all OS-installed printers via Chromium/Electron native print API
ipcMain.handle('pos:get-printers', async (event) => {
  if (!isAllowedSenderFrame(event)) {
    return [];
  }
  const targetWindow = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!targetWindow || targetWindow.isDestroyed()) {
    return [];
  }
  return targetWindow.webContents.getPrintersAsync();
});

// Silently print standalone HTML on a hidden BrowserWindow with zero print dialogs
ipcMain.handle('pos:print-silent', async (event, payload = {}) => {
  if (!isAllowedSenderFrame(event)) {
    return { ok: false, error: 'Unauthorized print request origin.' };
  }

  const { html, printerName, pageWidthMm, pageHeightMm } = payload || {};
  if (typeof html !== 'string' || !html.trim()) {
    return { ok: false, error: 'Print HTML payload is empty.' };
  }

  let tempDir = null;
  let tempPath = null;
  try {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'grafino-print-'));
    tempPath = path.join(tempDir, 'document.html');
    await fs.promises.writeFile(tempPath, html, 'utf8');
  } catch (err) {
    if (tempDir) {
      fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to prepare print document.',
    };
  }

  return new Promise((resolve) => {
    let settled = false;
    let printDelayTimer = null;
    const printWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        javascript: false,
      },
    });

    printWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (printDelayTimer) {
        clearTimeout(printDelayTimer);
        printDelayTimer = null;
      }
      if (!printWin.isDestroyed()) {
        printWin.close();
      }
      if (tempDir) {
        const dirToRemove = tempDir;
        tempDir = null;
        fs.promises.rm(dirToRemove, { recursive: true, force: true }).catch(() => {});
      }
      resolve(result);
    };

    const timeoutTimer = setTimeout(() => {
      finish({ ok: false, error: 'Print timed out' });
    }, 20_000);

    printWin.once('closed', () => {
      finish({ ok: false, error: 'Print window was closed before printing.' });
    });

    printWin.webContents.once('did-fail-load', (_e, _errorCode, errorDescription) => {
      finish({
        ok: false,
        error: errorDescription || 'Failed to render print document.',
      });
    });

    printWin.webContents.once('did-finish-load', () => {
      const printOptions = {
        silent: true,
        printBackground: true,
        deviceName: typeof printerName === 'string' ? printerName.trim() : '',
        margins: { marginType: 'none' },
      };

      // Pass exact micron dimensions when both width and height are provided (e.g. labels / A4)
      if (
        typeof pageWidthMm === 'number' &&
        pageWidthMm > 0 &&
        typeof pageHeightMm === 'number' &&
        pageHeightMm > 0
      ) {
        printOptions.pageSize = {
          width: Math.max(1000, Math.round(pageWidthMm * 1000)),
          height: Math.max(1000, Math.round(pageHeightMm * 1000)),
        };
      }

      // Brief tick so inline SVG / images paint cleanly before spooling
      printDelayTimer = setTimeout(() => {
        if (settled || printWin.isDestroyed()) {
          finish({ ok: false, error: 'Print window was closed before printing.' });
          return;
        }
        printWin.webContents.print(printOptions, (success, failureReason) => {
          if (success) {
            finish({ ok: true });
          } else {
            finish({
              ok: false,
              error: failureReason || 'Silent printing failed.',
            });
          }
        });
      }, 60);
    });

    printWin.loadFile(tempPath).catch((err) => {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load print content.',
      });
    });
  });
});

app.whenReady().then(() => {
  app.setAppUserModelId('com.grafinopos.desktop');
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

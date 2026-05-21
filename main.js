// main.js - Journal（无边框版）
const { app, BrowserWindow, Tray, Menu, globalShortcut, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

// ========== 获取图标（优先使用 icon.png）==========
function getIcon() {
  const iconPath = path.join(__dirname, 'icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  // 如果没有 icon.png，动态生成 SVG 图标
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <circle cx="32" cy="32" r="30" fill="#FF8C42" stroke="white" stroke-width="2"/>
      <text x="32" y="44" font-size="28" text-anchor="middle" fill="white" font-family="Arial">👑</text>
    </svg>
  `;
  return nativeImage.createFromDataURL(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
}

// ========== 全局变量 ==========
let mainWindow = null;
let tray = null;
let reminderWindow = null;
let toastWindow = null;
let sitReminderTimer = null;
let shrugReminderTimer = null;
let mouseIgnoreEnabled = false;

// ========== 通用 HTML 转义 ==========
function escapeHtml(str) {
  return str.replace(/[&<>]/g, function(m) {
    if (m === '&') return '&amp;';
    if (m === '<') return '&lt;';
    if (m === '>') return '&gt;';
    return m;
  });
}

// ========== 美化提示弹窗 ==========
function showToastWindow(message, durationMs = 2000) {
  if (toastWindow && !toastWindow.isDestroyed()) toastWindow.destroy();
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = 260;
  const winHeight = 44;
  const x = width - winWidth - 20;
  const y = height - winHeight - 20;

  toastWindow = new BrowserWindow({
    width: winWidth, height: winHeight, x, y,
    alwaysOnTop: true, frame: false, movable: false, resizable: false,
    skipTaskbar: true, transparent: true, backgroundColor: '#00000000',
    webPreferences: { nodeIntegration: false, contextIsolation: true },
    closable: false, minimizable: false, maximizable: false
  });

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"><style>
      body { margin: 0; padding: 0; background: transparent; font-family: system-ui; display: flex; align-items: center; justify-content: center; height: 100vh; }
      .toast { background: rgba(30,30,40,0.85); backdrop-filter: blur(12px); border-radius: 30px; padding: 8px 20px; color: white; font-size: 14px; font-weight: 500; box-shadow: 0 6px 16px rgba(0,0,0,0.12); white-space: nowrap; }
    </style></head>
    <body><div class="toast">${escapeHtml(message)}</div></body>
    </html>
  `;
  toastWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  toastWindow.setVisibleOnAllWorkspaces(true);
  toastWindow.show();
  setTimeout(() => {
    if (toastWindow && !toastWindow.isDestroyed()) toastWindow.destroy();
  }, durationMs);
}

// ========== 创建主窗口（无边框）==========
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 680,
    show: true,           // 直接显示，不用等到 ready-to-show
    frame: false,         // 无边框（无原生标题栏）
    roundedCorners: true,
    titleBarStyle: 'hidden',
    resizable: true,      // 可调整大小（通过鼠标拖拽窗口边缘）
    movable: true,        // 可移动（通过页面内的拖动区域）
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false},
    icon: getIcon()
  });

  mainWindow.loadFile('index.html');
  
  // 确保窗口正常显示
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // 关闭事件：隐藏到托盘而不是退出
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

// ========== 系统托盘 ==========
function updateTrayMenu() {
  if (!tray) return;
  const menuTemplate = [
    { label: '显示Journal', click: () => { if (mainWindow) mainWindow.show(); } },
    { type: 'separator' },
    { 
      label: mouseIgnoreEnabled ? '✅ 鼠标穿透已开启' : '❌ 鼠标穿透已关闭',
      click: () => toggleMouseIgnore()
    },
    { type: 'separator' },
    { label: '退出', click: () => { app.isQuitting = true; app.quit(); } }
  ];
  const contextMenu = Menu.buildFromTemplate(menuTemplate);
  tray.setContextMenu(contextMenu);
}

function createTray() {
  tray = new Tray(getIcon());
  tray.setToolTip('Journal');
  updateTrayMenu();
  tray.on('click', () => {
    if (mainWindow) {
      mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
    }
  });
}

// ========== 切换鼠标穿透模式 ==========
function toggleMouseIgnore() {
  if (!mainWindow) return;
  mouseIgnoreEnabled = !mouseIgnoreEnabled;
  mainWindow.setIgnoreMouseEvents(mouseIgnoreEnabled, { forward: true });
  updateTrayMenu();
  const statusText = mouseIgnoreEnabled ? '✅ 鼠标穿透已开启' : '❌ 鼠标穿透已关闭';
  showToastWindow(statusText, 2000);
  console.log(`鼠标穿透模式: ${mouseIgnoreEnabled ? '开启' : '关闭'}`);
}

// ========== 提醒弹窗 ==========
function createReminderWindow(title, message, durationMs = 5 * 60 * 1000) {
  if (reminderWindow && !reminderWindow.isDestroyed()) reminderWindow.destroy();
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = 360;
  const winHeight = 160;
  const x = width - winWidth - 20;
  const y = height - winHeight - 20;
  reminderWindow = new BrowserWindow({
    width: winWidth, height: winHeight, x, y,
    alwaysOnTop: true, frame: false, movable: true, resizable: false,
    skipTaskbar: true, transparent: true, backgroundColor: '#00000000',
    webPreferences: { nodeIntegration: false, contextIsolation: true },
    closable: false, minimizable: false, maximizable: false
  });
  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"><style>
      body { margin: 0; padding: 0; background: rgba(20,20,30,0.92); border-radius: 16px; backdrop-filter: blur(8px); font-family: system-ui; color: white; display: flex; align-items: center; justify-content: center; height: 100vh; text-align: center; -webkit-app-region: drag; cursor: move; }
      .content { padding: 20px; }
      h3 { margin: 0 0 12px; font-size: 20px; }
      p { margin: 0; font-size: 16px; opacity: 0.9; }
    </style></head>
    <body><div class="content"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p></div></body>
    </html>
  `;
  reminderWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  reminderWindow.setVisibleOnAllWorkspaces(true);
  reminderWindow.show();
  setTimeout(() => {
    if (reminderWindow && !reminderWindow.isDestroyed()) reminderWindow.destroy();
  }, durationMs);
}

// ========== 启动定时提醒 ==========
function startReminders() {
  if (sitReminderTimer) clearInterval(sitReminderTimer);
  if (shrugReminderTimer) clearInterval(shrugReminderTimer);
  sitReminderTimer = setInterval(() => {
    createReminderWindow('久坐提醒', '起来，不愿做奴隶的人们！');
  }, 30 * 60 * 1000);
  shrugReminderTimer = setInterval(() => {
    createReminderWindow('体态提醒', '不要耸肩');
  }, 60 * 60 * 1000);
}

// ========== 全局快捷键 ==========
function registerShortcuts() {
  globalShortcut.register('Alt+`', () => {
    if (mainWindow) {
      mainWindow.isVisible() ? mainWindow.hide() : (mainWindow.show(), mainWindow.focus());
    }
  });
  globalShortcut.register('Ctrl+Shift+W', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      let opacity = mainWindow.getOpacity();
      mainWindow.setOpacity(Math.min(1, opacity + 0.1));
    }
  });
  globalShortcut.register('Ctrl+Shift+S', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      let opacity = mainWindow.getOpacity();
      mainWindow.setOpacity(Math.max(0.3, opacity - 0.1));
    }
  });
  globalShortcut.register('Ctrl+Shift+A', () => toggleMouseIgnore());
}

// ========== 应用生命周期 ==========
app.whenReady().then(() => {
  createMainWindow();
  createTray();
  startReminders();
  registerShortcuts();
  app.setLoginItemSettings({ openAtLogin: true, path: app.getPath('exe') });
});

app.on('window-all-closed', (event) => {
  event.preventDefault();
  if (mainWindow) mainWindow.hide();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (sitReminderTimer) clearInterval(sitReminderTimer);
  if (shrugReminderTimer) clearInterval(shrugReminderTimer);
  if (reminderWindow && !reminderWindow.isDestroyed()) reminderWindow.destroy();
  if (toastWindow && !toastWindow.isDestroyed()) toastWindow.destroy();
});

app.isQuitting = false;
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronPOS', {
  isDesktop: true,
  getPrinters: () => ipcRenderer.invoke('pos:get-printers'),
  printSilent: (payload) => ipcRenderer.invoke('pos:print-silent', payload),
});

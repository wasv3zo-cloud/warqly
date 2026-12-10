/**
 * Exposes `window.waraqa` to the website: tells it it is running in the
 * desktop app and where the local API listens. Nothing else from Node or
 * Electron is reachable from the page.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("waraqa", {
  ...ipcRenderer.sendSync("waraqa:config"),
  // Files dropped on the tray menu's "Sign" sector, handed to the tool page once.
  takeFiles: () => ipcRenderer.invoke("waraqa:take-files"),
});

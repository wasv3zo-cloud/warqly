/**
 * Exposes `window.warqly` to the website: tells it it is running in the
 * desktop app and where the local API listens. Nothing else from Node or
 * Electron is reachable from the page.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("warqly", {
  ...ipcRenderer.sendSync("warqly:config"),
  // Files dropped on the tray menu's "Sign" sector, handed to the tool page once.
  loadWorkflows: () => ipcRenderer.invoke("warqly:load-workflows"),
  saveWorkflows: (json) => ipcRenderer.invoke("warqly:save-workflows", json),
  takeFiles: () => ipcRenderer.invoke("warqly:take-files"),
});

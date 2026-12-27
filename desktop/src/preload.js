/**
 * Exposes `window.warqly` to the website: tells it it is running in the
 * desktop app and where the local API listens. Nothing else from Node or
 * Electron is reachable from the page.
 */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

let given = "";  // where the quick menu's files came from; the page only sees their names

contextBridge.exposeInMainWorld("warqly", {
  ...ipcRenderer.sendSync("warqly:config"),
  loadWorkflows: () => ipcRenderer.invoke("warqly:load-workflows"),
  saveWorkflows: (json) => ipcRenderer.invoke("warqly:save-workflows", json),
  // Files from the quick menu, handed to the page once.
  takeFiles: async () => {
    const files = await ipcRenderer.invoke("warqly:take-files");
    if (files.length) given = files[0].path;
    return files.map(({ name, bytes }) => ({ name, bytes }));
  },
  // The folder comes from a file the user picked, never from the page itself.
  result: (action, source, name, bytes) =>
    ipcRenderer.invoke("warqly:result", action, webUtils.getPathForFile(source) || given, name, bytes),
});

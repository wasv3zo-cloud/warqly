/** Bridge for the tray quick menu: open a tool, hand dropped files to the main process. */
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("radial", {
  open: (tool) => ipcRenderer.send("radial:open", tool),
  close: () => ipcRenderer.send("radial:close"),
  // Electron no longer exposes File.path; webUtils gives the real path of a dropped file.
  drop: (tool, files) => ipcRenderer.send("radial:drop", tool, files.map((f) => webUtils.getPathForFile(f))),
  onState: (cb) => ipcRenderer.on("radial:state", (_e, s) => cb(s)),
});

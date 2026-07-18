// Electron 预加载脚本（ESM）：向渲染进程安全暴露少量环境信息（不暴露 Node 能力）。
import electron from 'electron';
const { contextBridge } = electron;

contextBridge.exposeInMainWorld('companyAPI', {
  isElectron: true,
  platform: process.platform,
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  version: () => ipcRenderer.invoke('app:version'),
  listGames: (opts) => ipcRenderer.invoke('games:list', opts),
  install: (id) => ipcRenderer.invoke('games:install', id),
  launch: (id) => ipcRenderer.invoke('games:launch', id),
  uninstall: (id) => ipcRenderer.invoke('games:uninstall', id),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  onProgress: (cb) => ipcRenderer.on('game:progress', (_e, data) => cb(data)),
  onRunning: (cb) => ipcRenderer.on('game:running', (_e, data) => cb(data)),
  listHub: (opts) => ipcRenderer.invoke('hub:list', opts),
  listVideos: (opts) => ipcRenderer.invoke('videos:list', opts),

  authStart: () => ipcRenderer.invoke('auth:start'),
  authPoll: (data) => ipcRenderer.invoke('auth:poll', data),
  authStatus: () => ipcRenderer.invoke('auth:status'),
  authLogout: () => ipcRenderer.invoke('auth:logout'),

  privacyGrant: () => ipcRenderer.invoke('privacy:grant'),
  privacySummary: () => ipcRenderer.invoke('privacy:summary'),
  privacyDeleteData: () => ipcRenderer.invoke('privacy:deleteData'),

  filesList: (opts) => ipcRenderer.invoke('files:list', opts),
  fileDownload: (data) => ipcRenderer.invoke('files:download', data),

  dlcList: (gameId) => ipcRenderer.invoke('dlc:list', gameId),
  dlcBuy: (data) => ipcRenderer.invoke('dlc:buy', data),
  dlcInstall: (data) => ipcRenderer.invoke('dlc:install', data),

  onUpdaterStatus: (cb) => ipcRenderer.on('updater:status', (_e, data) => cb(data)),
  updaterInstall: () => ipcRenderer.invoke('updater:install'),

  telemetryGet: () => ipcRenderer.invoke('telemetry:get'),
  telemetrySetConsent: (consent) => ipcRenderer.invoke('telemetry:setConsent', consent),
  feedbackSend: (data) => ipcRenderer.invoke('feedback:send', data),
});

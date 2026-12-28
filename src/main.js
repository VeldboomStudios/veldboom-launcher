const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  net,
  safeStorage,
  session,
  dialog,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { autoUpdater } = require('electron-updater');
const { createAccountApi, needsTerms } = require('./account');
const installer = require('./installer');
const { countBuildDownloads, countFileDownloads, parseRelease, sha256Of } = require('./releases');
const { parseFeed } = require('./videos');

// Set VELDBOOM_CATALOG to preview a catalog locally before publishing it.
const MANIFEST_URL =
  process.env.VELDBOOM_CATALOG ||
  'https://raw.githubusercontent.com/VeldboomStudios/veldboom-launcher/main/games.json';
const DEVICE_CODE_URL = 'https://github.com/login/device/code';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
// Set VELDBOOM_ACCOUNT_API to test against another account server.
const ACCOUNT_API =
  process.env.VELDBOOM_ACCOUNT_API || 'https://launcher.veldboomstudios.com/api/launcher';

let win = null;

const gamesDir = () => path.join(app.getPath('userData'), 'games');
const installedFile = () => path.join(app.getPath('userData'), 'installed.json');
const cacheFile = () => path.join(app.getPath('userData'), 'catalog-cache.json');
const tokenFile = () => path.join(app.getPath('userData'), 'auth.bin');

function readInstalled() {
  try {
    return JSON.parse(fs.readFileSync(installedFile(), 'utf8'));
  } catch {
    return {};
  }
}

function writeInstalled(data) {
  writeJson(installedFile(), data);
}

// Written beside the target and renamed over it, so a crash halfway through cannot
// leave a truncated file (an unreadable installed.json reads as "nothing installed").
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

// --- Usage telemetry (v1.8.0) ---
//
// Strictly opt-in. Until the user says yes in the consent dialog, nothing is
// queued and nothing leaves the machine. On consent a random install id is
// minted; it is the only identifier ever sent — never the GitHub identity.
// Revoking consent deletes the id, so a later opt-in starts a fresh one.

const TELEMETRY_URL = 'https://dream-academy-iota.vercel.app/api/launcher/telemetry';
const FEEDBACK_URL = 'https://dream-academy-iota.vercel.app/api/launcher/feedback';

const telemetryFile = () => path.join(app.getPath('userData'), 'telemetry.json');

function readTelemetry() {
  try {
    const t = JSON.parse(fs.readFileSync(telemetryFile(), 'utf8'));
    return { consent: t.consent ?? null, installId: t.installId ?? null };
  } catch {
    return { consent: null, installId: null };
  }
}

function writeTelemetry(t) {
  fs.mkdirSync(path.dirname(telemetryFile()), { recursive: true });
  fs.writeFileSync(telemetryFile(), JSON.stringify(t, null, 2));
}

let telemetryQueue = [];
let telemetryTimer = null;

function track(event, fields = {}) {
  const t = readTelemetry();
  if (t.consent !== true || !t.installId) return;
  telemetryQueue.push({ event, ...fields });
  if (telemetryQueue.length > 200) telemetryQueue = telemetryQueue.slice(-200);
  if (!telemetryTimer) {
    telemetryTimer = setTimeout(() => flushTelemetry(), 15000);
  }
}

async function flushTelemetry() {
  clearTimeout(telemetryTimer);
  telemetryTimer = null;
  if (telemetryQueue.length === 0) return;
  const t = readTelemetry();
  if (t.consent !== true || !t.installId) {
    telemetryQueue = [];
    return;
  }
  const batch = telemetryQueue.splice(0, 50);
  try {
    await net.fetch(TELEMETRY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'VeldboomLauncher' },
      body: JSON.stringify({ installId: t.installId, version: app.getVersion(), events: batch }),
    });
  } catch {
    // Offline or endpoint down: put the batch back and try again next flush.
    telemetryQueue = batch.concat(telemetryQueue).slice(-200);
  }
  if (telemetryQueue.length > 0 && !telemetryTimer) {
    telemetryTimer = setTimeout(() => flushTelemetry(), 15000);
  }
}

// --- Who is signed in (encrypted at rest via OS keychain / DPAPI) ---
//
// One JSON record: { kind: 'google' | 'github-app', name, login, avatar, session, account }.
// `session` opens the player's Veldboom account; `account` is the last answer of that server,
// kept so that a server that is down never stands between a player and a download. With
// GitHub there is also `token`, for private builds and add-ons.

function saveAuth(auth) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this system.');
  }
  fs.mkdirSync(path.dirname(tokenFile()), { recursive: true });
  fs.writeFileSync(tokenFile(), safeStorage.encryptString(JSON.stringify(auth)));
}

function loadAuth() {
  let auth;
  try {
    auth = JSON.parse(safeStorage.decryptString(fs.readFileSync(tokenFile())));
  } catch {
    auth = null; // nobody signed in, or the bare token that the oldest launchers wrote
  }
  // Launchers before the GitHub App stored a token that could write to all of a player's
  // repositories. It is not used any more, so it should not stay on their computer either.
  // A GitHub App token with an expiry cannot be renewed without a secret that no desktop app
  // can keep. See SECURITY.md.
  const usable =
    auth &&
    ['google', 'github-app'].includes(auth.kind) &&
    !(auth.expiresAt && Date.now() >= auth.expiresAt);
  if (usable) return auth;
  clearAuth();
  return null;
}

const loadToken = () => (loadAuth() || {}).token || null;

function clearAuth() {
  fs.rmSync(tokenFile(), { force: true });
}

const accountApi = createAccountApi({ base: ACCOUNT_API, fetch: (...args) => net.fetch(...args) });

// Players who signed in with an earlier launcher have a GitHub token but no account yet.
async function openAccount(auth) {
  if (auth.session) return auth;
  const profile = auth.login ? {} : await gitHubProfile(auth.token);
  const { session, account } = await accountApi.signInWithGitHub(auth.token);
  const next = { ...auth, ...profile, session, account };
  saveAuth(next);
  return next;
}

// Asks the server how the account stands. When it can't be reached, what we knew still counts.
async function refreshAccount() {
  let auth = loadAuth();
  if (!auth) return;
  try {
    auth = await openAccount(auth);
    const { account } = await accountApi.get(auth.session);
    if ((loadAuth() || {}).session === auth.session) saveAuth({ ...auth, account });
  } catch (err) {
    if (err.status === 401) clearAuth();
  }
}

async function changeAccount(changes) {
  const auth = loadAuth();
  if (!auth) throw new Error('Sign in first.');
  const { session } = await openAccount(auth);
  const { account } = await accountApi.update(session, changes);
  saveAuth({ ...loadAuth(), account });
}

// Nothing is downloaded before the player has signed in and agreed to the terms.
function requireAccount() {
  const auth = loadAuth();
  if (!auth) throw new Error('Sign in to download.');
  if (needsTerms(auth.account)) throw new Error('Agree to the terms of service to download.');
}

// --- GitHub helpers ---

async function ghFetch(url, extraHeaders = {}) {
  const headers = {
    'User-Agent': 'VeldboomLauncher',
    Accept: 'application/vnd.github+json',
    ...extraHeaders,
  };
  const token = loadToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await net.fetch(url, { headers });
  if (res.status !== 401 || !token) return res;
  // GitHub refuses even public files to a sign-in that was withdrawn, so ask again without.
  delete headers.Authorization;
  return net.fetch(url, { headers });
}

// --- Catalog cache ---
//
// The last catalog and release details that loaded are kept on disk. They keep installed
// games playable offline, and they keep a signed-out launcher inside GitHub's limit of
// 60 API requests per hour, which every game, file set and download count draws on.

const MANIFEST_FRESH_MS = 60 * 1000;
const RELEASE_FRESH_MS = 10 * 60 * 1000;
const DOWNLOADS_FRESH_MS = 6 * 60 * 60 * 1000;

let cache = null;

function getCache() {
  if (!cache) {
    try {
      cache = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
    } catch {
      cache = {};
    }
    cache.releases = cache.releases || {};
    cache.lists = cache.lists || {};
  }
  return cache;
}

let cacheTimer = null;

function saveCache() {
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    try {
      writeJson(cacheFile(), getCache());
    } catch {
      // The cache is a convenience; a launcher without one still works online.
    }
  }, 500);
}

// What a repo returns depends on who is asking, so signing in or out starts over.
function clearReleaseCache() {
  getCache().releases = {};
  getCache().lists = {};
  saveCache();
}

let manifestRequest = null;
let manifestAt = 0; // not saved: a fresh start always checks the catalog
let offline = false;

async function fetchManifest() {
  const res = await net.fetch(`${MANIFEST_URL}?t=${Date.now()}`, {
    headers: { 'User-Agent': 'VeldboomLauncher' },
  });
  if (!res.ok) throw new Error(`Could not load catalog (HTTP ${res.status})`);
  return res.json();
}

// Falls back to the last catalog that loaded. The views ask for the catalog at the same
// moment at startup, so simultaneous calls share one request.
async function getManifest({ force = false } = {}) {
  const c = getCache();
  if (manifestRequest) return manifestRequest;
  if (!force && !offline && Date.now() - manifestAt < MANIFEST_FRESH_MS) {
    return c.manifest;
  }
  manifestRequest = fetchManifest()
    .then((manifest) => {
      c.manifest = manifest;
      manifestAt = Date.now();
      offline = false;
      saveCache();
      return manifest;
    })
    .catch((err) => {
      offline = true;
      if (c.manifest) return c.manifest;
      throw err;
    })
    .finally(() => {
      manifestRequest = null;
    });
  return manifestRequest;
}

// Keeps only the fields the launcher reads, so the cache file stays small. The full list
// of releases is only counted, so it does without the release notes.
function slim(data) {
  if (Array.isArray(data)) return data.map((rel) => ({ ...slim(rel), body: undefined }));
  return {
    tag_name: data.tag_name,
    body: data.body,
    published_at: data.published_at,
    assets: (data.assets || []).map(({ id, name, size, digest, download_count }) => ({
      id,
      name,
      size,
      digest,
      download_count,
    })),
  };
}

// Fetches GitHub API data through the cache. "No access" (401/404) is an answer and
// returns null; being offline or rate-limited is not, so the last known answer stands.
async function cachedApi(store, repo, url, maxAge, force) {
  const known = store[repo];
  if (!force && known && Date.now() - known.at < maxAge) return known.data;
  try {
    const res = await ghFetch(url);
    if (res.ok) {
      const data = slim(await res.json());
      store[repo] = { at: Date.now(), data };
      saveCache();
      return data;
    }
    if (res.status === 401 || res.status === 404) {
      delete store[repo];
      saveCache();
      return null;
    }
  } catch {
    // offline — fall through to what we have
  }
  return known ? known.data : null;
}

function latestReleaseData(repo, force = false) {
  return cachedApi(
    getCache().releases,
    repo,
    `https://api.github.com/repos/${repo}/releases/latest`,
    RELEASE_FRESH_MS,
    force
  );
}

async function latestRelease(repo, force = false) {
  const rel = await latestReleaseData(repo, force);
  return rel ? parseRelease(repo, rel) : null;
}

// Total downloads over every release, or null when unknown.
async function downloadCount(repo, count) {
  const releases = await cachedApi(
    getCache().lists,
    repo,
    `https://api.github.com/repos/${repo}/releases?per_page=100`,
    DOWNLOADS_FRESH_MS,
    false
  );
  return releases ? count(releases) : null;
}

const fetchPart = (assetUrl) => ghFetch(assetUrl, { Accept: 'application/octet-stream' });

function sendProgress(id, phase, pct, extra = {}) {
  if (win && !win.isDestroyed()) {
    win.webContents.send('game:progress', { id, phase, pct, ...extra });
  }
}

// A download reports every chunk, thousands per gigabyte, and each report redraws the
// library. Four updates a second look just as smooth.
function downloadProgress(id, total = 0) {
  let lastT = Date.now();
  let lastP = 0;
  sendProgress(id, 'downloading', 0, { total });
  return (p) => {
    const now = Date.now();
    if (now - lastT < 250) return;
    const bps = ((p - lastP) * total) / ((now - lastT) / 1000);
    lastT = now;
    lastP = p;
    sendProgress(id, 'downloading', p, { total, bps });
  };
}

const runningGames = new Set();

function sendRunning(id, running) {
  if (running) runningGames.add(id);
  else runningGames.delete(id);
  if (win && !win.isDestroyed()) {
    win.webContents.send('game:running', { id, running });
  }
}

// --- Auth IPC ---

// The signed-in player as the pages show them; null when nobody is.
function currentUser() {
  const auth = loadAuth();
  if (!auth) return null;
  const { kind, name, login, avatar, account } = auth;
  return {
    provider: kind === 'google' ? 'google' : 'github',
    name: name || login || 'Player',
    login: login || null,
    avatar: avatar || null,
    account: account || null,
    needsTerms: needsTerms(account),
  };
}

async function gitHubProfile(token) {
  const res = await net.fetch('https://api.github.com/user', {
    headers: { 'User-Agent': 'VeldboomLauncher', Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('GitHub did not say who you are. Try again.');
  const u = await res.json();
  return { login: u.login, name: u.name || u.login, avatar: u.avatar_url };
}

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(new Error('Sign-in cancelled.'));
    };
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });

const postGitHub = (url, body) =>
  net
    .fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': 'VeldboomLauncher',
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    .then((res) => res.json());

// GitHub's device flow: the player types a short code on github.com. The GitHub App's token
// only reaches Veldboom repositories that this player can already read, never their own.
async function signInWithGitHub(signal) {
  const clientId = (await getManifest()).githubAppClientId;
  if (!clientId) throw new Error('Signing in with GitHub is not available right now.');
  const d = await postGitHub(DEVICE_CODE_URL, { client_id: clientId });
  if (!d.device_code) throw new Error(d.error_description || 'Could not start sign-in.');
  if (win && !win.isDestroyed()) win.webContents.send('auth:code', d.user_code);
  shell.openExternal(d.verification_uri);

  const deadline = Date.now() + 15 * 60 * 1000;
  let waitMs = Math.max(d.interval || 5, 5) * 1000;
  while (Date.now() < deadline) {
    await wait(waitMs, signal);
    const t = await postGitHub(TOKEN_URL, {
      client_id: clientId,
      device_code: d.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    if (t.access_token) {
      await openAccount({
        kind: 'github-app',
        token: t.access_token,
        // Only there while the app still has token expiry switched on (see README).
        expiresAt: t.expires_in ? Date.now() + Number(t.expires_in) * 1000 : null,
      });
      return;
    }
    if (t.error === 'slow_down') waitMs += 5000;
    else if (t.error !== 'authorization_pending') {
      throw new Error(t.error_description || t.error || 'Sign-in failed.');
    }
  }
  throw new Error('Signing in took too long. Try again.');
}

async function signInWithGoogle(signal) {
  const { session, name, account } = await accountApi.signInWithGoogle({
    openExternal: (url) => shell.openExternal(url),
    signal,
  });
  saveAuth({ kind: 'google', name, session, account });
}

let signingIn = null; // AbortController of the sign-in in progress

ipcMain.handle('auth:signIn', async (_e, provider) => {
  if (signingIn) signingIn.abort();
  const attempt = new AbortController();
  signingIn = attempt;
  try {
    await (provider === 'google' ? signInWithGoogle : signInWithGitHub)(attempt.signal);
    clearReleaseCache();
    return currentUser();
  } finally {
    if (signingIn === attempt) signingIn = null;
  }
});

ipcMain.handle('auth:cancel', () => {
  if (signingIn) signingIn.abort();
});

ipcMain.handle('auth:status', async (_e, { refresh = false } = {}) => {
  if (refresh) await refreshAccount();
  return currentUser();
});

ipcMain.handle('auth:logout', () => {
  const auth = loadAuth();
  if (auth && auth.session) accountApi.signOut(auth.session).catch(() => {});
  clearAuth();
  clearReleaseCache();
  return true;
});

ipcMain.handle('account:acceptTerms', async (_e, version) => {
  await changeAccount({ acceptTerms: String(version) });
  return currentUser();
});

// `wording` is the exact question the player answered, kept as proof of what they agreed to.
ipcMain.handle('account:setNews', async (_e, { on, email, wording }) => {
  await changeAccount({ news: on === true, email: email || undefined, wording });
  return currentUser();
});

// --- Privacy / transparency IPC ---
//
// Shows what is stored about the player, here and on our server, and lets them erase it
// (GDPR art. 15 access / art. 17 erasure).

function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else {
        try {
          total += fs.statSync(full).size;
        } catch {
          // vanished mid-walk — ignore
        }
      }
    }
  }
  return total;
}

ipcMain.handle('privacy:summary', async () => {
  const installed = readInstalled();
  await refreshAccount();
  return {
    user: currentUser(),
    storedLocally: {
      tokenFile: fs.existsSync(tokenFile()) ? tokenFile() : null,
      installedFile: fs.existsSync(installedFile()) ? installedFile() : null,
      gamesDir: fs.existsSync(gamesDir()) ? gamesDir() : null,
      gamesBytes: fs.existsSync(gamesDir()) ? dirSize(gamesDir()) : 0,
      gameCount: Object.keys(installed).length,
      playtimeTracked: Object.values(installed).some((i) => i && i.playMs),
    },
    thirdParties: [
      {
        name: 'GitHub, Inc.',
        why: 'Hosts the catalog and the game and file downloads, and receives your IP address. If you sign in with GitHub, it knows that you use the launcher.',
        policy: 'https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement',
      },
      {
        name: 'Google',
        why: 'If you sign in with Google, it knows that you use the launcher. YouTube: only if you open the Videos page, or a project or product with videos. Receives your IP address, and can store data for the video player on this computer once you play a video.',
        policy: 'https://policies.google.com/privacy',
      },
    ],
    telemetry: readTelemetry().consent,
  };
});

// Erasure: drop the account and sign-in, the install records and every installed game (which also
// removes the veldboom_session.json written next to each game at launch).
ipcMain.handle('privacy:deleteData', async () => {
  const removed = [];
  const auth = loadAuth();
  let accountLeft = false;
  if (auth && auth.session) {
    try {
      await accountApi.remove(auth.session);
      removed.push('Veldboom account');
    } catch (err) {
      // Already gone counts as deleted; anything else is for the player to know.
      accountLeft = err.status !== 401;
    }
  }
  // Without the sign-in nobody could try again, so it stays until the account is gone.
  if (auth && !accountLeft) {
    clearAuth();
    removed.push('Sign-in');
  }
  clearReleaseCache();
  // Which updates were read, and whatever the YouTube player stored.
  await session.defaultSession.clearStorageData();
  if (fs.existsSync(installedFile())) {
    await fsp.rm(installedFile(), { force: true });
    removed.push('Install records and playtime');
  }
  if (fs.existsSync(gamesDir())) {
    await fsp.rm(gamesDir(), { recursive: true, force: true });
    removed.push('Installed game files');
  }
  if (fs.existsSync(telemetryFile())) {
    telemetryQueue = [];
    await fsp.rm(telemetryFile(), { force: true });
    removed.push('Usage-statistics ID and preference');
  }
  return { removed, accountLeft };
});

// --- Games IPC ---

ipcMain.handle('games:list', async (_e, { force = false } = {}) => {
  const installed = readInstalled();
  let catalog;
  try {
    catalog = (await getManifest({ force })).games || [];
  } catch (err) {
    // No catalog and none remembered: installed games can still be listed and played.
    catalog = Object.keys(installed).map((id) => ({ id, title: installed[id].title || id }));
    if (!catalog.length) throw err;
  }
  const games = await Promise.all(
    catalog.map(async (g) => {
      const [release, downloads] = g.repo
        ? await Promise.all([
            latestRelease(g.repo, force),
            downloadCount(g.repo, countBuildDownloads),
          ])
        : [null, null];
      const inst = installed[g.id];
      let status = 'coming_soon';
      if (release && !inst) status = 'available';
      else if (release && inst) status = inst.version === release.version ? 'installed' : 'update';
      else if (!release && inst) status = 'installed';
      return {
        ...g,
        latest: release,
        downloads,
        installedVersion: inst ? inst.version : null,
        status,
        playMs: inst ? inst.playMs || 0 : 0,
        lastPlayed: inst ? inst.lastPlayed || null : null,
        running: runningGames.has(g.id),
      };
    })
  );
  return { games, offline };
});

const installing = new Set();

async function catalogGame(id) {
  const manifest = await getManifest();
  const game = (manifest.games || []).find((g) => g.id === id);
  if (!game || !/^[a-z0-9][a-z0-9._-]*$/i.test(id)) throw new Error('Unknown game.');
  return game;
}

ipcMain.handle('games:install', async (_e, id) => {
  requireAccount();
  const game = await catalogGame(id);
  if (runningGames.has(id)) throw new Error('Close the game before updating it.');
  if (installing.has(id)) throw new Error('This game is already being installed.');
  installing.add(id);
  let release = null;
  try {
    release = await latestRelease(game.repo, true);
    if (!release) throw new Error('No release available for this game yet.');
    track('install_started', { gameId: id, gameVersion: release.version });
    // Launchers up to 1.8 left failed downloads behind in the temp folder.
    await fsp.rm(path.join(app.getPath('temp'), `${id}.zip`), { force: true }).catch(() => {});

    const before = readInstalled()[id];
    const build = await installer.installBuild({
      gamesDir: gamesDir(),
      id,
      exe: game.exe,
      release,
      addons: before && before.dlc,
      fetchPart,
      onProgress: downloadProgress(id, release.size),
      onUnpack: () => sendProgress(id, 'installing', 1),
    });

    // Read again: another game may have been played or installed in the meantime.
    const installed = readInstalled();
    installed[id] = {
      ...installed[id], // playtime and last played survive an update
      ...build,
      title: game.title,
      // Launch arguments from the catalogue. An Unreal build made out of a slice of a larger
      // project still boots that project's default map, and the map cannot be changed after
      // packaging — a cooked build keeps its config inside the pak, so there is no ini left on
      // disk to edit. Passing the map on the command line is the honest fix, and it belongs in
      // the catalogue rather than hard-coded here so a title can carry whatever it needs.
      args: Array.isArray(game.args) ? game.args : [],
    };
    writeInstalled(installed);
    sendProgress(id, 'done', 1);
    track('install_completed', { gameId: id, gameVersion: release.version });
    // Several gigabytes can take a moment to delete, and nobody needs to wait for it.
    installer.dropPrevious(gamesDir(), id);
    return installed[id];
  } catch (err) {
    if (release) track('install_failed', { gameId: id, gameVersion: release.version });
    throw err;
  } finally {
    installing.delete(id);
  }
});

// Account link: hand the game who is playing and which DLC they own, refreshed at
// every launch. Written next to the game files AND passed as -VeldboomSession=<path>
// (UE reads it via FParse; other engines can just read veldboom_session.json).
async function writeSessionManifest(id, inst) {
  const player = currentUser();
  const ownedDlc = [];
  try {
    const manifest = await getManifest();
    const game = (manifest.games || []).find((g) => g.id === id);
    for (const d of (game && game.dlc) || []) {
      // Access to the private DLC repo's latest release = owned entitlement.
      if (await latestRelease(d.repo)) ownedDlc.push(d.id);
    }
  } catch {
    // Offline: fall back to DLC that is physically installed.
    for (const k of Object.keys(inst.dlc || {})) ownedDlc.push(k);
  }
  for (const k of Object.keys(inst.dlc || {})) {
    if (!ownedDlc.includes(k)) ownedDlc.push(k);
  }
  const session = {
    // Only GitHub players have a username; games always get something to show.
    player: player ? { login: player.login || player.name, name: player.name } : null,
    dlc: ownedDlc,
    installedDlc: inst.dlc || {},
    issuedAt: new Date().toISOString(),
  };
  const file = path.join(inst.path, 'veldboom_session.json');
  await fsp.writeFile(file, JSON.stringify(session, null, 2));
  return file;
}

ipcMain.handle('games:launch', async (_e, id) => {
  const inst = readInstalled()[id];
  if (!inst) throw new Error('Game is not installed.');
  const exePath = path.join(inst.path, inst.exe);
  if (!fs.existsSync(exePath)) throw new Error('Game files are missing — reinstall the game.');
  if (runningGames.has(id)) throw new Error('Game is already running.');
  if (installing.has(id)) throw new Error('This game is being updated.');
  let sessionArgs = [];
  try {
    const sessionFile = await writeSessionManifest(id, inst);
    sessionArgs = [`-VeldboomSession=${sessionFile}`];
  } catch {
    // Account link is best-effort — never block a launch on it.
  }
  // Catalogue arguments first, then the session handle, so a title's own launch options
  // cannot be shadowed by ours. Older install records predate this field and have none.
  const gameArgs = Array.isArray(inst.args) ? inst.args : [];
  const child = spawn(exePath, [...gameArgs, ...sessionArgs], {
    cwd: path.dirname(exePath),
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  // Playtime: count until the process we spawned exits (session lost if the launcher closes first).
  const started = Date.now();
  sendRunning(id, true);
  track('game_launched', { gameId: id, gameVersion: inst.version });
  child.on('exit', () => {
    sendRunning(id, false);
    const installed = readInstalled();
    if (installed[id]) {
      installed[id].playMs = (installed[id].playMs || 0) + (Date.now() - started);
      installed[id].lastPlayed = new Date().toISOString();
      writeInstalled(installed);
    }
    track('game_closed', { gameId: id, gameVersion: inst.version, sessionMs: Date.now() - started });
  });
  child.on('error', () => sendRunning(id, false));
  return true;
});

// Everything the Updates and Projects pages show, from the same catalog as the games.
ipcMain.handle('hub:list', async (_e, { force = false } = {}) => {
  const manifest = await getManifest({ force });
  return {
    news: manifest.news || [],
    projects: manifest.projects || [],
    social: manifest.social || [],
  };
});

const VIDEOS_FRESH_MS = 30 * 60 * 1000;

// The channel's newest videos. Asked for only when the Videos page is opened, because it
// tells YouTube this computer's IP address.
ipcMain.handle('videos:list', async (_e, { force = false } = {}) => {
  const channel = (await getManifest()).youtubeChannelId;
  if (!/^UC[\w-]{22}$/.test(channel || '')) return [];
  const c = getCache();
  const known = c.videos && c.videos.channel === channel ? c.videos : null;
  if (!force && known && Date.now() - known.at < VIDEOS_FRESH_MS) return known.list;
  try {
    const res = await net.fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`);
    const list = res.ok ? parseFeed(await res.text()) : [];
    if (!list.length) throw new Error(`Could not load the videos (HTTP ${res.status})`);
    c.videos = { channel, at: Date.now(), list };
    saveCache();
    return list;
  } catch (err) {
    if (known) return known.list;
    throw err;
  }
});

// --- DLC ---
// A DLC is a private GitHub repo with releases. Buying (Stripe payment link) triggers a
// webhook that invites the buyer's GitHub account to the repo; we auto-accept the invite
// with their token, so paid DLC unlocks without keys or manual steps.

// Best-effort. Under the GitHub App grant the /user/repository_invitations endpoints sit
// behind the "Administration" permission, which the launcher deliberately does not ask
// for — so this quietly returns 0 and the buyer accepts the invite from GitHub's own
// email/notification instead. Never block a purchase on it.
async function acceptPendingInvites(fromOwner) {
  if (!loadToken()) return 0;
  try {
    const res = await ghFetch('https://api.github.com/user/repository_invitations');
    if (!res.ok) return 0;
    const invites = await res.json();
    let accepted = 0;
    for (const inv of invites) {
      const owner = inv.repository && inv.repository.owner ? inv.repository.owner.login : '';
      if (fromOwner && owner.toLowerCase() !== fromOwner.toLowerCase()) continue;
      const patch = await net.fetch(`https://api.github.com/user/repository_invitations/${inv.id}`, {
        method: 'PATCH',
        headers: {
          'User-Agent': 'VeldboomLauncher',
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${loadToken()}`,
        },
      });
      if (patch.ok) accepted++;
    }
    return accepted;
  } catch {
    return 0;
  }
}

ipcMain.handle('dlc:list', async (_e, gameId) => {
  const manifest = await getManifest();
  const game = (manifest.games || []).find((g) => g.id === gameId);
  const dlcDefs = game && game.dlc ? game.dlc : [];
  if (!dlcDefs.length) return { loggedIn: !!loadToken(), items: [] };

  // Auto-accept any pending Veldboom invites first, so a fresh purchase unlocks right here.
  await acceptPendingInvites('VeldboomStudios');

  const installed = readInstalled();
  const inst = installed[gameId] || {};
  const ownedDlc = inst.dlc || {};
  const items = await Promise.all(
    dlcDefs.map(async (d) => {
      const release = await latestRelease(d.repo, true);
      let status = 'locked'; // not purchased (or not signed in)
      if (release && ownedDlc[d.id]) {
        status = ownedDlc[d.id].version === release.version ? 'installed' : 'update';
      } else if (release) {
        status = 'available'; // has access -> can install
      }
      return { ...d, latest: release, installedVersion: ownedDlc[d.id] ? ownedDlc[d.id].version : null, status };
    })
  );
  return { loggedIn: !!loadToken(), items };
});

ipcMain.handle('dlc:buy', async (_e, { buyUrl }) => {
  if (!/^https?:\/\//.test(buyUrl || '')) throw new Error('This DLC has no store link yet.');
  // Attach the GitHub login so the payment webhook knows which account to unlock.
  const u = currentUser();
  if (!u || !u.login) throw new Error('Sign in with GitHub to buy add-ons.');
  const url = new URL(buyUrl);
  url.searchParams.set('client_reference_id', u.login);
  shell.openExternal(url.toString());
  return true;
});

ipcMain.handle('dlc:install', async (_e, { gameId, dlcId }) => {
  requireAccount();
  const game = await catalogGame(gameId);
  const dlc = (game.dlc || []).find((d) => d.id === dlcId);
  if (!dlc) throw new Error('Unknown add-on.');
  if (!readInstalled()[gameId]) {
    throw new Error('Install the game first — DLC files go into its folder.');
  }
  if (runningGames.has(gameId)) throw new Error('Close the game before adding to it.');
  if (installing.has(gameId)) throw new Error('This game is already being installed.');
  installing.add(gameId);
  try {
    const release = await latestRelease(dlc.repo, true);
    if (!release) throw new Error('No release available for this DLC yet.');
    const progressId = `dlc:${dlcId}`;
    // DLC lands in the game's install dir (packs ship paths relative to the game root).
    const files = await installer.installAddon({
      gamesDir: gamesDir(),
      gameId,
      release,
      fetchPart,
      onProgress: downloadProgress(progressId, release.size),
      onUnpack: () => sendProgress(progressId, 'installing', 1),
    });

    const installed = readInstalled();
    const inst = installed[gameId];
    // The file list lets the add-on move along when the game itself is updated.
    inst.dlc = { ...inst.dlc, [dlcId]: { version: release.version, files } };
    writeInstalled(installed);
    sendProgress(progressId, 'done', 1);
    track('dlc_downloaded', { gameId: `${gameId}:${dlcId}`, gameVersion: release.version });
    return true;
  } finally {
    installing.delete(gameId);
  }
});

ipcMain.handle('games:uninstall', async (_e, id) => {
  if (runningGames.has(id)) throw new Error('Close the game before uninstalling it.');
  if (installing.has(id)) throw new Error('This game is being installed.');
  const installed = readInstalled();
  const inst = installed[id];
  if (inst) {
    await fsp.rm(inst.path, { recursive: true, force: true });
    const current = readInstalled();
    delete current[id];
    writeInstalled(current);
  }
  return true;
});

// --- Gated files IPC ---

ipcMain.handle('files:list', async (_e, { force = false } = {}) => {
  const manifest = await getManifest({ force });
  const loggedIn = !!loadToken();
  const items = await Promise.all(
    (manifest.files || []).map(async (f) => {
      const [rel, downloads] = await Promise.all([
        latestReleaseData(f.repo, force),
        downloadCount(f.repo, countFileDownloads),
      ]);
      if (!rel) return { ...f, access: false, version: null, downloads: null, assets: [] };
      return {
        ...f,
        access: true,
        version: String(rel.tag_name || '').replace(/^v/i, ''),
        downloads,
        assets: rel.assets.map((a) => ({
          id: a.id,
          name: a.name,
          size: a.size,
          sha256: sha256Of(a),
          url: `https://api.github.com/repos/${f.repo}/releases/assets/${a.id}`,
        })),
      };
    })
  );
  return { loggedIn, items };
});

ipcMain.handle('files:download', async (_e, { url, name, size, sha256, progressId }) => {
  requireAccount();
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('downloads'), name),
  });
  if (canceled || !filePath) return null;
  try {
    // Finished beside the target first, so a failed download never replaces a good file.
    const partial = `${filePath}.part`;
    await installer.downloadParts([{ assetUrl: url, size, sha256 }], partial, {
      fetchPart,
      onProgress: downloadProgress(progressId, size),
    });
    await fsp.rename(partial, filePath);
    sendProgress(progressId, 'done', 1);
    track('file_downloaded', { gameId: String(name || '').slice(0, 64) });
    shell.showItemInFolder(filePath);
    return filePath;
  } catch (err) {
    sendProgress(progressId, 'done', 1);
    throw err;
  }
});

// --- Telemetry & feedback IPC ---

ipcMain.handle('telemetry:get', () => {
  const t = readTelemetry();
  return { consent: t.consent };
});

ipcMain.handle('telemetry:setConsent', (_e, consent) => {
  const t = readTelemetry();
  if (consent === true) {
    t.consent = true;
    if (!t.installId) t.installId = require('node:crypto').randomUUID();
  } else {
    // Revoking deletes the id too — a later opt-in starts a fresh, unlinkable one.
    t.consent = false;
    t.installId = null;
    telemetryQueue = [];
  }
  writeTelemetry(t);
  if (t.consent === true) track('launcher_started');
  return { consent: t.consent };
});

ipcMain.handle('feedback:send', async (_e, { message, contact, gameId }) => {
  const text = String(message || '').trim();
  if (!text) throw new Error('Write something first.');
  const t = readTelemetry();
  const res = await net.fetch(FEEDBACK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'VeldboomLauncher' },
    body: JSON.stringify({
      message: text.slice(0, 4000),
      contact: String(contact || '').slice(0, 200) || null,
      gameId: String(gameId || '').slice(0, 64) || null,
      installId: t.consent === true ? t.installId : null,
      version: app.getVersion(),
    }),
  });
  if (!res.ok) throw new Error(`Could not send feedback (HTTP ${res.status}). Try again later.`);
  return true;
});

ipcMain.handle('app:version', () => app.getVersion());

ipcMain.handle('open:external', (_e, url) => {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
});

// YouTube only plays an embedded video for a page that says who it is, in a Referer header.
// This page is a local file and has none (YouTube then shows "error 153"), so the player's
// request gets the launcher's app id, in the form YouTube prescribes for desktop apps:
// https://developers.google.com/youtube/terms/required-minimum-functionality
function identifyToYouTube() {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube-nocookie.com/embed/*'] },
    ({ requestHeaders }, callback) =>
      callback({
        requestHeaders: { ...requestHeaders, Referer: 'https://com.veldboomstudios.launcher/' },
      })
  );
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0d0f14',
    autoHideMenuBar: true,
    title: 'Veldboom Launcher',
    icon: path.join(__dirname, 'renderer', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // Links inside the video player ("Watch on YouTube") belong in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function sendUpdaterStatus(data) {
  if (win && !win.isDestroyed()) win.webContents.send('updater:status', data);
}

autoUpdater.on('update-available', (info) => {
  sendUpdaterStatus({ state: 'downloading', version: info.version });
});
autoUpdater.on('download-progress', (p) => {
  sendUpdaterStatus({ state: 'downloading', pct: p.percent });
});
autoUpdater.on('update-downloaded', (info) => {
  sendUpdaterStatus({ state: 'ready', version: info.version });
});
autoUpdater.on('error', () => {
  sendUpdaterStatus({ state: 'hidden' });
});

ipcMain.handle('updater:install', () => {
  autoUpdater.quitAndInstall();
});

// Two launchers would write the same install records and clear each other's downloads.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
}
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  await installer.recover(gamesDir());
  identifyToYouTube();
  createWindow();
  track('launcher_started');
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Best-effort: push whatever is still queued before the process goes away.
app.on('before-quit', () => {
  flushTelemetry();
});

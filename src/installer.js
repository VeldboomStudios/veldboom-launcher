// Downloading, unpacking and swapping in game builds. No Electron imports, so the
// whole path a build travels can be tested with plain Node (see test/).

const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');

const HEADROOM = 200 * 1024 * 1024; // never fill a drive to the last byte

function formatSize(bytes) {
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.ceil(bytes / 1024 ** 2)} MB`;
}

// Turns the file-system errors a player can act on into a sentence that says how.
function friendlyError(err) {
  if (err && err.code === 'ENOSPC') {
    return new Error('The disk is full. Free up some space and try again.');
  }
  if (err && ['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(err.code)) {
    return new Error('Some game files are in use. Close the game and try again.');
  }
  return err;
}

async function ensureSpace(dir, needed) {
  const stats = await fsp.statfs(dir);
  const free = stats.bavail * stats.bsize;
  if (free < needed + HEADROOM) {
    throw new Error(
      `Not enough disk space: ${formatSize(needed + HEADROOM)} needed, ${formatSize(free)} free.`
    );
  }
}

async function writeAll(handle, chunk) {
  let offset = 0;
  while (offset < chunk.length) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset);
    offset += bytesWritten;
  }
}

// Downloads one or more assets into a single file; split-volume releases
// (.zip.001, .002, ...) reassemble into the original zip this way. Each part is
// checked against the size and SHA-256 GitHub publishes for it. On any failure the
// partial file is removed.
async function downloadParts(parts, dest, { fetchPart, onProgress }) {
  let total = parts.reduce((s, p) => s + (p.size || 0), 0);
  let received = 0;
  const handle = await fsp.open(dest, 'w');
  try {
    for (const part of parts) {
      const res = await fetchPart(part.assetUrl);
      if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
      if (!part.size) total += Number(res.headers.get('content-length')) || 0;
      const hash = crypto.createHash('sha256');
      let partBytes = 0;
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await writeAll(handle, value);
          hash.update(value);
          partBytes += value.length;
          received += value.length;
          if (onProgress) onProgress(total ? Math.min(received / total, 1) : 0);
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      if (part.size && partBytes !== part.size) {
        throw new Error('The download was cut off. Try again.');
      }
      if (part.sha256 && hash.digest('hex') !== part.sha256) {
        throw new Error('The download is damaged and was not installed. Try again.');
      }
    }
    await handle.close();
  } catch (err) {
    await handle.close().catch(() => {});
    await fsp.rm(dest, { force: true }).catch(() => {});
    throw friendlyError(err);
  }
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

// Where an entry lands inside `dir`, or an error if it would land anywhere else.
// yauzl already refuses absolute names and `..`; the colon check covers Windows drive
// letters and alternate data streams.
function entryTarget(dir, entry) {
  if (((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK) {
    throw new Error(`The archive contains a link (${entry.fileName}), which is not allowed.`);
  }
  const target = path.resolve(dir, entry.fileName);
  const root = path.resolve(dir) + path.sep;
  if (entry.fileName.includes(':') || !(target + path.sep).startsWith(root)) {
    throw new Error(`The archive contains an unsafe path (${entry.fileName}).`);
  }
  return target;
}

function openZip(zipPath) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: false }, (err, zip) =>
      err ? reject(err) : resolve(zip)
    );
  });
}

function eachEntry(zip, visit) {
  return new Promise((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', (entry) => {
      Promise.resolve()
        .then(() => visit(entry))
        .then(() => zip.readEntry(), reject);
    });
    zip.readEntry();
  });
}

// Unpacks a zip into `dir` and returns the relative paths of the files written.
async function unpack(zipPath, dir) {
  await fsp.mkdir(dir, { recursive: true });

  // First pass reads only the index: refuse bad archives and full disks up front.
  let bytes = 0;
  const index = await openZip(zipPath);
  try {
    await eachEntry(index, (entry) => {
      entryTarget(dir, entry);
      bytes += entry.uncompressedSize;
    });
  } finally {
    index.close();
  }
  await ensureSpace(dir, bytes);

  const files = [];
  const zip = await openZip(zipPath);
  try {
    await eachEntry(zip, async (entry) => {
      const target = entryTarget(dir, entry);
      if (entry.fileName.endsWith('/')) {
        await fsp.mkdir(target, { recursive: true });
        return;
      }
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const source = await new Promise((resolve, reject) => {
        zip.openReadStream(entry, (err, stream) => (err ? reject(err) : resolve(stream)));
      });
      await pipeline(source, fs.createWriteStream(target));
      files.push(path.relative(dir, target));
    });
  } catch (err) {
    throw friendlyError(err);
  } finally {
    zip.close();
  }
  return files;
}

function findExe(dir, exeName) {
  const direct = path.join(dir, exeName);
  if (fs.existsSync(direct)) return direct;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.toLowerCase() === path.basename(exeName).toLowerCase()) return full;
    }
  }
  return null;
}

// Virus scanners briefly hold freshly written files on Windows, so a refused rename
// is retried before it is treated as "the game is open".
async function renameRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fsp.rename(from, to);
    } catch (err) {
      if (attempt >= 8 || !['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

const stagingDir = (gamesDir, id) => path.join(gamesDir, `.new-${id}`);
const previousDir = (gamesDir, id) => path.join(gamesDir, `.old-${id}`);
const zipFile = (gamesDir, name) => path.join(gamesDir, `.download-${name}.zip`);

// Puts the staged build in place of the installed one. The old build is moved aside,
// not deleted, and moved back if the new one cannot take its place.
async function swapIn(gamesDir, id) {
  const dir = path.join(gamesDir, id);
  const staged = stagingDir(gamesDir, id);
  const previous = previousDir(gamesDir, id);
  await fsp.rm(previous, { recursive: true, force: true });
  const hadPrevious = fs.existsSync(dir);
  try {
    if (hadPrevious) await renameRetry(dir, previous);
    try {
      await renameRetry(staged, dir);
    } catch (err) {
      if (hadPrevious) await renameRetry(previous, dir);
      throw err;
    }
  } catch (err) {
    throw friendlyError(err);
  }
  return dir;
}

// Copies add-on files from the installed build into the staged one. Hard links make
// this instant and free; drives without them fall back to a copy.
async function carryFiles(fromDir, toDir, files) {
  for (const file of files) {
    const from = path.join(fromDir, file);
    const to = path.join(toDir, file);
    if (!fs.existsSync(from)) continue;
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rm(to, { force: true });
    await fsp.link(from, to).catch(() => fsp.copyFile(from, to));
  }
}

// Installs or updates a game. Until the last step the installed build is untouched, so
// a failed download, a damaged archive or a full disk leaves it playable.
// Returns the fields of the install record that this build determines.
async function installBuild({ gamesDir, id, exe, release, addons, fetchPart, onProgress, onUnpack }) {
  await fsp.mkdir(gamesDir, { recursive: true });
  const dir = path.join(gamesDir, id);
  const staged = stagingDir(gamesDir, id);
  const zipPath = zipFile(gamesDir, id);
  try {
    await fsp.rm(staged, { recursive: true, force: true });
    // The zip and the unpacked build sit side by side for a while.
    await ensureSpace(gamesDir, release.size * 2);
    await downloadParts(release.parts, zipPath, { fetchPart, onProgress });
    if (onUnpack) onUnpack();
    await unpack(zipPath, staged);
    await fsp.rm(zipPath, { force: true });

    const exePath = findExe(staged, exe);
    if (!exePath) throw new Error(`Could not find ${exe} in the downloaded files.`);
    const relativeExe = path.relative(staged, exePath);

    const kept = {};
    for (const [addonId, addon] of Object.entries(addons || {})) {
      if (!Array.isArray(addon.files)) continue; // unknown contents: offer it again instead
      await carryFiles(dir, staged, addon.files);
      kept[addonId] = addon;
    }

    await swapIn(gamesDir, id);
    return { version: release.version, path: dir, exe: relativeExe, dlc: kept };
  } finally {
    await fsp.rm(zipPath, { force: true }).catch(() => {});
    await fsp.rm(staged, { recursive: true, force: true }).catch(() => {});
  }
}

// Adds an add-on's files to an installed game and returns their relative paths. They are
// unpacked elsewhere first, so a damaged archive never touches the game.
async function installAddon({ gamesDir, gameId, release, fetchPart, onProgress, onUnpack }) {
  const name = `${gameId}-addon`;
  const staged = stagingDir(gamesDir, name);
  const zipPath = zipFile(gamesDir, name);
  try {
    await fsp.rm(staged, { recursive: true, force: true });
    await ensureSpace(gamesDir, release.size * 2);
    await downloadParts(release.parts, zipPath, { fetchPart, onProgress });
    if (onUnpack) onUnpack();
    const files = await unpack(zipPath, staged);
    await carryFiles(staged, path.join(gamesDir, gameId), files);
    return files;
  } catch (err) {
    throw friendlyError(err);
  } finally {
    await fsp.rm(zipPath, { force: true }).catch(() => {});
    await fsp.rm(staged, { recursive: true, force: true }).catch(() => {});
  }
}

// The new build is recorded; the old one can go. Leftovers are swept at next start.
async function dropPrevious(gamesDir, id) {
  await fsp.rm(previousDir(gamesDir, id), { recursive: true, force: true }).catch(() => {});
}

// Startup housekeeping after a crash or power cut: put a build back if it was moved
// aside and never replaced, then clear half-finished downloads and unpacks.
async function recover(gamesDir) {
  let names;
  try {
    names = await fsp.readdir(gamesDir);
  } catch {
    return;
  }
  for (const name of names) {
    const full = path.join(gamesDir, name);
    try {
      if (name.startsWith('.old-')) {
        const dir = path.join(gamesDir, name.slice('.old-'.length));
        if (!fs.existsSync(dir)) await fsp.rename(full, dir);
        else await fsp.rm(full, { recursive: true, force: true });
      } else if (name.startsWith('.new-') || name.startsWith('.download-')) {
        await fsp.rm(full, { recursive: true, force: true });
      }
    } catch {
      // still locked by something — the next start tries again
    }
  }
}

module.exports = {
  downloadParts,
  dropPrevious,
  ensureSpace,
  installAddon,
  installBuild,
  recover,
  unpack,
};

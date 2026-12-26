const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const installer = require('../src/installer');
const { makeZip, serve } = require('./helpers');

let gamesDir;
beforeEach(() => {
  gamesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-test-'));
});
afterEach(() => fs.rmSync(gamesDir, { recursive: true, force: true }));

const read = (...p) => fs.readFileSync(path.join(gamesDir, ...p), 'utf8');
const leftovers = () => fs.readdirSync(gamesDir).filter((n) => n.startsWith('.'));
const build = (version, extra = []) =>
  makeZip([{ name: 'Windows/Game.exe', body: version }, { name: 'Windows/data.pak', body: 'x'.repeat(5000) }, ...extra]);

async function install(zip, { version = '1.0.0', volumes = 1, ...rest } = {}) {
  const served = serve(zip, volumes, version);
  return installer.installBuild({ gamesDir, id: 'game', exe: 'Game.exe', ...served, ...rest });
}

test('installs a split build and leaves nothing behind', async () => {
  const record = await install(build('one'), { volumes: 3 });
  assert.equal(record.version, '1.0.0');
  assert.equal(record.exe, path.join('Windows', 'Game.exe'));
  assert.equal(read('game', 'Windows', 'Game.exe'), 'one');
  assert.deepEqual(leftovers(), []);
});

test('an update replaces the old build', async () => {
  await install(build('one', [{ name: 'Windows/old.txt', body: 'old' }]));
  await install(build('two'), { version: '2.0.0' });
  await installer.dropPrevious(gamesDir, 'game');
  assert.equal(read('game', 'Windows', 'Game.exe'), 'two');
  assert.ok(!fs.existsSync(path.join(gamesDir, 'game', 'Windows', 'old.txt')));
  assert.deepEqual(leftovers(), []);
});

const failures = {
  'a damaged download': [
    { fetchPart: async () => new Response(Buffer.alloc(build('two').length)) },
    /damaged/,
  ],
  'a download that stops halfway': [
    { fetchPart: async () => new Response(build('two').subarray(0, 100)) },
    /cut off/,
  ],
  'a server error': [{ fetchPart: async () => new Response('', { status: 500 }) }, /HTTP 500/],
  'a build without the game in it': [{ exe: 'Other.exe' }, /Could not find Other.exe/],
};
for (const [name, [override, message]] of Object.entries(failures)) {
  test(`${name} leaves the installed game playable`, async () => {
    await install(build('one'));
    await assert.rejects(install(build('two'), override), message);
    assert.equal(read('game', 'Windows', 'Game.exe'), 'one');
    assert.deepEqual(leftovers(), []);
  });
}

test('a zip that is not a zip leaves the installed game playable', async () => {
  await install(build('one'));
  await assert.rejects(install(Buffer.from('not a zip at all, but the hash matches')));
  assert.equal(read('game', 'Windows', 'Game.exe'), 'one');
  assert.deepEqual(leftovers(), []);
});

test('refuses to start when the disk cannot hold the build', async () => {
  const served = serve(build('one'));
  served.release.size = 1e18;
  await assert.rejects(
    installer.installBuild({ gamesDir, id: 'game', exe: 'Game.exe', ...served }),
    /Not enough disk space/
  );
});

test('a disk that fills up mid-download is reported', { skip: !fs.existsSync('/dev/full') }, async () => {
  // Any write to /dev/full fails with ENOSPC; the link is what gets cleaned up.
  const dest = path.join(gamesDir, 'full.zip');
  fs.symlinkSync('/dev/full', dest);
  const { release, fetchPart } = serve(build('one'));
  await assert.rejects(installer.downloadParts(release.parts, dest, { fetchPart }), /disk is full/);
  assert.ok(!fs.existsSync(dest));
});

for (const [name, entry] of Object.entries({
  'parent path': { name: '../evil.exe', body: 'x' },
  'absolute path': { name: '/evil.exe', body: 'x' },
  'drive letter': { name: 'C:/evil.exe', body: 'x' },
  'alternate data stream': { name: 'Game.exe:evil', body: 'x' },
  'symbolic link': { name: 'link', body: '/etc', mode: 0o120777 },
})) {
  test(`refuses an archive with a ${name} before writing anything`, async () => {
    const zipPath = path.join(gamesDir, 'bad.zip');
    fs.writeFileSync(zipPath, makeZip([{ name: 'ok.txt', body: 'ok' }, entry]));
    const out = path.join(gamesDir, 'out');
    await assert.rejects(installer.unpack(zipPath, out));
    assert.deepEqual(fs.readdirSync(out), []);
  });
}

test('add-ons survive an update of the game', async () => {
  await install(build('one'));
  const files = await installer.installAddon({
    gamesDir,
    gameId: 'game',
    ...serve(makeZip([{ name: 'Windows/dlc/track.pak', body: 'track' }])),
  });
  assert.deepEqual(files, [path.join('Windows', 'dlc', 'track.pak')]);
  const addons = { track: { version: '1.0.0', files }, unknown: { version: '1.0.0' } };
  const record = await install(build('two'), { version: '2.0.0', addons });
  await installer.dropPrevious(gamesDir, 'game');
  assert.equal(read('game', 'Windows', 'dlc', 'track.pak'), 'track');
  assert.deepEqual(Object.keys(record.dlc), ['track']);
  assert.deepEqual(leftovers(), []);
});

test('startup puts back a build that was moved aside and clears leftovers', async () => {
  await install(build('one'));
  fs.renameSync(path.join(gamesDir, 'game'), path.join(gamesDir, '.old-game'));
  fs.mkdirSync(path.join(gamesDir, '.new-game'));
  fs.writeFileSync(path.join(gamesDir, '.download-game.zip'), 'half');
  await installer.recover(gamesDir);
  assert.equal(read('game', 'Windows', 'Game.exe'), 'one');
  assert.deepEqual(leftovers(), []);
});

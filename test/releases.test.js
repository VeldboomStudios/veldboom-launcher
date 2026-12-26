const { test } = require('node:test');
const assert = require('node:assert/strict');
const { countBuildDownloads, countFileDownloads, parseRelease } = require('../src/releases');

const asset = (name, download_count, size = 10) => ({ id: 1, name, size, download_count });

test('a split build counts once, and only when every volume arrived', () => {
  const releases = [
    { assets: [asset('G.zip.001', 2), asset('G.zip.002', 1), asset('G.zip.003', 1)] },
    { assets: [asset('G.zip', 4), asset('notes.txt', 9)] },
    { assets: [] },
  ];
  assert.equal(countBuildDownloads(releases), 5);
});

test('every file of a file set counts', () => {
  assert.equal(countFileDownloads([{ assets: [asset('a.stl', 3), asset('a.STEP', 4)] }]), 7);
});

test('split volumes are ordered and carry their checksum', () => {
  const digest = `sha256:${'ab'.repeat(32)}`;
  const rel = parseRelease('o/r', {
    tag_name: 'v1.2.0',
    assets: [{ ...asset('G.zip.002', 0), id: 2 }, { ...asset('G.zip.001', 0), digest }],
  });
  assert.equal(rel.version, '1.2.0');
  assert.equal(rel.size, 20);
  assert.deepEqual(rel.parts.map((p) => p.assetUrl.split('/').pop()), ['1', '2']);
  assert.deepEqual(rel.parts.map((p) => p.sha256), ['ab'.repeat(32), null]);
});

test('a release without a build is no release', () => {
  assert.equal(parseRelease('o/r', { tag_name: 'v1', assets: [asset('readme.txt', 0)] }), null);
});

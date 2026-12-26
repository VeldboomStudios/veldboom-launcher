const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Every launcher reads games.json live from main, so a mistake in it reaches everyone.
const root = path.join(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8'));
const { news, projects, games, files } = catalog;
const RAW = 'https://raw.githubusercontent.com/VeldboomStudios/veldboom-launcher/main/';

const unique = (list, what) =>
  assert.equal(new Set(list.map((x) => x.id)).size, list.length, `${what} need unique ids`);

test('every update has an id, a date, a title, a text and a known project', () => {
  unique(news, 'updates');
  for (const n of news) {
    assert.ok(n.id && n.title && n.body, `incomplete update: ${n.id || n.title}`);
    assert.match(n.date, /^\d{4}-\d{2}-\d{2}$/, n.id);
    assert.ok(!Number.isNaN(Date.parse(n.date)), n.id);
    if (n.project) assert.ok(projects.some((p) => p.id === n.project), `${n.id}: ${n.project}`);
  }
});

test('updates are listed newest first, because launchers before 1.10 show the first one', () => {
  const dates = news.map((n) => n.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

test('every project points at titles that exist and dates that can be read', () => {
  unique(projects, 'projects');
  for (const p of projects) {
    assert.ok(p.id && p.title && p.summary && p.stage, `incomplete project: ${p.id}`);
    for (const id of p.games || []) assert.ok(games.some((g) => g.id === id), `${p.id}: ${id}`);
    for (const id of p.files || []) assert.ok(files.some((f) => f.id === id), `${p.id}: ${id}`);
    const dates = (p.milestones || []).map((m) => m.date);
    for (const d of dates) assert.match(d, /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/, p.id);
    assert.deepEqual(dates, [...dates].sort(), `${p.id}: milestones go oldest first`);
  }
});

test('the channel links are complete', () => {
  assert.match(catalog.youtubeChannelId, /^UC[\w-]{22}$/);
  for (const s of catalog.social) assert.ok(s.id && s.label && /^https:\/\//.test(s.url), s.id);
});

test('pictures hosted in this repository exist', () => {
  for (const { image, thumbs, id } of [...news, ...projects, ...games, ...files]) {
    for (const url of [image, ...Object.values(thumbs || {})]) {
      if (!url || !url.startsWith(RAW)) continue;
      assert.ok(fs.existsSync(path.join(root, url.slice(RAW.length))), `${id}: ${url}`);
    }
  }
});

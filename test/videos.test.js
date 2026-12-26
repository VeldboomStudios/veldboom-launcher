const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseFeed } = require('../src/videos');

const entry = (id, title, path) => `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId>
<title>${title}</title><link rel="alternate" href="https://www.youtube.com/${path}"/>
<published>2026-12-24T08:56:32+00:00</published><media:title>other</media:title></entry>`;

test('videos and shorts are read from the channel feed', () => {
  const xml = `<feed><title>Channel</title>${entry('a-b_1', 'Tom &amp; &#39;Jerry&#x27; &lt;3', 'watch?v=a-b_1')}${entry('s1', 'Short', 'shorts/s1')}</feed>`;
  assert.deepEqual(parseFeed(xml), [
    { id: 'a-b_1', title: "Tom & 'Jerry' <3", date: '2026-12-24', short: false },
    { id: 's1', title: 'Short', date: '2026-12-24', short: true },
  ]);
});

test('anything that is not a feed gives no videos', () => {
  assert.deepEqual(parseFeed('<html>Sorry</html>'), []);
});

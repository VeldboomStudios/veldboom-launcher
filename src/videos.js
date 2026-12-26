// Reading a YouTube channel's public feed (the 15 newest videos) into a list.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] || whole;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });
}

function parseFeed(xml) {
  const videos = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const pick = (re) => (re.exec(entry) || [])[1] || '';
    const id = pick(/<yt:videoId>([\w-]+)<\/yt:videoId>/);
    const title = decode(pick(/<title>([^<]*)<\/title>/)).trim();
    if (!id || !title) continue;
    videos.push({
      id,
      title,
      date: pick(/<published>(\d{4}-\d{2}-\d{2})/),
      short: /<link rel="alternate" href="https:\/\/www\.youtube\.com\/shorts\//.test(entry),
    });
  }
  return videos;
}

module.exports = { parseFeed };

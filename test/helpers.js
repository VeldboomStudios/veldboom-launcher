const zlib = require('node:zlib');
const crypto = require('node:crypto');

// A minimal zip writer (stored, no compression). `mode` sets the Unix file mode, which
// is how a zip marks an entry as a symbolic link.
function makeZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, body = '', mode = 0o100644 } of entries) {
    const nameBuf = Buffer.from(name);
    const data = Buffer.from(body);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(zlib.crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(nameBuf.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, nameBuf, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((mode << 16) >>> 0, 6);
    tail.writeUInt32LE(offset, 10);
    const madeBy = Buffer.from([20, 3]);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02'), madeBy, common, tail, nameBuf]));
    locals.push(local);
    offset += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Splits a buffer into release parts and returns a fetchPart that serves them.
function serve(buf, volumes = 1, version = '1.0.0') {
  const step = Math.ceil(buf.length / volumes);
  const chunks = Array.from({ length: volumes }, (_, i) => buf.subarray(i * step, (i + 1) * step));
  const parts = chunks.map((c, i) => ({ assetUrl: String(i), size: c.length, sha256: sha256(c) }));
  return {
    release: { version, parts, size: buf.length },
    fetchPart: async (url) => new Response(chunks[Number(url)]),
  };
}

module.exports = { makeZip, serve, sha256 };

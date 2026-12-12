// Reads a ZIP (stored or deflated) with Node's zlib and checks every entry's CRC. Used to test the website's "download all".
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) { c = (crc ^ buf[i]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZipCheck(buf) {
  const out = { ok: false, names: [], files: {}, error: '' };
  try {
    const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd < 0) throw new Error('no end-of-central-directory record');
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central header ' + i);
      const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
      const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
      const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
      if (buf.readUInt32LE(off) !== 0x04034b50) throw new Error('bad local header for ' + name);
      const dataStart = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      let data = buf.slice(dataStart, dataStart + csize);
      if (method === 8) data = zlib.inflateRawSync(data);
      else if (method !== 0) throw new Error('unsupported method ' + method);
      if (data.length !== usize) throw new Error(`size mismatch for ${name}`);
      if (crc32(data) !== crc) throw new Error(`CRC mismatch for ${name}`);
      const text = data.toString('utf8');
      if (!/^<\?xml[\s\S]*<\/Document>\s*$/.test(text)) throw new Error(`${name} is not a complete XML message`);
      out.names.push(name);
      out.files[name] = text;
      p += 46 + nlen + xlen + clen;
    }
    out.ok = true;
  } catch (e) {
    out.error = e.message;
  }
  return out;
}

module.exports = { makeZipCheck };

// zip を作る部品（圧縮なし。写真はもともと圧縮されているため）。外の部品は使わず、ブラウザの中だけで動く
//   const zip = createZip(); await zip.add('フォルダ/名前.jpg', Blob か 文字 か Uint8Array); zip.finish() → Blob
const enc = new TextEncoder();
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const LIMIT = 0xffffffff; // この形の zip に入る大きさ（約 4GB）

export function createZip() {
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const out = [], central = [];
  let pos = 0, centralSize = 0, count = 0;
  return {
    async add(name, body) {
      const n = enc.encode(name);
      const bytes = typeof body === 'string' ? enc.encode(body) : body instanceof Blob ? new Uint8Array(await body.arrayBuffer()) : body;
      const size = bytes.length;
      if (pos + centralSize + size + 2 * n.length + 200 > LIMIT || count >= 65000) throw new Error('出力するデータが大きすぎて、1つの zip に入りません');
      const common = new DataView(new ArrayBuffer(26));
      // 0x0800：名前が UTF-8（日本語のファイル名が化けないように）
      for (const [o, v] of [[0, 20], [2, 0x0800], [4, 0], [6, time], [8, date], [22, n.length], [24, 0]]) common.setUint16(o, v, true);
      for (const [o, v] of [[10, crc32(bytes)], [14, size], [18, size]]) common.setUint32(o, v, true);
      // Blob はそのまま並べる（バイト列を抱え続けない。iPad は使えるメモリが少ない）
      out.push(Uint8Array.of(0x50, 0x4b, 3, 4), new Uint8Array(common.buffer), n, body instanceof Blob ? body : bytes);
      const tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, pos, true);
      central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), new Uint8Array(common.buffer), new Uint8Array(tail.buffer), n);
      pos += 30 + n.length + size; centralSize += 46 + n.length; count++;
    },
    finish(type = 'application/zip') {
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true);
      end.setUint32(12, centralSize, true); end.setUint32(16, pos, true);
      return new Blob([...out, ...central, new Uint8Array(end.buffer)], { type });
    },
  };
}

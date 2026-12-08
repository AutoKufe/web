/**
 * Minimal zip container (PKWARE APPNOTE, no zip64) for parts whose deflate
 * streams are produced elsewhere, e.g. by the platform's native
 * CompressionStream("deflate-raw").
 */

export interface ZipEntry {
  name: string;
  /** Uncompressed bytes (for the CRC and size fields). */
  data: Uint8Array;
  /** Raw deflate stream of `data`, or null to store it uncompressed. */
  deflated: Uint8Array | null;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256 * 8);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  for (let n = 0; n < 256; n++) {
    let c = table[n];
    for (let t = 1; t < 8; t++) {
      c = table[c & 0xff] ^ (c >>> 8);
      table[t * 256 + n] = c;
    }
  }
  return table;
})();

/** CRC-32 (IEEE), slicing-by-8. */
export function crc32(data: Uint8Array): number {
  const t = CRC_TABLE;
  let crc = -1;
  let i = 0;
  const end8 = data.length - (data.length % 8);
  for (; i < end8; i += 8) {
    const a = (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)) ^ crc;
    const b = data[i + 4] | (data[i + 5] << 8) | (data[i + 6] << 16) | (data[i + 7] << 24);
    crc =
      t[1792 + (a & 0xff)] ^
      t[1536 + ((a >>> 8) & 0xff)] ^
      t[1280 + ((a >>> 16) & 0xff)] ^
      t[1024 + (a >>> 24)] ^
      t[768 + (b & 0xff)] ^
      t[512 + ((b >>> 8) & 0xff)] ^
      t[256 + ((b >>> 16) & 0xff)] ^
      t[b >>> 24];
  }
  for (; i < data.length; i++) crc = t[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

// 1980-01-01 00:00, the DOS epoch, so identical input gives identical bytes.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

/** Packs entries in order into a zip file. Names must be ASCII. */
export function packZip(entries: ZipEntry[]): Uint8Array {
  const meta = entries.map((e) => {
    const body = e.deflated ?? e.data;
    if (e.data.length > 0xffffffff || body.length > 0xffffffff) throw new Error(`zip part too large: ${e.name}`);
    return { name: e.name, body, method: e.deflated ? 8 : 0, crc: crc32(e.data), size: e.data.length };
  });
  let total = 22;
  for (const m of meta) total += 30 + m.name.length + m.body.length + 46 + m.name.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let p = 0;
  const offsets: number[] = [];
  const writeName = (name: string) => {
    for (let i = 0; i < name.length; i++) out[p++] = name.charCodeAt(i);
  };

  for (const m of meta) {
    offsets.push(p);
    view.setUint32(p, 0x04034b50, true);
    view.setUint16(p + 4, 20, true);
    view.setUint16(p + 6, 0, true);
    view.setUint16(p + 8, m.method, true);
    view.setUint16(p + 10, DOS_TIME, true);
    view.setUint16(p + 12, DOS_DATE, true);
    view.setUint32(p + 14, m.crc, true);
    view.setUint32(p + 18, m.body.length, true);
    view.setUint32(p + 22, m.size, true);
    view.setUint16(p + 26, m.name.length, true);
    view.setUint16(p + 28, 0, true);
    p += 30;
    writeName(m.name);
    out.set(m.body, p);
    p += m.body.length;
  }

  const cdStart = p;
  meta.forEach((m, i) => {
    view.setUint32(p, 0x02014b50, true);
    view.setUint16(p + 4, 20, true);
    view.setUint16(p + 6, 20, true);
    view.setUint16(p + 8, 0, true);
    view.setUint16(p + 10, m.method, true);
    view.setUint16(p + 12, DOS_TIME, true);
    view.setUint16(p + 14, DOS_DATE, true);
    view.setUint32(p + 16, m.crc, true);
    view.setUint32(p + 20, m.body.length, true);
    view.setUint32(p + 24, m.size, true);
    view.setUint16(p + 28, m.name.length, true);
    view.setUint16(p + 30, 0, true);
    view.setUint16(p + 32, 0, true);
    view.setUint16(p + 34, 0, true);
    view.setUint16(p + 36, 0, true);
    view.setUint32(p + 38, 0, true);
    view.setUint32(p + 42, offsets[i], true);
    p += 46;
    writeName(m.name);
  });

  view.setUint32(p, 0x06054b50, true);
  view.setUint16(p + 4, 0, true);
  view.setUint16(p + 6, 0, true);
  view.setUint16(p + 8, meta.length, true);
  view.setUint16(p + 10, meta.length, true);
  view.setUint32(p + 12, p - cdStart, true);
  view.setUint32(p + 16, cdStart, true);
  view.setUint16(p + 20, 0, true);
  return out;
}

/** Raw deflate with the platform's native CompressionStream, or null when it is unavailable. */
export async function nativeDeflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  let stream: CompressionStream;
  try {
    stream = new CompressionStream("deflate-raw" as CompressionFormat);
  } catch {
    return null;
  }
  const writer = stream.writable.getWriter();
  // Errors surface through the reader below.
  writer.write(data as Uint8Array<ArrayBuffer>).catch(() => undefined);
  writer.close().catch(() => undefined);
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(length);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

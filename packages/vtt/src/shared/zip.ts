/** Plain ZIP files, so that a backup opens anywhere. Written without compressing: the pictures already are. */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export interface Entry {
  name: string;
  body: Uint8Array;
}

/** The pieces of a ZIP file, in order: for a Blob, which need not hold them all in one place. */
export function zip(entries: Entry[], at = new Date()): Uint8Array[] {
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const date = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const out: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const sum = crc32(e.body);
    // What both headers say: version, flags (names in UTF-8), stored, when, the sum, the sizes, the name's length.
    const common = (d: DataView, p: number) => {
      d.setUint16(p, 20, true);
      d.setUint16(p + 2, 0x800, true);
      d.setUint16(p + 6, time, true);
      d.setUint16(p + 8, date, true);
      d.setUint32(p + 10, sum, true);
      d.setUint32(p + 14, e.body.length, true);
      d.setUint32(p + 18, e.body.length, true);
      d.setUint16(p + 22, name.length, true);
    };
    const head = new Uint8Array(30 + name.length);
    const h = new DataView(head.buffer);
    h.setUint32(0, 0x04034b50, true);
    common(h, 4);
    head.set(name, 30);
    const line = new Uint8Array(46 + name.length);
    const l = new DataView(line.buffer);
    l.setUint32(0, 0x02014b50, true);
    l.setUint16(4, 20, true);
    common(l, 6);
    l.setUint32(42, offset, true);
    line.set(name, 46);
    out.push(head, e.body);
    list.push(line);
    offset += head.length + e.body.length;
  }
  const size = list.reduce((n, l) => n + l.length, 0);
  // Past these it takes another kind of ZIP; a backup is far from it.
  if (offset + size > 0xffffffff || entries.length > 0xffff) throw new Error("That's too much for one file.");
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);
  return [...out, ...list, end];
}

/** What's in a ZIP file, by name, each read when it's asked for. Nothing: it isn't one. */
export function unzip(data: Uint8Array): Map<string, () => Promise<Uint8Array>> | undefined {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  // A comment may follow it.
  while (end >= 0 && end > data.length - 66_000 && d.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || d.getUint32(end, true) !== 0x06054b50) return undefined;
  const out = new Map<string, () => Promise<Uint8Array>>();
  try {
    let p = d.getUint32(end + 16, true);
    for (let i = d.getUint16(end + 10, true); i > 0; i--) {
      if (d.getUint32(p, true) !== 0x02014b50) return undefined;
      const [how, sum, packed, full] = [d.getUint16(p + 10, true), d.getUint32(p + 16, true), d.getUint32(p + 20, true), d.getUint32(p + 24, true)];
      const [n, more, note, at] = [d.getUint16(p + 28, true), d.getUint16(p + 30, true), d.getUint16(p + 32, true), d.getUint32(p + 42, true)];
      const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + n));
      p += 46 + n + more + note;
      out.set(name, async () => {
        const start = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true);
        const raw = data.subarray(start, start + packed);
        let body: Uint8Array;
        if (how === 0) body = raw;
        // Packed again by someone's computer.
        else if (how === 8) body = new Uint8Array(await new Response(new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
        else throw new Error(`${name} is packed in a way that can't be read here.`);
        if (body.length !== full || crc32(body) !== sum) throw new Error(`${name} is damaged.`);
        return body;
      });
    }
  } catch {
    return undefined;
  }
  return out;
}

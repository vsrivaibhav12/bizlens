import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { buildZip } from '../src/zip.ts';

describe('buildZip', () => {
  it('round-trips two entries through a standard zip layout', () => {
    const a = Buffer.from('hello hello hello hello'), b = Buffer.alloc(5000, 7);
    const zip = buildZip([{ name: 'a.txt', data: a }, { name: 'dir/b.bin', data: b }]);
    const eocd = zip.length - 22;
    expect(zip.readUInt32LE(eocd)).toBe(0x06054b50);
    expect(zip.readUInt16LE(eocd + 10)).toBe(2);                       // central directory count
    const out: Record<string, Buffer> = {};
    let off = 0;
    for (let i = 0; i < 2; i++) {
      expect(zip.readUInt32LE(off)).toBe(0x04034b50);
      const method = zip.readUInt16LE(off + 8), crc = zip.readUInt32LE(off + 14), csize = zip.readUInt32LE(off + 18);
      const nlen = zip.readUInt16LE(off + 26), xlen = zip.readUInt16LE(off + 28);
      const name = zip.subarray(off + 30, off + 30 + nlen).toString();
      const raw = zip.subarray(off + 30 + nlen + xlen, off + 30 + nlen + xlen + csize);
      const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
      expect(zlib.crc32(data)).toBe(crc);
      out[name] = data; off += 30 + nlen + xlen + csize;
    }
    expect(out['a.txt'].equals(a)).toBe(true);
    expect(out['dir/b.bin'].equals(b)).toBe(true);
  });
});

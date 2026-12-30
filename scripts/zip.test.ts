import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, zipBuffer } from './zip';

describe('ZIP-Schreiber', () => {
  it('schreibt lesbare Einträge und ein passendes Verzeichnis', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    const files: [string, Buffer][] = [['a/ä.md', Buffer.from('Größe '.repeat(50))], ['b.txt', Buffer.alloc(0)]];
    const zip = zipBuffer(files);
    const end = zip.length - 22;
    expect(zip.readUInt16LE(end + 10)).toBe(2);
    let at = zip.readUInt32LE(end + 16);
    for (const [path, data] of files) {
      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      const nameLength = zip.readUInt16LE(at + 28);
      expect(zip.toString('utf8', at + 46, at + 46 + nameLength)).toBe(path);
      const local = zip.readUInt32LE(at + 42);
      expect(zip.readUInt32LE(local)).toBe(0x04034b50);
      const start = local + 30 + nameLength;
      expect(inflateRawSync(zip.subarray(start, start + zip.readUInt32LE(at + 20)))).toEqual(data);
      at += 46 + nameLength;
    }
    expect(at).toBe(end);
  });
});

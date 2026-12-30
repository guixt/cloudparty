/** Kleiner ZIP-Schreiber ohne fremdes Programm (Windows kennt kein `zip`). */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Packt Dateien (Pfad mit `/` → Inhalt) in ein ZIP. */
export function zipBuffer(files: [string, Buffer][], when = new Date()): Buffer {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const day = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const body: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const [path, data] of files) {
    const name = Buffer.from(path, 'utf8');
    const packed = deflateRawSync(data);
    // Gemeinsame Felder: Version 2.0, UTF-8-Namen, Deflate, Zeit, Prüfsumme, Größen, Namenslänge
    const common = Buffer.alloc(26);
    [20, 0x800, 8, time, day].forEach((v, i) => common.writeUInt16LE(v, i * 2));
    [crc32(data), packed.length, data.length].forEach((v, i) => common.writeUInt32LE(v, 10 + i * 4));
    common.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, name);
    body.push(Buffer.from('PK\x03\x04', 'latin1'), common, name, packed);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, directory, end]);
}

/** Packt alle Dateien unter `folder` mit Pfaden relativ dazu. */
export function zipFolder(folder: string, target: string): void {
  const list = (rel: string): string[] => readdirSync(join(folder, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(`${rel}${e.name}/`) : [rel + e.name]));
  writeFileSync(target, zipBuffer(list('').sort().map((path) => [path, readFileSync(join(folder, path))])));
}

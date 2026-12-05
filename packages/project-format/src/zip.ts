import zlib from 'node:zlib';
import { StudioError } from '@ucs/contracts';

export interface ZipInputEntry {
  name: string;
  data: Buffer;
  /** When true, store uncompressed (method 0) — required for EPUB 3 `mimetype` first entry */
  store?: boolean;
}

export interface ZipExtractedEntry {
  name: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  data: Buffer;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function assertSafeEntryName(name: string): string {
  const normalized = name.replaceAll('\\', '/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.includes('\0') ||
    normalized.split('/').includes('..')
  ) {
    throw new StudioError('VALIDATION_ERROR', `Unsafe ZIP entry path rejected: "${name}"`);
  }
  return normalized;
}

/**
 * Pure-Node standards-compliant ZIP archive writer supporting STORE (0) and DEFLATE (8).
 */
export function createZipBuffer(entries: ZipInputEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safeName = assertSafeEntryName(entry.name);
    const nameBuf = Buffer.from(safeName, 'utf8');
    const uncompressed = entry.data;
    const checksum = crc32(uncompressed);
    const useStore = entry.store === true || uncompressed.length === 0;
    const method = useStore ? 0 : 8;
    const compressed = useStore ? uncompressed : zlib.deflateRawSync(uncompressed, { level: 6 });

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date (2022-01-01 deterministic)
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central file header signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

/**
 * Pure-Node ZIP reader supporting STORE (0) and DEFLATE (8) with CRC-32 verification
 * and path traversal protection.
 */
export function readZipBuffer(zipBuf: Buffer): ZipExtractedEntry[] {
  if (zipBuf.length < 22) {
    throw new StudioError('IMPORT_UNSUPPORTED', 'Invalid ZIP archive: file is too small.');
  }

  // Locate End of Central Directory record
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new StudioError('IMPORT_UNSUPPORTED', 'Invalid ZIP archive: missing central directory.');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const entries: ZipExtractedEntry[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new StudioError('IMPORT_UNSUPPORTED', 'Corrupted ZIP central directory header.');
    }

    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuf.readUInt32LE(cursor + 16);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const rawName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directory entries
    if (rawName.endsWith('/')) continue;
    const safeName = assertSafeEntryName(rawName);

    if (
      localHeaderOffset + 30 > zipBuf.length ||
      zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new StudioError('IMPORT_UNSUPPORTED', `Corrupted local header for "${safeName}".`);
    }

    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    if (dataStart > zipBuf.length || dataStart + compressedSize > zipBuf.length) {
      throw new StudioError('IMPORT_UNSUPPORTED', `Corrupted ZIP entry bounds for "${safeName}".`);
    }
    const compressedSlice = zipBuf.subarray(dataStart, dataStart + compressedSize);

    let data: Buffer;
    if (compressionMethod === 0) {
      data = Buffer.from(compressedSlice);
    } else if (compressionMethod === 8) {
      try {
        data = zlib.inflateRawSync(compressedSlice);
      } catch (err) {
        throw new StudioError(
          'IMPORT_UNSUPPORTED',
          `Corrupted compressed data while reading "${safeName}" from ZIP archive.`,
          { cause: err },
        );
      }
    } else {
      throw new StudioError(
        'IMPORT_UNSUPPORTED',
        `Unsupported ZIP compression method ${compressionMethod} for "${safeName}".`,
      );
    }

    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new StudioError(
        'ASSET_HASH_MISMATCH',
        `CRC-32 checksum mismatch while reading "${safeName}" from ZIP archive.`,
      );
    }

    entries.push({
      name: safeName,
      compressionMethod,
      crc32: actualCrc,
      compressedSize,
      uncompressedSize,
      data,
    });
  }

  return entries;
}

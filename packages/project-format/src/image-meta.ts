import path from 'node:path';

export interface DetectedFileMetadata {
  mimeType: string;
  width: number | null;
  height: number | null;
}

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.epub': 'application/epub+zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.csv': 'text/csv',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
};

export function detectMimeType(fileName: string, data?: Buffer): string {
  if (data && data.length >= 12) {
    if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
      return 'image/png';
    }
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
      return 'image/jpeg';
    }
    if (data.subarray(0, 6).toString('ascii').startsWith('GIF8')) {
      return 'image/gif';
    }
    if (
      data.subarray(0, 4).toString('ascii') === 'RIFF' &&
      data.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
  }
  const ext = path.extname(fileName).toLowerCase();
  return EXT_TO_MIME[ext] ?? 'application/octet-stream';
}

function readPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width > 0 && height > 0) return { width, height };
  return null;
}

function readGifDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 10) return null;
  if (!buf.subarray(0, 6).toString('ascii').startsWith('GIF8')) return null;
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  if (width > 0 && height > 0) return { width, height };
  return null;
}

function readJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1]!;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      if (width > 0 && height > 0) return { width, height };
      return null;
    }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) {
      offset += 2;
    } else {
      if (offset + 4 > buf.length) break;
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }
  return null;
}

function readWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (
    buf.length < 30 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return null;
  }
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
    const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    if (width > 0 && height > 0) return { width, height };
  }
  return null;
}

function readSvgDimensions(buf: Buffer): { width: number; height: number } | null {
  const head = buf.subarray(0, 2048).toString('utf8');
  const svgTag = head.match(/<svg\b[^>]*>/i)?.[0];
  if (!svgTag) return null;
  const wMatch = svgTag.match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)/i);
  const hMatch = svgTag.match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)/i);
  if (wMatch?.[1] && hMatch?.[1]) {
    return { width: Math.round(Number(wMatch[1])), height: Math.round(Number(hMatch[1])) };
  }
  const vbMatch = svgTag.match(
    /\bviewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)/i,
  );
  if (vbMatch?.[1] && vbMatch?.[2]) {
    return { width: Math.round(Number(vbMatch[1])), height: Math.round(Number(vbMatch[2])) };
  }
  return null;
}

export function inspectFileMetadata(fileName: string, data: Buffer): DetectedFileMetadata {
  const mimeType = detectMimeType(fileName, data);
  let dims: { width: number; height: number } | null = null;
  if (mimeType === 'image/png') dims = readPngDimensions(data);
  else if (mimeType === 'image/jpeg') dims = readJpegDimensions(data);
  else if (mimeType === 'image/gif') dims = readGifDimensions(data);
  else if (mimeType === 'image/webp') dims = readWebpDimensions(data);
  else if (mimeType === 'image/svg+xml') dims = readSvgDimensions(data);

  return {
    mimeType,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
  };
}

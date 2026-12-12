import { htmlToText } from '../text';

/** Subset of the Gmail API `MessagePart` resource used by Spendi. */
export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  internalDate?: string;
  payload?: GmailPart;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LOOKUP = new Map([...ALPHABET].map((char, index) => [char, index]));

/** Decode Gmail's base64url body data (Hermes has no Buffer). */
export function base64UrlToBytes(value: string): Uint8Array {
  const clean = value.replace(/\+/g, '-').replace(/\//g, '_').replace(/[=\s]/g, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const index = LOOKUP.get(char);
    if (index === undefined) continue;
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/** UTF-8 decode with replacement characters for malformed input. */
export function utf8Decode(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length;) {
    const byte = bytes[i]!;
    let code = 0xfffd;
    let length = 1;
    if (byte < 0x80) code = byte;
    else if (byte >= 0xc2 && byte < 0xe0) length = 2;
    else if (byte >= 0xe0 && byte < 0xf0) length = 3;
    else if (byte >= 0xf0 && byte < 0xf5) length = 4;
    if (length > 1) {
      const tail = bytes.subarray(i + 1, i + length);
      if (tail.length === length - 1 && tail.every(value => (value & 0xc0) === 0x80)) {
        code = byte & (0xff >> (length + 1));
        for (const value of tail) code = (code << 6) | (value & 0x3f);
        if ((length === 3 && code < 0x800) || (length === 4 && (code < 0x10000 || code > 0x10ffff)) || (code >= 0xd800 && code <= 0xdfff)) code = 0xfffd;
      } else {
        code = 0xfffd;
        length = 1;
      }
    }
    output += String.fromCodePoint(code);
    i += length;
  }
  return output;
}

function charset(part: GmailPart): string {
  const type = part.headers?.find(header => header.name.toLowerCase() === 'content-type')?.value ?? '';
  return /charset="?([^";\s]+)/i.exec(type)?.[1]?.toLowerCase() ?? 'utf-8';
}

function decodePart(part: GmailPart): string {
  const bytes = base64UrlToBytes(part.body?.data ?? '');
  const set = charset(part);
  if (set === 'iso-8859-1' || set === 'latin1' || set === 'us-ascii' || set === 'windows-1252') {
    let text = '';
    for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
    return text;
  }
  return utf8Decode(bytes);
}

function collect(part: GmailPart, out: { plain: string[]; html: string[] }): void {
  if (part.filename || part.body?.attachmentId || part.headers?.some(h =>
    h.name.toLowerCase() === 'content-disposition' && /^attachment\b/i.test(h.value))) return;
  const type = (part.mimeType ?? '').toLowerCase();
  if (type.startsWith('multipart/')) { for (const child of part.parts ?? []) collect(child, out); return; }
  if (!part.body?.data) return;
  if (type === 'text/plain') out.plain.push(decodePart(part));
  else if (type === 'text/html') out.html.push(decodePart(part));
}

/**
 * Plain-text body: text/plain when it carries figures, otherwise text/html
 * reduced to text (some banks send a "view in browser" stub as text/plain).
 */
export function messageText(message: GmailMessage): string {
  const out = { plain: [] as string[], html: [] as string[] };
  if (message.payload) collect(message.payload, out);
  const plain = out.plain.join('\n');
  if (/(?:\b(?:NGN|USD|GBP|EUR|N)|[₦$£€]|\b(?:amount|amt)\s*[:=])\s*\d/i.test(plain) || !out.html.length) return plain;
  return out.html.map(htmlToText).join('\n');
}

export function header(message: GmailMessage, name: string): string | null {
  const value = message.payload?.headers?.find(item => item.name.toLowerCase() === name.toLowerCase())?.value;
  return value ?? null;
}

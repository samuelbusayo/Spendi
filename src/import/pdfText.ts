import { inflateSync, unzlibSync } from 'fflate';
import { ImportError } from './types';

/**
 * Minimal on-device PDF text extraction for bank statements (no server, no AI).
 * Handles Flate streams, object streams, ToUnicode CMaps and Tj/TJ/'/" text with
 * positions, then rebuilds lines by y-coordinate with wide gaps marked as columns.
 * Encrypted and image-only (scanned) PDFs are refused with a clear message.
 */
const MAX_BYTES = 15 * 1024 * 1024;

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}
function toBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

export function base64ToBytes(base64: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0, bits = 0, index = 0;
  for (const char of clean) {
    buffer = (buffer << 6) | alphabet.indexOf(char);
    bits += 6;
    if (bits >= 8) { bits -= 8; out[index++] = (buffer >> bits) & 0xff; }
  }
  return out.subarray(0, index);
}

interface PdfObject { dict: string; stream: Uint8Array | null }

function decodeStream(dict: string, raw: Uint8Array): Uint8Array | null {
  if (!/\/Filter/.test(dict)) return raw;
  if (!/\/FlateDecode/.test(dict) || /\/(DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode|LZWDecode|ASCII85Decode)/.test(dict)) return null;
  try { return unzlibSync(raw); } catch { try { return inflateSync(raw); } catch { return null; } }
}

function parseObjects(data: string): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const pattern = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(data))) {
    const start = match.index + match[0].length;
    const end = data.indexOf('endobj', start);
    if (end < 0) break;
    const body = data.slice(start, end);
    const streamAt = body.search(/\bstream\r?\n/);
    let dict = body;
    let stream: Uint8Array | null = null;
    if (streamAt >= 0) {
      dict = body.slice(0, streamAt);
      const dataStart = start + streamAt + body.slice(streamAt).match(/^stream\r?\n/)![0].length;
      const length = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      let dataEnd = length ? dataStart + Number(length[1]) : data.indexOf('endstream', dataStart);
      if (dataEnd > end || dataEnd < dataStart) dataEnd = data.indexOf('endstream', dataStart);
      stream = decodeStream(dict, toBytes(data.slice(dataStart, dataEnd)));
    }
    objects.set(Number(match[1]), { dict, stream });
    pattern.lastIndex = end;
  }
  // Objects packed inside object streams (PDF 1.5+).
  for (const object of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm/.test(object.dict) || !object.stream) continue;
    const first = Number(/\/First\s+(\d+)/.exec(object.dict)?.[1] ?? NaN);
    const count = Number(/\/N\s+(\d+)/.exec(object.dict)?.[1] ?? NaN);
    if (!Number.isFinite(first) || !Number.isFinite(count)) continue;
    const text = latin1(object.stream);
    const header = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < count; i++) {
      const id = header[i * 2]!;
      const offset = header[i * 2 + 1]!;
      const next = i + 1 < count ? header[(i + 1) * 2 + 1]! : text.length - first;
      if (!objects.has(id)) objects.set(id, { dict: text.slice(first + offset, first + next), stream: null });
    }
  }
  return objects;
}

const ref = (text: string, key: string): number | null => {
  const match = new RegExp(String.raw`\/${key}\s+(\d+)\s+\d+\s+R`).exec(text);
  return match ? Number(match[1]) : null;
};

/** Inner text of the dictionary value for `key`, following one indirect reference. */
function dictValue(objects: Map<number, PdfObject>, text: string, key: string): string | null {
  const at = text.search(new RegExp(String.raw`\/${key}\b`));
  if (at < 0) return null;
  const rest = text.slice(at + key.length + 1).trimStart();
  const indirect = /^(\d+)\s+\d+\s+R/.exec(rest);
  if (indirect) return objects.get(Number(indirect[1]))?.dict ?? null;
  if (!rest.startsWith('<<')) return null;
  let depth = 0;
  for (let i = 0; i < rest.length - 1; i++) {
    if (rest[i] === '<' && rest[i + 1] === '<') { depth++; i++; }
    else if (rest[i] === '>' && rest[i + 1] === '>') { depth--; i++; if (!depth) return rest.slice(2, i - 1); }
  }
  return null;
}

type CMap = { map: Map<number, string>; bytes: 1 | 2 };

function hexToString(hex: string): string {
  let out = '';
  for (let i = 0; i + 3 < hex.length + 1; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4).padEnd(4, '0'), 16));
  return out;
}

function parseCMap(text: string): CMap {
  const map = new Map<number, string>();
  let bytes: 1 | 2 = 1;
  const space = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text);
  if (space && space[1]!.length >= 4) bytes = 2;
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(parseInt(pair[1]!, 16), hexToString(pair[2]!));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const range of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g)) {
      const low = parseInt(range[1]!, 16), high = parseInt(range[2]!, 16);
      if (high - low > 65535) continue;
      if (range[3]!.startsWith('[')) {
        const items = [...range[3]!.matchAll(/<([0-9a-fA-F]+)>/g)].map(item => hexToString(item[1]!));
        items.forEach((value, index) => map.set(low + index, value));
      } else {
        const base = hexToString(range[3]!.slice(1, -1));
        for (let code = low; code <= high; code++) map.set(code, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + code - low));
      }
    }
  }
  return { map, bytes };
}

function decodeText(raw: string, cmap: CMap | undefined): string {
  if (!cmap) return raw;
  let out = '';
  for (let i = 0; i < raw.length; i += cmap.bytes) {
    const code = cmap.bytes === 2 ? (raw.charCodeAt(i) << 8) | (raw.charCodeAt(i + 1) || 0) : raw.charCodeAt(i);
    out += cmap.map.get(code) ?? (cmap.bytes === 1 ? String.fromCharCode(code) : '');
  }
  return out;
}

function readLiteral(content: string, start: number): { value: string; end: number } {
  let depth = 1, value = '';
  let i = start + 1;
  for (; i < content.length && depth; i++) {
    const char = content[i]!;
    if (char === '\\') {
      const next = content[++i]!;
      const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
      if (next in escapes) value += escapes[next];
      else if (/[0-7]/.test(next)) {
        let octal = next;
        while (octal.length < 3 && /[0-7]/.test(content[i + 1] ?? '')) octal += content[++i];
        value += String.fromCharCode(parseInt(octal, 8) & 0xff);
      } else if (next === '\r' || next === '\n') { if (next === '\r' && content[i + 1] === '\n') i++; }
      else value += next;
    } else if (char === '(') { depth++; value += char; }
    else if (char === ')') { depth--; if (depth) value += char; }
    else value += char;
  }
  return { value, end: i };
}

interface Item { x: number; y: number; text: string; size: number }

function textItems(content: string, fonts: Map<string, CMap | undefined>): Item[] {
  const items: Item[] = [];
  const operands: (string | number | { raw: string } | (string | number)[])[] = [];
  let font: CMap | undefined, fontSize = 10, scale = 1, leading = 0;
  const size = () => Math.abs(fontSize * scale) || 10;
  let lineX = 0, lineY = 0, x = 0, y = 0;
  const show = (raw: string) => {
    const text = decodeText(raw, font);
    if (text.trim()) items.push({ x, y, text, size: size() });
    x += text.length * size() * 0.5;
  };
  let i = 0;
  while (i < content.length) {
    const char = content[i]!;
    if (/\s/.test(char)) { i++; continue; }
    if (char === '%') { while (i < content.length && content[i] !== '\n' && content[i] !== '\r') i++; continue; }
    if (char === '(') { const literal = readLiteral(content, i); operands.push({ raw: literal.value }); i = literal.end; continue; }
    if (char === '<' && content[i + 1] !== '<') {
      const end = content.indexOf('>', i);
      const hex = content.slice(i + 1, end).replace(/\s/g, '');
      let raw = '';
      for (let h = 0; h < hex.length; h += 2) raw += String.fromCharCode(parseInt(hex.slice(h, h + 2).padEnd(2, '0'), 16));
      operands.push({ raw }); i = end + 1; continue;
    }
    if (char === '[') {
      const array: (string | number)[] = [];
      i++;
      while (i < content.length && content[i] !== ']') {
        const c = content[i]!;
        if (c === '(') { const literal = readLiteral(content, i); array.push(literal.value); i = literal.end; }
        else if (c === '<') {
          const end = content.indexOf('>', i);
          const hex = content.slice(i + 1, end).replace(/\s/g, '');
          let raw = '';
          for (let h = 0; h < hex.length; h += 2) raw += String.fromCharCode(parseInt(hex.slice(h, h + 2).padEnd(2, '0'), 16));
          array.push(raw); i = end + 1;
        } else if (/[-+.\d]/.test(c)) { const number = /^[-+]?\d*\.?\d+/.exec(content.slice(i, i + 32)); if (number) { array.push(Number(number[0])); i += number[0].length; } else i++; }
        else i++;
      }
      operands.push(array); i++; continue;
    }
    if (char === '<' && content[i + 1] === '<') { const end = content.indexOf('>>', i); i = end < 0 ? content.length : end + 2; continue; }
    const number = /^[-+]?\d*\.?\d+/.exec(content.slice(i, i + 32));
    if (number && /[-+.\d]/.test(char)) { operands.push(Number(number[0])); i += number[0].length; continue; }
    const word = /^(\/[^\s/[\]()<>{}%]*|[A-Za-z'"*]+[0-9]*)/.exec(content.slice(i, i + 64));
    if (!word) { i++; continue; }
    i += word[0].length;
    const token = word[0];
    if (token.startsWith('/')) { operands.push(token); continue; }
    const nums = operands.filter((value): value is number => typeof value === 'number');
    switch (token) {
      case 'BT': lineX = x = 0; lineY = y = 0; scale = 1; break;
      case 'Tf': { const name = operands.find((value): value is string => typeof value === 'string' && value.startsWith('/')); font = name ? fonts.get(name.slice(1)) : undefined; fontSize = nums[nums.length - 1] ?? fontSize; break; }
      case 'TL': leading = nums[0] ?? leading; break;
      case 'Td': case 'TD': lineX += (nums[0] ?? 0) * scale; lineY += (nums[1] ?? 0) * scale; if (token === 'TD') leading = -(nums[1] ?? 0); x = lineX; y = lineY; break;
      case 'Tm': lineX = x = nums[4] ?? 0; lineY = y = nums[5] ?? 0; scale = Math.abs(nums[3] || nums[0] || 1); break;
      case 'T*': lineY -= leading * scale; x = lineX; y = lineY; break;
      case 'Tj': { const last = operands[operands.length - 1]; if (last && typeof last === 'object' && 'raw' in last) show(last.raw); break; }
      case "'": case '"': { lineY -= leading; x = lineX; y = lineY; const last = operands[operands.length - 1]; if (last && typeof last === 'object' && 'raw' in last) show(last.raw); break; }
      case 'TJ': {
        const array = operands[operands.length - 1];
        if (Array.isArray(array)) {
          let text = '';
          for (const part of array) {
            if (typeof part === 'number') { if (part < -180) text += ' '; }
            else text += decodeText(part, font);
          }
          if (text.trim()) items.push({ x, y, text, size: size() });
          x += text.length * size() * 0.5;
        }
        break;
      }
    }
    operands.length = 0;
  }
  return items;
}

function toLines(items: Item[]): string[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0]!.y - item.y) <= Math.max(2, item.size * 0.4)) row.push(item);
    else rows.push([item]);
  }
  return rows.map(row => {
    row.sort((a, b) => a.x - b.x);
    let line = '';
    let end = -Infinity;
    for (const item of row) {
      const gap = item.x - end;
      if (line) line += gap > item.size * 1.2 ? '   ' : gap > item.size * 0.15 ? ' ' : '';
      line += item.text;
      end = item.x + item.text.length * item.size * 0.5;
    }
    return line.replace(/\s+$/, '');
  }).filter(line => line.trim());
}

export function extractPdfLines(bytes: Uint8Array): string[] {
  if (bytes.length > MAX_BYTES) throw new ImportError('too_large', 'This PDF is larger than 15 MB.');
  const data = latin1(bytes);
  if (!data.slice(0, 1024).includes('%PDF-')) throw new ImportError('not_pdf', 'This file is not a PDF.');
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(data) || /\/Encrypt\s*<</.test(data)) {
    throw new ImportError('encrypted', 'This PDF is password-protected. Save an unlocked copy from your bank app, or export CSV.');
  }
  const objects = parseObjects(data);
  const cmaps = new Map<number, CMap>();
  const lines: string[] = [];
  let images = 0;
  const pages = [...objects.entries()].filter(([, object]) => /\/Type\s*\/Page\b(?!s)/.test(object.dict));
  for (const [, page] of pages) {
    // Resources may be inherited from a parent Pages node.
    let resources: string | null = null;
    let node: PdfObject | undefined = page;
    for (let depth = 0; node && !resources && depth < 10; depth++) {
      resources = dictValue(objects, node.dict, 'Resources');
      const parent = ref(node.dict, 'Parent');
      node = parent === null ? undefined : objects.get(parent);
    }
    const fonts = new Map<string, CMap | undefined>();
    const fontDict = resources ? dictValue(objects, resources, 'Font') : null;
    if (fontDict) {
      for (const entry of fontDict.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
        const fontObject = objects.get(Number(entry[2]));
        const unicode = fontObject ? ref(fontObject.dict, 'ToUnicode') : null;
        if (unicode !== null) {
          if (!cmaps.has(unicode)) {
            const stream = objects.get(unicode)?.stream;
            if (stream) cmaps.set(unicode, parseCMap(latin1(stream)));
          }
          fonts.set(entry[1]!, cmaps.get(unicode));
        } else fonts.set(entry[1]!, undefined);
      }
    }
    const contentRefs: number[] = [];
    const arrayMatch = /\/Contents\s*\[([^\]]*)\]/.exec(page.dict);
    if (arrayMatch) for (const item of arrayMatch[1]!.matchAll(/(\d+)\s+\d+\s+R/g)) contentRefs.push(Number(item[1]));
    else { const single = ref(page.dict, 'Contents'); if (single !== null) contentRefs.push(single); }
    const content = contentRefs.map(id => objects.get(id)?.stream).filter((stream): stream is Uint8Array => !!stream).map(latin1).join('\n');
    if (/\/Im\d*\s+Do|\bDo\b/.test(content) && !/\bT[jJ]\b/.test(content)) images++;
    lines.push(...toLines(textItems(content, fonts)));
  }
  const characters = lines.join('').replace(/\s/g, '').length;
  if (!pages.length) throw new ImportError('unsupported', 'Could not read pages from this PDF. Export CSV instead.');
  if (characters < 20) {
    throw new ImportError('scanned', images ? 'This looks like a scanned statement (images only). Export a CSV or a text PDF from your bank instead.'
      : 'No readable text found in this PDF. Export CSV instead.');
  }
  return lines;
}

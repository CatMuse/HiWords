import { unzlibSync } from 'fflate';

const MAX_BLOCK = 32 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
export const mdxKey = (text: string): string => text.trim().normalize('NFC').toLowerCase();
export function mdxSelection(text: string): string | null {
    const key = text.trim().replace(/^[“”"]+|[“”,.!?:;"]+$/g, '');
    return key.length <= 120 && /^[\p{L}\p{N}][\p{L}\p{N}'’‘‐‑–—.,&() /-]*$/u.test(key) ? key : null;
}

class Cursor {
    position = 0;
    constructor(readonly bytes: Uint8Array) {}
    take(size: number): Uint8Array {
        if (!Number.isSafeInteger(size) || size < 0 || this.position + size > this.bytes.length) throw Error('Truncated MDX file');
        const result = this.bytes.subarray(this.position, this.position + size); this.position += size; return result;
    }
    number(size: 2 | 4 | 8, littleEndian = false): number {
        const bytes = this.take(size), view = new DataView(bytes.buffer, bytes.byteOffset, size);
        const value = size === 2 ? view.getUint16(0, littleEndian) : size === 4 ? view.getUint32(0, littleEndian)
            : view.getUint32(0) * 0x100000000 + view.getUint32(4);
        if (!Number.isSafeInteger(value)) throw Error('MDX offset is too large');
        return value;
    }
}
function adler32(bytes: Uint8Array): number {
    let a = 1, b = 0;
    for (let offset = 0; offset < bytes.length; offset += 5552) {
        for (const byte of bytes.subarray(offset, offset + 5552)) { a += byte; b += a; }
        a %= 65521; b %= 65521;
    }
    return ((b << 16) | a) >>> 0;
}
function unpack(bytes: Uint8Array, expected: number): Uint8Array {
    if (expected > MAX_BLOCK) throw Error('MDX block exceeds the supported size');
    const cursor = new Cursor(bytes), type = cursor.number(4, true), checksum = cursor.number(4);
    if (type !== 0 && type !== 2) throw Error('This MDX compression is not supported (use uncompressed or zlib MDX 2.0)');
    // Fixed output buffers bound decompression memory even for corrupt inputs.
    const result = type === 0 ? cursor.take(bytes.length - 8) : unzlibSync(cursor.take(bytes.length - 8), { out: new Uint8Array(expected) });
    if (result.length !== expected || adler32(result) !== checksum) throw Error('MDX block checksum or size mismatch');
    if (type === 2 && (bytes.length < 14 || new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4).getUint32(0) !== checksum))
        throw Error('MDX zlib checksum mismatch');
    return result;
}
interface KeyRecord { word: string; offset: number; end: number }
interface RecordBlock { fileOffset: number; compressed: number; start: number; size: number }
export interface MdxArticle { word: string; html: string; label?: string }

/** The Open Learner exporter emits flat sibling sections, one per upstream entry.
 * Keep their identities separate rather than silently collecting only the first. */
export function splitMdxArticle(article: MdxArticle): MdxArticle[] {
    const sections = Array.from(article.html.matchAll(/<section\b[^>]*>[\s\S]*?<\/section\s*>/gi));
    if (sections.length < 2 || sections.some(s => !/^<section\b[^>]*\bclass="od-sec"[^>]*>/i.test(s[0]) || !/\bdata-id="[^"]+"/.test(s[0]))) return [article];
    return sections.map((selected, index) => {
        let html = article.html;
        for (const section of [...sections].reverse()) if (section !== selected) html = html.slice(0, section.index) + html.slice(section.index! + section[0].length);
        const layer = /\bdata-layer="([^"]+)"/.exec(selected[0])?.[1] || 'entry';
        return { word: article.word, html, label: `${article.word} · ${layer} (${index + 1})` };
    });
}

/** Unencrypted MDX 2.0 UTF-8. Index keys once; decompress only requested record blocks. */
export class MdxReader {
    readonly title: string;
    readonly entryCount: number;
    private keys = new Map<string, KeyRecord[]>();
    private records: RecordBlock[] = [];
    private blocks = new Map<number, Uint8Array>();
    private constructor(private bytes: Uint8Array, title: string, count: number) { this.title = title; this.entryCount = count; }

    static async open(buffer: ArrayBuffer, current: () => boolean = () => true): Promise<MdxReader> {
        const cursor = new Cursor(new Uint8Array(buffer));
        const headerBytes = cursor.take(cursor.number(4));
        if (headerBytes.length > 1024 * 1024 || adler32(headerBytes) !== cursor.number(4, true)) throw Error('Invalid MDX header');
        const header = new TextDecoder('utf-16le').decode(headerBytes);
        const attr = (name: string) => new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(header)?.[1] || '';
        if (attr('GeneratedByEngineVersion') !== '2.0' || !/^utf-?8$/i.test(attr('Encoding')))
            throw Error('Only UTF-8 MDX 2.0 dictionaries are supported');
        if (attr('Encrypted') && !/^(0|No)$/i.test(attr('Encrypted'))) throw Error('Encrypted MDX dictionaries are not supported');
        const preambleStart = cursor.position;
        const keyBlocks = cursor.number(8), count = cursor.number(8), infoSize = cursor.number(8), infoCompressed = cursor.number(8), keysSize = cursor.number(8);
        if (adler32(cursor.bytes.subarray(preambleStart, cursor.position)) !== cursor.number(4)) throw Error('Invalid MDX index header');
        if (!count || count > 2000000 || !keyBlocks || keyBlocks > count) throw Error('Unsupported MDX index size');
        const reader = new MdxReader(cursor.bytes, attr('Title').replace(/&amp;/g, '&'), count);
        const info = new Cursor(unpack(cursor.take(infoCompressed), infoSize));
        const all: KeyRecord[] = [];
        const keysStart = cursor.position;
        for (let i = 0; i < keyBlocks; i++) {
            if (!current()) throw Error('Dictionary changed. Select the word again.');
            const entries = info.number(8);
            info.take(info.number(2) + 1); info.take(info.number(2) + 1);
            const compressed = info.number(8), expanded = info.number(8);
            const block = new Cursor(unpack(cursor.take(compressed), expanded));
            if (entries > count - all.length) throw Error('Invalid MDX key count');
            for (let k = 0; k < entries; k++) {
                const offset = block.number(8), start = block.position;
                while (block.position < block.bytes.length && block.bytes[block.position] !== 0) block.position++;
                if (block.position === block.bytes.length) throw Error('Unterminated MDX key');
                const word = decoder.decode(block.bytes.subarray(start, block.position)); block.take(1);
                const record = { word, offset, end: 0 }; all.push(record);
                const key = mdxKey(word), matches = reader.keys.get(key) || [];
                matches.push(record); reader.keys.set(key, matches);
            }
            if (block.position !== block.bytes.length) throw Error('Invalid MDX key block');
            // Yield between blocks so indexing cannot monopolize the reading UI.
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        if (cursor.position - keysStart !== keysSize || all.length !== count || info.position !== info.bytes.length) throw Error('Invalid MDX index');
        const recordBlocks = cursor.number(8), recordCount = cursor.number(8), recordInfoSize = cursor.number(8), recordBytes = cursor.number(8);
        if (recordCount !== count || recordBlocks > count || recordInfoSize !== recordBlocks * 16) throw Error('Invalid MDX record index');
        const recordInfo = new Cursor(cursor.take(recordInfoSize));
        let fileOffset = cursor.position, start = 0;
        for (let i = 0; i < recordBlocks; i++) {
            const compressed = recordInfo.number(8), size = recordInfo.number(8);
            if (size > MAX_BLOCK || compressed < 8) throw Error('Unsupported MDX record block size');
            reader.records.push({ fileOffset, compressed, start, size }); fileOffset += compressed; start += size;
        }
        if (fileOffset - cursor.position !== recordBytes || fileOffset !== cursor.bytes.length) throw Error('Truncated MDX records');
        // Record offsets need not follow keyword sort order; aliases can share an offset.
        all.sort((a, b) => a.offset - b.offset);
        let end = start;
        for (let i = all.length - 1; i >= 0; i--) {
            const item = all[i];
            if (item.offset < 0 || item.offset >= start) throw Error('Invalid MDX record offset');
            item.end = i + 1 < all.length && all[i + 1].offset === item.offset ? all[i + 1].end : end;
            end = item.offset;
        }
        if (!current()) throw Error('Dictionary changed. Select the word again.');
        return reader;
    }

    lookup(text: string, seen = new Set<string>()): MdxArticle[] {
        const key = mdxKey(text);
        if (seen.has(key) || seen.size >= 12) throw Error('Circular MDX entry redirect');
        const next = new Set(seen); next.add(key);
        return (this.keys.get(key) || []).flatMap(record => {
            const html = this.article(record).replace(/\0+$/g, '').trim();
            if (html.startsWith('@@@LINK=')) return this.lookup(html.slice(8).trim(), next);
            return splitMdxArticle({ word: record.word, html });
        });
    }
    private article(record: KeyRecord): string {
        const length = record.end - record.offset;
        if (length <= 0 || length > MAX_BLOCK) throw Error('Unsupported MDX article size');
        const result = new Uint8Array(length);
        let copied = 0;
        for (let i = 0; i < this.records.length && copied < length; i++) {
            const block = this.records[i];
            if (block.start + block.size <= record.offset || block.start >= record.end) continue;
            let bytes = this.blocks.get(i);
            if (!bytes) {
                bytes = unpack(this.bytes.subarray(block.fileOffset, block.fileOffset + block.compressed), block.size);
                if (this.blocks.size >= 4) this.blocks.delete(this.blocks.keys().next().value as number);
                this.blocks.set(i, bytes);
            }
            const from = Math.max(0, record.offset - block.start), to = Math.min(block.size, record.end - block.start);
            result.set(bytes.subarray(from, to), copied); copied += to - from;
        }
        if (copied !== length) throw Error('Incomplete MDX article');
        return decoder.decode(result);
    }
}

#!/usr/bin/env python3
"""Repack an unencrypted UTF-8 MDX 2.0 without open-learner-dict's Traditional Chinese alternatives.

Writes a NEW file only. Keeps keys, aliases, redirects, Simplified Chinese, English,
HTML formatting and attribution. No OpenCC conversion or lexical rewriting.
"""
import argparse
import hashlib
import json
import re
import shutil
import struct
import tempfile
import zlib
from collections import Counter
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'}
DROP = {'zt', 'od-tc', 'od-tbtn'}
FALLBACK = '<style>.od-tc,.od .zt{display:none}</style>'


class SimplifiedHTML(HTMLParser):
    """Retain original markup verbatim outside explicitly identified alternate-language nodes."""
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.output, self.skipped = [], []
        self.removed, self.features = Counter(), Counter()
        self.text, self.links = [], []

    def handle_starttag(self, tag, attrs):
        if self.skipped:
            if tag not in VOID:
                self.skipped.append(tag)
            return
        attributes = dict(attrs)
        classes = set((attributes.get('class') or '').split())
        matches = classes & DROP
        if matches:
            self.removed.update(matches)
            if tag not in VOID:
                self.skipped.append(tag)
            return
        self.output.append(self.get_starttag_text())
        self.features.update(classes & {'od-s', 'od-ex', 'od-gram', 'od-pos', 'od-sec'})
        if tag == 'a':
            self.links.append(attributes.get('href'))

    def handle_startendtag(self, tag, attrs):
        if self.skipped:
            return
        if set((dict(attrs).get('class') or '').split()) & DROP:
            self.removed.update(set((dict(attrs).get('class') or '').split()) & DROP)
        else:
            self.output.append(self.get_starttag_text())

    def handle_endtag(self, tag):
        if self.skipped:
            if self.skipped[-1] != tag:
                raise ValueError('Unbalanced alternate-language markup: ' + tag)
            self.skipped.pop()
        else:
            self.output.append('</' + tag + '>')

    def keep(self, value, text=False):
        if not self.skipped:
            self.output.append(value)
            if text:
                self.text.append(value)

    def handle_data(self, data):
        self.keep(data, text=True)

    def handle_entityref(self, name):
        self.keep('&' + name + ';', text=True)

    def handle_charref(self, name):
        self.keep('&#' + name + ';', text=True)

    def handle_comment(self, data):
        self.keep('<!--' + data + '-->')

    def handle_decl(self, decl):
        self.keep('<!' + decl + '>')

    def finish(self):
        self.close()
        if self.skipped:
            raise ValueError('Unclosed alternate-language markup')
        return ''.join(self.output)


def simplify(html):
    if html.lstrip().startswith('@@@LINK='):
        return html, Counter()
    parser = SimplifiedHTML()
    parser.feed(html)
    output = parser.finish()
    output = output.replace(FALLBACK, '')
    # Removing the fallback style affects no learning text; exclude it from both audits.
    original = SimplifiedHTML()
    original.feed(html.replace(FALLBACK, ''))
    original.finish()
    audit = SimplifiedHTML()
    audit.feed(output)
    audit.finish()
    if audit.removed or audit.features != original.features or audit.links != original.links or audit.text != original.text:
        raise ValueError('Simplified text, learning structure or links changed')
    return output, parser.removed


def pack(data):
    return struct.pack('<I', 2) + struct.pack('>I', zlib.adler32(data)) + zlib.compress(data, 9)


def unpack(data, size):
    kind, checksum = struct.unpack('<I', data[:4])[0], struct.unpack('>I', data[4:8])[0]
    if kind not in (0, 2):
        raise ValueError('Only raw/zlib MDX blocks supported')
    raw = data[8:] if kind == 0 else zlib.decompress(data[8:])
    if len(raw) != size or zlib.adler32(raw) != checksum:
        raise ValueError('Invalid MDX block')
    return raw


def exact(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError('Truncated MDX')
    return data


class Dictionary:
    def __init__(self, path):
        self.path = Path(path)
        with self.path.open('rb') as f:
            header = exact(f, struct.unpack('>I', exact(f, 4))[0])
            if struct.unpack('<I', exact(f, 4))[0] != zlib.adler32(header):
                raise ValueError('Invalid header checksum')
            self.header = ET.fromstring(header.decode('utf-16-le').rstrip('\0\r\n'))
            if self.header.get('GeneratedByEngineVersion') != '2.0' or self.header.get('Encoding', '').upper() not in ('UTF8', 'UTF-8') or self.header.get('Encrypted', '0') not in ('0', 'No'):
                raise ValueError('Requires unencrypted UTF-8 MDX 2.0')
            numbers = exact(f, 40)
            kb, count, expanded, compressed, key_size = struct.unpack('>5Q', numbers)
            if struct.unpack('>I', exact(f, 4))[0] != zlib.adler32(numbers):
                raise ValueError('Invalid index checksum')
            info = unpack(exact(f, compressed), expanded)
            self.keys, self.key_counts, pos = [], [], 0
            key_start = f.tell()
            for _ in range(kb):
                entries = struct.unpack_from('>Q', info, pos)[0]; pos += 8
                for _ in range(2):
                    length = struct.unpack_from('>H', info, pos)[0]; pos += 2 + length + 1
                cs, ds = struct.unpack_from('>2Q', info, pos); pos += 16
                block, offset = unpack(exact(f, cs), ds), 0
                self.key_counts.append(entries)
                for _ in range(entries):
                    article = struct.unpack_from('>Q', block, offset)[0]; offset += 8
                    end = block.index(0, offset)
                    self.keys.append((block[offset:end], article)); offset = end + 1
                if offset != len(block):
                    raise ValueError('Unexpected key block tail')
            if pos != len(info) or len(self.keys) != count or f.tell() - key_start != key_size:
                raise ValueError('Index size/count mismatch')
            rb, rc, info_size, record_size = struct.unpack('>4Q', exact(f, 32))
            if rc != count or info_size != rb * 16:
                raise ValueError('Invalid record index')
            info = exact(f, info_size)
            self.blocks = [struct.unpack_from('>2Q', info, i) for i in range(0, info_size, 16)]
            self.record_start = f.tell()
            self.raw_size = sum(ds for _, ds in self.blocks)
            if sum(cs for cs, _ in self.blocks) != record_size or self.record_start + record_size != self.path.stat().st_size:
                raise ValueError('Invalid record size')
            self.offsets = sorted({offset for _, offset in self.keys})
            if self.offsets[0] != 0 or self.offsets[-1] >= self.raw_size:
                raise ValueError('Unsupported record offsets')

    def records(self):
        with self.path.open('rb') as f:
            f.seek(self.record_start)
            blocks = iter(self.blocks)
            pending = b''
            ends = self.offsets[1:] + [self.raw_size]
            for offset, end in zip(self.offsets, ends):
                size = end - offset
                while len(pending) < size:
                    cs, ds = next(blocks)
                    pending += unpack(exact(f, cs), ds)
                yield offset, pending[:size]
                pending = pending[size:]
            if pending:
                raise ValueError('Unexpected record tail')


def repack(source, destination):
    source, destination = Path(source), Path(destination)
    if destination.exists() or source.resolve() == destination.resolve():
        raise ValueError('Output must be a NEW file')
    dictionary = Dictionary(source)
    changes, features = Counter(), Counter()
    offsets, expected = {}, {}
    with tempfile.TemporaryDirectory(prefix='hiwords-mdx-repack-') as tmp:
        spool = Path(tmp) / 'records.bin'
        block_sizes, pending, total = [], bytearray(), 0
        with spool.open('wb') as records:
            def flush():
                if pending:
                    compressed = pack(bytes(pending))
                    records.write(compressed)
                    block_sizes.append((len(compressed), len(pending)))
                    pending.clear()
            for i, (old_offset, raw) in enumerate(dictionary.records()):
                html, removed = simplify(raw.decode('utf-8').rstrip('\0'))
                result = html.encode('utf-8') + b'\0'
                if len(result) > 32 * 1024 * 1024:
                    raise ValueError('Article exceeds reader size limit')
                if pending and len(pending) + len(result) > 65536:
                    flush()
                offsets[old_offset] = total
                expected[total] = hashlib.sha256(result).digest()
                pending.extend(result); total += len(result); changes.update(removed)
                features['articles'] += 1
                if i and i % 20000 == 0:
                    print(json.dumps({'processed': i, 'total': len(dictionary.offsets)}), flush=True)
            flush()
        if not changes['zt']:
            raise ValueError('No Traditional Chinese .zt alternatives found; refusing an unrelated repack')
        key_blocks, key_info, key_cursor = [], [], 0
        for count in dictionary.key_counts:
            keys = dictionary.keys[key_cursor:key_cursor + count]; key_cursor += count
            raw = b''.join(struct.pack('>Q', offsets[offset]) + word + b'\0' for word, offset in keys)
            compressed = pack(raw); key_blocks.append(compressed)
            key_info.append(struct.pack('>QH', count, len(keys[0][0])) + keys[0][0] + b'\0' + struct.pack('>H', len(keys[-1][0])) + keys[-1][0] + b'\0' + struct.pack('>2Q', len(compressed), len(raw)))
        raw_info = b''.join(key_info); info = pack(raw_info)
        header = dictionary.header
        header.set('Title', header.get('Title', '') + ' · 简体精简版')
        header.set('Description', header.get('Description', '') + '<br>Local Simplified Chinese edition for HiWords: Traditional Chinese alternate text and toggle controls removed; all lookup keys and learning content retained. Original CC BY-SA 4.0 applies.')
        header.set('CreationDate', date.today().isoformat())
        header_bytes = (ET.tostring(header, encoding='unicode') + '\r\n\0').encode('utf-16-le')
        numbers = struct.pack('>5Q', len(key_blocks), len(dictionary.keys), len(raw_info), len(info), sum(map(len, key_blocks)))
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open('xb') as out:
            out.write(struct.pack('>I', len(header_bytes)) + header_bytes + struct.pack('<I', zlib.adler32(header_bytes)))
            out.write(numbers + struct.pack('>I', zlib.adler32(numbers)) + info)
            for block in key_blocks:
                out.write(block)
            out.write(struct.pack('>4Q', len(block_sizes), len(dictionary.keys), len(block_sizes) * 16, spool.stat().st_size))
            out.write(b''.join(struct.pack('>2Q', cs, ds) for cs, ds in block_sizes))
            with spool.open('rb') as records:
                shutil.copyfileobj(records, out)
    # Full independent reread: all keys retain order and point at exactly the expected article.
    rebuilt = Dictionary(destination)
    if rebuilt.keys != [(word, offsets[offset]) for word, offset in dictionary.keys]:
        raise ValueError('Rebuilt lookup keys or offsets changed')
    for offset, raw in rebuilt.records():
        if hashlib.sha256(raw).digest() != expected[offset]:
            raise ValueError('Rebuilt article differs from verified simplified content')
    return {'source': str(source), 'output': str(destination), 'lookup_keys': len(rebuilt.keys),
            'verified_articles': features['articles'], 'removed_nodes': dict(changes),
            'source_bytes': source.stat().st_size, 'output_bytes': destination.stat().st_size,
            'source_raw_bytes': dictionary.raw_size, 'output_raw_bytes': rebuilt.raw_size,
            'saved_percent': round(100 * (1 - destination.stat().st_size / source.stat().st_size), 2),
            'sha256': hashlib.sha256(destination.read_bytes()).hexdigest(), 'license': 'CC BY-SA 4.0'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    if args.report.exists():
        raise ValueError('Report must be a new path')
    result = repack(args.source, args.output)
    args.report.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)

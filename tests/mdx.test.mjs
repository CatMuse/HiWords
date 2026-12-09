import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
const bundle = await build({
    stdin: { contents: `export * from './src/dictionary/mdx-reader'; export * from './src/dictionary/mdx-service';`, resolveDir: process.cwd() },
    bundle: true, write: false, platform: 'node', format: 'esm',
    plugins: [{ name: 'obsidian', setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: 'export class Component { registerEvent() {} }' }));
    } }],
});
const { MdxReader, MdxService, dictionaryPath, inDictionaryFolder, mdxSelection, splitMdxArticle } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
function number(value, width = 8, little = false) {
    const b = Buffer.alloc(width);
    if (width === 8) b.writeBigUInt64BE(BigInt(value));
    else if (width === 2) b.writeUInt16BE(value);
    else if (little) b.writeUInt32LE(value);
    else b.writeUInt32BE(value);
    return b;
}
function adler(bytes) {
    let a = 1, b = 0;
    for (const byte of bytes) { a = (a + byte) % 65521; b = (b + a) % 65521; }
    return ((b << 16) | a) >>> 0;
}
const bytes = text => Buffer.from(text);
const packed = (data, type = 2) => Buffer.concat([number(type, 4, true), number(adler(data), 4), type === 2 ? deflateSync(data) : data]);
function mdx(entries = [['word', '<b>词义</b>']], { type = 2, header = '', split = false } = {}) {
    let offset = 0;
    const keys = [], articles = [];
    for (const [word, html] of entries) {
        const article = bytes(html + '\0');
        keys.push(Buffer.concat([number(offset), bytes(word + '\0')])); articles.push(article); offset += article.length;
    }
    const keyData = Buffer.concat(keys), keyBlock = packed(keyData, type);
    const first = bytes(entries[0][0]), last = bytes(entries.at(-1)[0]);
    const infoData = Buffer.concat([number(entries.length), number(first.length, 2), first, bytes('\0'), number(last.length, 2), last, bytes('\0'), number(keyBlock.length), number(keyData.length)]);
    const info = packed(infoData, type);
    const xml = Buffer.from(`<Dictionary GeneratedByEngineVersion="2.0" Encoding="UTF-8" Encrypted="0" Title="Fixture" ${header}/>\0`, 'utf16le');
    const keyHeader = Buffer.concat([number(1), number(entries.length), number(infoData.length), number(info.length), number(keyBlock.length)]);
    const records = Buffer.concat(articles);
    const pieces = split ? [records.subarray(0, 5), records.subarray(5)] : [records];
    const blocks = pieces.map(p => packed(p, type));
    const recordInfo = Buffer.concat(blocks.flatMap((block, i) => [number(block.length), number(pieces[i].length)]));
    return Buffer.concat([number(xml.length, 4), xml, number(adler(xml), 4, true), keyHeader, number(adler(keyHeader), 4), info, keyBlock,
        number(blocks.length), number(entries.length), number(recordInfo.length), number(blocks.reduce((n, b) => n + b.length, 0)), recordInfo, ...blocks]);
}
const buffer = bytes => Uint8Array.from(bytes).buffer;
test('MDX parses zlib and raw blocks, Unicode, duplicate keys and articles spanning blocks', async () => {
    for (const type of [0, 2]) {
        const reader = await MdxReader.open(buffer(mdx([['record', '<p>记录</p>'], ['record', '<p>录制</p>'], ['give up', '<p>放弃</p>']], { type, split: true })));
        assert.equal(reader.entryCount, 3);
        assert.deepEqual(reader.lookup('RECORD').map(e => e.html), ['<p>记录</p>', '<p>录制</p>']);
        assert.equal(reader.lookup('give up')[0].html, '<p>放弃</p>');
        assert.deepEqual(reader.lookup('missing'), []);
    }
});
test('MDX redirects resolve to the actual headword and detect cycles', async () => {
    const reader = await MdxReader.open(buffer(mdx([['went', '@@@LINK=go'], ['go', '<p>去</p>'], ['a', '@@@LINK=b'], ['b', '@@@LINK=a']])));
    assert.equal(reader.lookup('went')[0].word, 'go');
    assert.throws(() => reader.lookup('a'), /Circular/);
});
test('MDX rejects damaged headers, truncated records, unsupported headers and cancelled indexing', async () => {
    const good = mdx();
    const bad = Buffer.from(good); bad[8] ^= 1;
    await assert.rejects(MdxReader.open(buffer(bad)), /header/);
    await assert.rejects(MdxReader.open(buffer(good.subarray(0, good.length - 1))), /Truncated/);
    const encrypted = Buffer.from(good); const p = encrypted.indexOf(Buffer.from('Encrypted="0"', 'utf16le')); encrypted.write('Encrypted="2"', p, 'utf16le');
    const size = encrypted.readUInt32BE(0); encrypted.writeUInt32LE(adler(encrypted.subarray(4, 4 + size)), 4 + size);
    await assert.rejects(MdxReader.open(buffer(encrypted)), /Encrypted/);
    await assert.rejects(MdxReader.open(buffer(good), () => false), /changed/);
    const corruptRecord = Buffer.from(good); corruptRecord[corruptRecord.length - 1] ^= 1;
    const parsed = await MdxReader.open(buffer(corruptRecord));
    assert.throws(() => parsed.lookup('word'));
});
test('dictionary paths stay inside visible vault directories and phrase selection is supported', () => {
    assert.equal(dictionaryPath(' Dictionaries/English/ '), 'Dictionaries/English');
    for (const path of ['../Secrets', '/tmp/dict', 'C:\\dict', '.obsidian', 'Dictionaries/../Other', '']) assert.throws(() => dictionaryPath(path));
    assert.equal(inDictionaryFolder('Dictionaries/a/test.mdx', 'Dictionaries'), true);
    assert.equal(inDictionaryFolder('Dictionaries-other/test.mdx', 'Dictionaries'), false);
    assert.equal(mdxSelection('“give up,”'), 'give up');
    assert.equal(mdxSelection('你好'), '你好');
    assert.equal(mdxSelection('word\nother'), null);
});
function fixture() {
    const config = { mdxFolder: 'Dictionaries', mdxPath: 'Dictionaries/a/test.mdx' };
    let reads = 0, content = mdx(), mtime = 1;
    const adapter = {
        stat: async p => p.endsWith('.css') ? { type: 'file', size: 20, mtime } : { type: 'file', size: content.length, mtime },
        readBinary: async () => { reads++; return buffer(content); },
        read: async () => '.entry{color:red}',
        list: async p => p === 'Dictionaries' ? { files: [], folders: ['Dictionaries/a', 'Dictionaries/../bad'] }
            : { files: ['Dictionaries/a/test.mdx', 'Dictionaries/a/test.css', '/outside.css'], folders: [] },
    };
    const service = new MdxService({ vault: { adapter } }, () => config);
    return { config, adapter, service, reads: () => reads, modify: () => { mtime++; content = mdx([['new', '<b>新</b>']]); } };
}
test('MDX service scans recursively, shares concurrent lazy index loads and detects file changes', async () => {
    const f = fixture(); assert.equal(f.reads(), 0);
    assert.deepEqual(await f.service.scan('Dictionaries'), ['Dictionaries/a/test.mdx']);
    await Promise.all([f.service.lookup('word'), f.service.lookup('word')]); assert.equal(f.reads(), 1);
    const found = await f.service.lookup('word'); assert.equal(f.reads(), 1); assert.match(found.css, /color:red/);
    f.modify(); assert.equal((await f.service.lookup('new')).articles[0].word, 'new'); assert.equal(f.reads(), 2);
    f.service.invalidate(); await f.service.lookup('new'); assert.equal(f.reads(), 3);
    f.config.mdxPath = '../outside.mdx'; await assert.rejects(f.service.lookup('word'), /directory/);
});
test('invalidated reads cannot populate the MDX cache or return stale articles', async () => {
    const f = fixture(); let release;
    f.adapter.readBinary = () => new Promise(resolve => { release = resolve; });
    const pending = f.service.lookup('word');
    await new Promise(resolve => setImmediate(resolve));
    f.service.invalidate(); release(buffer(mdx()));
    await assert.rejects(pending, /changed/);
});
// Optional real dictionary check: no private vault data or large assets enter the repository.
test('real MDX sample supports headwords, inflections and phrases', { skip: !process.env.HIWORDS_MDX_SAMPLE }, async () => {
    const reader = await MdxReader.open(buffer(await readFile(process.env.HIWORDS_MDX_SAMPLE)));
    assert.equal(reader.entryCount, 221677);
    assert.match(reader.lookup('record')[0].html, /记录/);
    assert.ok(reader.lookup('went').length);
    assert.ok(reader.lookup('give up').length);
    assert.ok(reader.lookup('gave up').length);
});

test('combined Open Learner entries remain distinct selectable candidates', async () => {
    const html = '<div class="od-entry"><section data-id="core:1" data-layer="core" class="od-sec"><h2>abandoned</h2></section><section data-id="gloss:2" data-layer="gloss" class="od-sec"><p>second</p></section></div>';
    const reader = await MdxReader.open(buffer(mdx([['abandoned', html]])));
    const results = reader.lookup('abandoned');
    assert.equal(results.length, 2);
    assert.match(results[0].html, /core:1/); assert.doesNotMatch(results[0].html, /gloss:2/);
    assert.match(results[1].html, /gloss:2/); assert.doesNotMatch(results[1].html, /core:1/);
    assert.notEqual(results[0].label, results[1].label);
    assert.equal(splitMdxArticle({word:'unknown',html:'<section>A</section><section>B</section>'}).length,1);
});

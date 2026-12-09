import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({ entryPoints: ['src/editor/card-list.ts'], bundle: true, write: false, format: 'esm' });
const { editorCardPage } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const cards = Array.from({ length: 950 }, (_, index) => ({ id: String(index), title: `word${String(index).padStart(4, '0')}`, aliases: [`alias${index}`] })).reverse();

test('opening a card beyond the first batch reveals its alphabetically sorted page without changing stored order', () => {
    const before = structuredClone(cards);
    const page = editorCardPage(cards, '', '920', 0, true);
    assert.equal(page.page, 2);
    assert.equal(page.pageCount, 3);
    assert.equal(page.cards.length, 150);
    assert.ok(page.cards.some(card => card.id === '920'));
    assert.equal(page.cards[0].id, '800');
    assert.deepEqual(cards, before);
});

test('paging reaches all cards and clamps after filtering or deletion', () => {
    const pages = [0, 1, 2].flatMap(page => editorCardPage(cards, '', null, page).cards);
    assert.equal(new Set(pages.map(card => card.id)).size, 950);
    const filtered = editorCardPage(cards, 'ALIAS920', '920', 2);
    assert.equal(filtered.page, 0);
    assert.deepEqual(filtered.cards.map(card => card.id), ['920']);
    const empty = editorCardPage([], '', null, 2);
    assert.equal(empty.page, 0);
    assert.equal(empty.total, 0);
});

test('ordinary paging preserves the requested page while an explicit reveal locates the selected card', () => {
    assert.equal(editorCardPage(cards, '', '920', 0).page, 0);
    assert.equal(editorCardPage(cards, '', '920', 0, true).page, 2);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
const bundle = await build({
    stdin: { contents: `export {HiWordsFileView} from './src/ui/hiwords-file-view'; export {createEmptyWordCard, createEmptyHiWordsPack} from './src/editor/hiwords-document'; export {notices} from 'obsidian';`, resolveDir: process.cwd() },
    bundle: true, write: false, format: 'esm', platform: 'node', define: { window: 'globalThis' },
    plugins: [{ name: 'obsidian', setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
            export class Component {} export class TextFileView {} export class Modal { constructor() { this.contentEl=globalThis.__qaDocument.createElement('div'); } setTitle() {} open() { globalThis.__qaModal=this; } close() { this.closed=true; } } export class Menu {}
            export class TFile {} export class MarkdownView {} export class WorkspaceLeaf {} export class App {}
            export class Setting {} export class SettingGroup {} export class SecretComponent {}
            export const notices = []; export class Notice { constructor(text) { notices.push(text); } }
            export const normalizePath = p => p; export const getLanguage = () => 'en'; export const setIcon = () => {};
            export const requestUrl = () => { throw Error('Unexpected network'); };
        ` }));
    } }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
function fixture() {
    const card = api.createEmptyWordCard(); card.title = 'walk'; card.data.meanings[0].translation = '走';
    const pack = api.createEmptyHiWordsPack('Words'); pack.cards = [card];
    const view = Object.create(api.HiWordsFileView.prototype);
    view.document = { kind: 'hiwords', pack };
    view.aiDraft = { cardId: card.id, original: JSON.stringify(card), card: structuredClone(card) };
    view.aiDraft.card.data.examples = [{ id: 'ai-example', text: 'AI example.' }];
    let changes = 0;
    view.markChanged = () => changes++;
    for (const method of ['renderCardList', 'renderCardInspector', 'renderCardPreview', 'renderValidation']) view[method] = () => {};
    return { view, card, pack, changes: () => changes };
}
test('applying an old AI draft cannot overwrite a subsequently saved note or reading example', () => {
    const f = fixture();
    f.card.note = { text: 'Saved while draft was open' };
    f.card.data.examples = [{ id: 'reading', text: 'Actual reading sentence.' }];
    f.view.applyAIDraft(f.card);
    assert.equal(f.pack.cards[0].note.text, 'Saved while draft was open');
    assert.equal(f.pack.cards[0].data.examples[0].id, 'reading');
    assert.ok(f.view.aiDraft); assert.equal(f.changes(), 0); assert.match(api.notices.at(-1), /card changed/);
});
test('an unchanged card can apply its reviewed AI draft', () => {
    const f = fixture(); f.view.applyAIDraft(f.card);
    assert.equal(f.pack.cards[0].data.examples[0].id, 'ai-example');
    assert.equal(f.view.aiDraft, null); assert.equal(f.changes(), 1);
});

test('AI review completes navigation only after an approved successful apply',()=>{
 const {document}=parseHTML('<html><body></body></html>');globalThis.__qaDocument=document;
 const proto=Object.getPrototypeOf(document.createElement('div'));proto.createEl=function(tag,options={}){const el=document.createElement(tag);if(options.text)el.textContent=options.text;this.append(el);return el;};
 const f=fixture();let navigated=0;f.view.app={};f.view.reviewAIDraft(f.card,()=>navigated++);
 assert.equal(navigated,0);const modal=globalThis.__qaModal;modal.contentEl.querySelector('button').onclick();assert.equal(navigated,0);assert.ok(f.view.aiDraft);
 f.view.reviewAIDraft(f.card,()=>navigated++);globalThis.__qaModal.contentEl.querySelectorAll('button')[1].onclick();assert.equal(navigated,1);assert.equal(f.view.aiDraft,null);
 delete proto.createEl;delete globalThis.__qaDocument;delete globalThis.__qaModal;
});
test('failed editor mutations restore the complete pre-existing unsaved draft',async()=>{
 const f=fixture();f.card.note={text:'unsaved personal edit'};f.view.document.original='original bytes';f.view.save=async()=>{throw Error('disk full')};f.view.render=()=>{};
 await assert.rejects(f.view.mutateHiWordsCard(f.card.id,c=>{c.note.text='changed';c.readingRecords=[{id:'r',text:'reading'}]}),/disk full/);
 assert.equal(f.view.document.pack.cards[0].note.text,'unsaved personal edit');assert.equal(f.view.document.pack.cards[0].readingRecords,undefined);assert.equal(f.view.document.original,'original bytes');assert.equal(f.view.documentDirty,true);
});

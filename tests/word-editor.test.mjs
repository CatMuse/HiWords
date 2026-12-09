import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const bundle = await build({
    stdin: { contents: `export * from './src/ui/hiwords-card-editor'; export * from './src/editor/hiwords-document'; export * from './src/lexical/field-catalog'; export * from './src/ui/lexical-editor/field-settings';`, resolveDir: process.cwd() },
    bundle: true, write: false, format: 'esm', platform: 'node', define: { window: 'globalThis' },
    plugins: [{ name: 'obsidian', setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `export const getLanguage = () => 'en'; export const normalizePath = p => p; export const setIcon = () => {};` }));
    } }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
class Element {
    children = []; dataset = {}; attr = {}; open = false;
    constructor(tag = 'div', opts = {}) { this.tag = tag; this.cls = opts.cls || ''; this.text = opts.text || ''; Object.assign(this.attr, opts.attr); }
    get textContent() { return this.text; }
    set textContent(value) { this.text = value; }
    empty() { this.children = []; }
    createEl(tag, opts) { const el = new Element(tag, opts); this.children.push(el); el.parent = this; return el; }
    createDiv(opts) { return this.createEl('div', opts); }
    createSpan(opts) { return this.createEl('span', opts); }
    addClass(cls) { this.cls += ' ' + cls; }
    hasClass(cls) { return this.cls.split(' ').includes(cls); }
    toggleClass(cls, on) { this.cls = this.cls.split(' ').filter(c => c !== cls).join(' ') + (on ? ' ' + cls : ''); }
    setText(text) { this.text = text; }
    setAttribute(key, value) { this.attr[key] = value; }
    addEventListener() {}
    querySelector() { return undefined; }
    querySelectorAll() { return []; }
    all() { return [this, ...this.children.flatMap(el => el.all())]; }
    findLabel(label) { return this.all().find(el => el.tag === 'label' && el.children.some(c => c.text === label)); }
}
const callbacks = { onChange() {}, onStructureChange() {}, onWordChange() {}, onDelete() {} };
function fixture() {
    const pack = api.createEmptyHiWordsPack('Words'); const card = api.createEmptyWordCard();
    card.title = 'public'; card.data.meanings[0].translation = '公众'; pack.cards.push(card);
    return { pack, card };
}
function control(root, label, tag = 'input') {
    const field = root.findLabel(label);
    assert.ok(field, `Missing field: ${label}`);
    const input = field.all().find(el => el.tag === tag);
    assert.ok(input, `Missing ${tag} for ${label}`);
    return input;
}
function edit(root, label, value, tag = 'input') {
    const input = control(root, label, tag); input.value = value; input.oninput();
}
test('word editor exposes the new lexical sections and custom fields directly', () => {
    const modules = api.getHiWordsEditorModules('language.word', [{ id: 'extra', label: 'Extra', type: 'text' }]);
    assert.deepEqual(modules.map(m => m.id), ['word', 'pronunciation', 'meanings', 'examples', 'forms', 'phrases', 'usage', 'related', 'classification', 'personal', 'images', 'field:extra']);
    const covered = new Set(api.LEXICAL_FIELDS.map(f => f.id));
    for (const key of ['language','translationLanguage','itemType','phonetics','meanings','examples','forms','derivedWords','relations','sources','frequency']) assert.ok(covered.has(key));
    assert.ok(api.getHiWordsEditorModules('knowledge.person').some(m => m.id === 'timeline'));
});
test('opening all lexical sections preserves data and does not render the retired advanced-field form', () => {
    const { pack, card } = fixture();
    card.data.forms = [{ text: 'publics', types: ['plural'] }];
    card.data.frequency = { source: 'dictionary', rank: 23, zipf: 4.1 };
    card.data.identity = { dictionaryId: 'd', entryId: 'e' };
    card.data.sources = [{ id: 'd', type: 'dictionary', name: 'Learner dictionary' }];
    card.note = { text: 'Personal' };
    const before = JSON.stringify(pack), nodes = [];
    for (const module of api.getHiWordsEditorModules('language.word')) {
        const root = new Element(); api.renderHiWordsCardEditor(root, pack, card, callbacks, module.id); nodes.push(...root.all());
    }
    assert.equal(JSON.stringify(pack), before);
    assert.equal(nodes.some(el => el.text === 'Frequency source'), false);
    assert.ok(nodes.some(el => el.text === '#23'));
    assert.ok(nodes.some(el => el.text === 'My note'));
    assert.equal(nodes.some(el => /Advanced and existing fields/.test(el.text)), false);
});
test('meaning edits clear attribution and deleting a meaning removes only its links', () => {
    const { pack, card } = fixture(); const id = card.data.meanings[0].id;
    card.data.meanings[0].sourceIds = ['dict']; card.data.meanings[0].partsOfSpeech = ['noun','adjective'];
    card.data.meanings.push({ id: 'second', partsOfSpeech: ['verb'], translation: 'Publish' });
    card.data.examples = [{ id: 'e', text: 'Public example.', meaningId: id }];
    card.data.relations = [{ type: 'synonym', target: 'open', meaningId: id }];
    card.note = { text: 'Keep my note' };
    const root = new Element(); api.renderHiWordsCardEditor(root, pack, card, callbacks, 'meanings');
    assert.deepEqual(card.data.meanings[0].partsOfSpeech, ['noun','adjective']);
    edit(root, 'Translation', '大众', 'textarea');
    assert.equal(card.data.meanings[0].sourceIds, undefined);
    root.all().find(el => el.tag === 'button' && el.text === 'Remove entry').onclick();
    assert.equal(card.data.meanings.length, 1); assert.equal(card.data.examples[0].meaningId, undefined);
    assert.equal(card.data.relations[0].meaningId, undefined); assert.equal(card.note.text, 'Keep my note');
});
test('phrase examples remain independent of general examples and edits persist their sense association', () => {
    const { pack, card } = fixture();
    card.data.examples = [{ id: 'e', text: 'General example.' }];
    card.data.phrases = [{ id: 'p', type: 'collocation', text: 'public service' }];
    const root = new Element(); api.renderHiWordsCardEditor(root, pack, card, callbacks, 'phrases');
    assert.equal(root.all().some(el => el.value === 'General example.'), false);
    const examples = root.all().find(el => el.tag === 'h3' && el.text === 'Examples').parent;
    examples.children.find(el => el.tag === 'button' && el.text === 'Add').onclick();
    assert.equal(card.data.phrases[0].examples.length, 1); assert.equal(card.data.examples.length, 1);
    api.renderHiWordsCardEditor(root, pack, card, callbacks, 'phrases');
    edit(root, 'Example', 'Public service matters.', 'textarea');
    const select = control(root, 'Related meaning', 'select'); select.value = card.data.meanings[0].id; select.onchange();
    const saved = api.parseHiWordsEditorDocument(api.serializeHiWordsPack(pack));
    assert.equal(saved.kind, 'hiwords');
    assert.equal(saved.pack.cards[0].data.phrases[0].examples[0].meaningId, card.data.meanings[0].id);
    assert.equal(saved.pack.cards[0].data.examples[0].text, 'General example.');
});
test('simplified editor keeps frequency read-only and notes separate from shared usage', () => {
    const { pack, card } = fixture(); const root = new Element();
    card.data.frequency = { source: 'dictionary', rank: 23, level: 4, zipf: 4.2 };
    api.renderHiWordsCardEditor(root, pack, card, callbacks, 'classification');
    edit(root, 'Topic', 'Society');
    assert.equal(root.findLabel('Rank'), undefined); assert.equal(root.findLabel('Zipf frequency'), undefined);
    assert.deepEqual(card.data.frequency, { source: 'dictionary', rank: 23, level: 4, zipf: 4.2 });
    api.renderHiWordsCardEditor(root, pack, card, callbacks, 'pronunciation');
    edit(root, 'US pronunciation', 'test'); assert.equal(card.data.phonetics.us, 'test');
    assert.equal(root.findLabel('Stress by syllable'), undefined);
    api.renderHiWordsCardEditor(root, pack, card, callbacks, 'personal'); edit(root, 'My note', 'My explanation', 'textarea');
    api.renderHiWordsCardEditor(root, pack, card, callbacks, 'usage'); edit(root, 'Usage tip', 'General usage', 'textarea');
    assert.equal(card.note.text, 'My explanation'); assert.equal(card.data.tip, 'General usage');
    const removed = ['standardForm','phraseType','syllables','stress','morphology','memory','usage','identity'];
    assert.equal(api.LEXICAL_FIELDS.some(f => removed.includes(f.id)), false);
});
test('field policy controls editor visibility without deleting values and keeps AI exclusions explicit', () => {
    const { pack, card } = fixture(); pack.lexicalFields = { forms: { editorVisible: false, visible: false }, examples: { aiAllowed: false } };
    card.data.forms = [{ text: 'publics', types: ['plural'] }];
    const modules = api.getHiWordsEditorModules('language.word', [], pack.lexicalFields);
    assert.equal(modules.some(m => m.id === 'forms'), false); assert.equal(card.data.forms[0].text, 'publics');
    const root = new Element(); api.renderLexicalFieldSettings(root, pack.lexicalFields);
    const editorSwitch = root.all().find(el => el.attr['aria-label'] === 'Word forms · Show in editor');
    editorSwitch.checked = true; editorSwitch.onchange(); assert.equal(pack.lexicalFields.forms.editorVisible, true);
    assert.equal(root.all().some(el => el.attr['aria-label'] === 'Frequency · Allow AI'), false);
    assert.ok(root.all().find(el => el.attr['aria-label'] === 'Meanings · Show in editor').disabled);
    const saved = api.parseHiWordsEditorDocument(api.serializeHiWordsPack(pack)); assert.equal(saved.kind, 'hiwords');
    assert.equal(saved.pack.lexicalFields.examples.aiAllowed, false);
});

test('saving uses the simplified contract while retaining dictionary identity and personal records', () => {
    const { pack, card } = fixture();
    const retired = { standardForm: 'public', phraseType: 'noun phrase', syllables: 'pub.lic', stress: [1,0], morphology: { explanation: 'root' }, memory: [{ type: 'note', text: 'memo' }], usage: { notes: ['old'] } };
    Object.assign(card.data, retired);
    card.data.identity = { dictionaryId: 'dictionary', entryId: 'public' };
    card.note = { text: 'Personal note' };
    card.readingRecords = [{ id: 'r', text: 'Open to the public.', selectedText: 'public', source: 'Reading.md', createdAt: '2026-12-03T00:00:00Z' }];
    const saved = JSON.parse(api.serializeHiWordsPack(pack)).cards[0];
    for (const key of Object.keys(retired)) assert.equal(key in saved.data, false, key);
    assert.deepEqual(saved.data.identity, card.data.identity);
    assert.deepEqual(saved.note, card.note); assert.deepEqual(saved.readingRecords, card.readingRecords);
});

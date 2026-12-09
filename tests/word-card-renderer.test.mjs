import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
    stdin: { contents: `export {renderWordCard} from './src/ui/word-card-renderer'; export {frequencyLevel} from './src/ui/word-card-metadata'; export {createEmptyWordCard} from './src/editor/hiwords-document';`, resolveDir: process.cwd() },
    bundle: true, write: false, format: 'esm', platform: 'node', define: { window: 'globalThis' },
    plugins: [{ name: 'obsidian', setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `export const getLanguage = () => 'zh'; export const normalizePath = p => p;` }));
    } }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
class Element {
    children = []; dataset = {}; events = {}; open = false;
    constructor(tag = 'div', options = {}) { this.tag = tag; this.text = options.text || ''; this.cls = options.cls || ''; this.attr = options.attr || {}; }
    empty() { this.children = []; }
    createEl(tag, options) { const child = new Element(tag, options); this.children.push(child); return child; }
    createDiv(options) { return this.createEl('div', options); }
    createSpan(options) { return this.createEl('span', options); }
    addEventListener(name, callback) { this.events[name] = callback; }
    all() { return [this, ...this.children.flatMap(child => child.all())]; }
    texts() { return this.all().map(child => child.text).filter(Boolean).join('\n'); }
}
function fixture() {
    const card = api.createEmptyWordCard(); card.title = 'commit';
    card.data.meanings = Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, partsOfSpeech: ['verb'], translation: `释义${i}` }));
    card.data.forms = [{ text: 'committed', types: ['past', 'pastParticiple'] }];
    card.data.sources = [{ id: 'dict', type: 'dictionary', name: 'ECDICT', version: 'long-commit-hash', license: 'MIT' }];
    card.fieldValues = { exam_tags: ['高考', '四级'], frq_rank: 1394, bnc_rank: 1393, source_phonetic: 'original-phonetic' };
    return { word: card.title, card, cardKind: 'language.word', cardFields: [
        { id: 'exam_tags', label: '考纲标签', type: 'list', previewByDefault: true },
        { id: 'frq_rank', label: '词频排名', type: 'number' },
        { id: 'bnc_rank', label: 'BNC 词频排名', type: 'number' },
        { id: 'source_phonetic', label: '原始音标', type: 'text' },
    ] };
}
test('default word hover stays concise even when imported fields request preview', () => {
    const root = new Element(); const def = fixture(); const original = JSON.stringify(def);
    api.renderWordCard(root, def, { mode: 'popover' });
    assert.match(root.texts(), /释义0/); assert.doesNotMatch(root.texts(), /释义3|考纲标签|ECDICT|1394/);
    assert.match(root.texts(), /更多释义/); assert.equal(JSON.stringify(def), original);
});
test('sidebar keeps meanings, frequency and forms visible while deferring extra fields', () => {
    const root = new Element(); api.renderWordCard(root, fixture(), { mode: 'sidebar' });
    assert.match(root.texts(), /释义4/); assert.match(root.texts(), /过去式/);
    assert.doesNotMatch(root.texts(), /ECDICT|考纲标签/);
    const disclosure = root.all().find(el => el.tag === 'details'); assert.ok(disclosure);
    disclosure.open = true; disclosure.events.toggle();
    assert.doesNotMatch(root.texts(), /ECDICT|long-commit-hash|BNC|1393|原始音标|original-phonetic/);
    assert.match(root.texts(), /1394/); assert.match(root.texts(), /高考/); assert.match(root.texts(), /过去式 \/ 过去分词/);
    assert.equal(root.all().filter(el => el.cls === 'hi-words-exam-tag').length, 2);
    assert.equal(root.all().some(el => el.tag === 'li'), false);
    const segments = root.all().filter(el => el.cls.includes('hi-words-frequency-segment'));
    assert.equal(segments.length, 5); assert.equal(segments.filter(el => el.cls.includes('is-filled')).length, 4);
    const count = disclosure.all().length; disclosure.events.toggle(); assert.equal(disclosure.all().length, count);
});
test('hidden fields are honored, removed metadata stays out of reading, editor shows complete content', () => {
    const root = new Element(); const def = fixture();
    api.renderWordCard(root, def, { mode: 'popover', display: { previewSections: ['definitions', 'sources'], hiddenSections: ['sources'] } });
    assert.doesNotMatch(root.texts(), /ECDICT/);
    api.renderWordCard(root, def, { mode: 'popover', display: { previewSections: ['definitions', 'sources'] } });
    assert.doesNotMatch(root.texts(), /ECDICT/);
    api.renderWordCard(root, def, { mode: 'editor' });
    assert.match(root.texts(), /ECDICT/); assert.match(root.texts(), /释义4/); assert.match(root.texts(), /高考/);
    assert.equal(root.all().some(el => el.tag === 'details'), false);
});


test('native frequency replaces legacy ranks with one meter and reading never mutates the saved fields', () => {
    const def = fixture(); def.card.data.frequency = { source: 'ecdict.frq', rank: 800, level: 5 };
    const original = JSON.stringify(def); const root = new Element();
    api.renderWordCard(root, def, { mode: 'sidebar' });
    const disclosure = root.all().find(el => el.tag === 'details'); disclosure.open = true; disclosure.events.toggle();
    assert.equal(root.all().filter(el => el.cls === 'hi-words-frequency-meter').length, 1);
    assert.match(root.texts(), /#800/); assert.doesNotMatch(root.texts(), /1394|1393/);
    assert.equal(JSON.stringify(def), original);
    assert.match(root.all().find(el => el.cls === 'hi-words-frequency-meter').attr['aria-label'], /5\/5/);
});
test('ECDICT frequency tiers follow the documented thresholds and missing ranks remain unknown', () => {
    assert.deepEqual([1, 1000, 1001, 3000, 3001, 5000, 5001, 10000, 10001].map(api.frequencyLevel), [5, 5, 4, 4, 3, 3, 2, 2, 1]);
    const root = new Element(); const def = fixture();
    delete def.card.fieldValues.frq_rank; def.card.data.frequency = { source: 'ecdict.frq' };
    api.renderWordCard(root, def, { mode: 'sidebar' });
    const disclosure = root.all().find(el => el.tag === 'details'); disclosure.open = true; disclosure.events.toggle();
    assert.match(root.texts(), /词频未知/);
    assert.equal(root.all().filter(el => el.cls.includes('hi-words-frequency-segment is-filled')).length, 0);
});

test('concise entries show optional classification and usage tips without needing the legacy usage structure', () => {
    const def = fixture(); def.card.data.cefr = 'B2'; def.card.data.topic = 'thinking';
    def.card.data.tip = 'A concise tip'; def.card.data.usageNote = 'A usage caution';
    const root = new Element(); api.renderWordCard(root, def, { mode: 'sidebar' });
    assert.match(root.texts(), /B2/); assert.match(root.texts(), /thinking/);
    assert.match(root.texts(), /A concise tip/); assert.match(root.texts(), /A usage caution/);
    assert.equal(root.all().filter(el => el.cls === 'hi-words-structured-tag').length, 2);
});
test('word preview groups equal parts of speech and omits learning metadata without mutating the card',()=>{
 const def=fixture();def.card.data.cefr='B1';def.card.data.examTags=['cet4'];const original=JSON.stringify(def);const root=new Element();api.renderWordCard(root,def,{mode:'popover'});
 assert.match(root.texts(),/释义0；释义1；释义2/);assert.doesNotMatch(root.texts(),/B1|cet4/);assert.equal(JSON.stringify(def),original);
});

test('full details group linked examples and relations under their meanings exactly once',()=>{
 const def=fixture(),data=def.card.data;
 data.examTags=['zk','cet4'];
 const id=data.meanings[0].id;
 data.examples=[{id:'e1',text:'Linked example',translation:'关联例句',meaningId:id},{id:'e2',text:'General example'}];
 data.relations=[{type:'synonym',target:'Linked synonym',meaningId:id},{type:'antonym',target:'General opposite'}];
 const original=JSON.stringify(def),root=new Element();api.renderWordCard(root,def,{mode:'sidebar'});
 const sense=root.all().find(el=>el.attr['data-meaning-id']===id);
 assert.match(sense.texts(),/Linked example/);assert.match(sense.texts(),/Linked synonym/);
 assert.doesNotMatch(sense.texts(),/General example|General opposite/);
 for(const text of ['Linked example','General example','Linked synonym','General opposite']) assert.equal(root.all().filter(el=>el.text===text).length,1,text);
 assert.match(root.texts(),/中考/);assert.match(root.texts(),/四级/);assert.doesNotMatch(root.texts(),/zk|cet4/);
 assert.equal(JSON.stringify(def),original);
 api.renderWordCard(root,def,{mode:'sidebar',display:{hiddenSections:['examples','relations']}});
 assert.doesNotMatch(root.texts(),/Linked example|General example|Linked synonym|General opposite/);
});

test('rank and Zipf remain real frequency values without inventing a missing star scale',()=>{
 const def=fixture();def.card.data.frequency={source:'open-learner-dict.rank',rank:802,zipf:5.02};
 const root=new Element();api.renderWordCard(root,def,{mode:'sidebar'});
 assert.match(root.texts(),/#802/);assert.match(root.texts(),/Zipf 5.02/);
 assert.doesNotMatch(root.texts(),/词频未知/);
 assert.equal(root.all().some(el=>el.cls.includes('hi-words-frequency-segment')),false);
});

test('sense pronunciations appear once beside the word and are keyboard-operable audio buttons',()=>{
 const def=fixture();delete def.card.data.phonetics;
 def.card.data.meanings=[
  {id:'v1',partsOfSpeech:['verb'],translation:'使用',phonetics:{us:'ju:z',uk:'ju:z'}},
  {id:'v2',partsOfSpeech:['verb'],translation:'耗费',phonetics:{us:'ju:z',uk:'ju:z'}},
  {id:'n1',partsOfSpeech:['noun'],translation:'用途',phonetics:{us:'ju:s',uk:'ju:s'}},
 ];
 const before=JSON.stringify(def),root=new Element(),heading=new Element(),calls=[];
 api.renderWordCard(root,def,{mode:'sidebar',pronunciationTarget:heading,onPronunciationClick:v=>calls.push(v)});
 const buttons=heading.all().filter(e=>e.tag==='button');assert.equal(buttons.length,2);
 assert.match(heading.texts(),/v. US/);assert.match(heading.texts(),/n. US/);
 assert.equal(heading.all().filter(e=>e.text==='/ju:z/').length,1);
 assert.doesNotMatch(root.texts(),/ju:z|ju:s/);
 buttons[0].events.click({preventDefault(){},stopPropagation(){}});assert.deepEqual(calls,['us']);
 assert.equal(JSON.stringify(def),before);
 def.lexicalFields={phonetics:{visible:false}};
 api.renderWordCard(root,def,{mode:'sidebar'});assert.doesNotMatch(root.texts(),/ju:z|ju:s/);
});

test('usage fields retain separate canonical headings and do not render empty or misleading sections',()=>{
 const def=fixture(),root=new Element();def.card.data.usageNote='Regional difference';delete def.card.data.tip;
 api.renderWordCard(root,def,{mode:'sidebar'});
 assert.match(root.texts(),/用法说明/);assert.doesNotMatch(root.texts(),/用法提示/);
 assert.equal(root.all().filter(el=>el.text==='Regional difference').length,1);
 def.card.data.tip='Practical tip';api.renderWordCard(root,def,{mode:'sidebar'});
 for(const heading of ['用法提示','用法说明'])assert.equal(root.all().filter(el=>el.text===heading).length,1);
 def.lexicalFields={usageNote:{visible:false}};api.renderWordCard(root,def,{mode:'sidebar'});
 assert.doesNotMatch(root.texts(),/用法说明|Regional difference/);assert.match(root.texts(),/用法提示/);
});

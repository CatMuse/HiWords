import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseHTML} from 'linkedom';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
const b=await build({stdin:{contents:`export * from './src/lexical/bookmarks';export {mdxPreview} from './src/ui/mdx-preview';export {VocabularyManager} from './src/core/vocabulary-manager';export {applyLexicalDraft} from './src/lexical/apply-draft';export {openReadingSource} from './src/services/reading-source';export {TFile} from 'obsidian';export {mdxLexical} from './src/dictionary/mdx-lexical';export {openLearnerEntry} from './src/dictionary/open-learner-entry';export {isHiWordsPack,validateHiWordsPack} from './src/schema/hiwords';export {lexicalContentOf} from './src/lexical/types';export {FavoritesService,favoriteCardId} from './src/services/favorites-service';export {MdxReader} from './src/dictionary/mdx-reader';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'obsidian',setup(p){p.onResolve({filter:/^obsidian$/},()=>({path:'obsidian',namespace:'mock'}));p.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export class TFile {} export class MarkdownView {} export class Notice {} export const normalizePath = p=>p; export const getLanguage=()=>"en";' }));}}]});
const a=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const {document}=parseHTML('<html><body></body></html>');globalThis.window={crypto:globalThis.crypto};
const pack=()=>({schema:'hiwords',schemaVersion:3,id:'book',title:'Favorites',cardKind:'language.word',cardKindVersion:1,purpose:'favorites',dictionary:{id:'open-learner-dict',name:'open-learner-dict'},cards:[]});
const row={id:'w1',word:'record',layer:'core',stress:[1,0],exam_tags:['cet4'],inflections:{plural:'records',third_person:'records',past:'recorded',past_participle:'recorded'},senses:[{sense_id:'w1.1',pos:'n.',zh:'记录',ipa_us:'noun-ipa',grammar_tag:'C',register:['formal','domain:法律'],examples:[{en:'Keep a record.',zh:'保留记录。'}]},{sense_id:'w1.2',pos:'v.',zh:'记录',ipa_us:'verb-ipa'}]};
const addCard=(p,e)=>{const c={id:a.favoriteCardId(e),title:e.text,data:a.lexicalContentOf(e)};p.cards.push(c);return c;};
test('unified content preserves sense pronunciation, grammar, domains, forms and stable identities through save',()=>{
 const entry=a.openLearnerEntry(row);const p=pack();addCard(p,entry);
 const saved=JSON.parse(JSON.stringify(p));assert.ok(a.isHiWordsPack(saved));assert.deepEqual(a.validateHiWordsPack(saved),[]);
 assert.equal(saved.cards[0].data.meanings[1].phonetics.us,'verb-ipa');assert.deepEqual(saved.cards[0].data.meanings[0].domains,['法律']);assert.equal(saved.cards[0].data.examples[0].meaningId,'w1.1');assert.deepEqual(saved.cards[0].data.forms[0].types,['plural','thirdPersonSingular']);assert.deepEqual(a.lexicalContentOf(entry).identity,entry.identity);
});
test('invalid metadata and malformed reading records are rejected',()=>{const p=pack();addCard(p,a.openLearnerEntry(row));p.cards[0].readingRecords=[{text:'missing identity'}];assert.equal(a.isHiWordsPack(p),false);delete p.cards[0].readingRecords;p.purpose='oops';assert.equal(a.isHiWordsPack(p),false);});
test('MDX adapter preserves all senses and group-level pronunciation rather than card preview limit',()=>{
 const html=`<section class="od-sec" data-id="w1" data-layer="core"><h2 class="od-hw">record</h2><div class="od-pg"><span class="od-pos">n.</span><span class="od-pipa"><span class="od-ip"><span class="od-ac">US</span><span class="od-ph">/noun/</span></span></span><ol>${[1,2,3,4].map(i=>`<li class="od-s"><div class="od-zh"><span class="od-gram">[C]</span><span class="zs">记录${i}</span><span class="zt">繁体</span></div><div class="od-ex"><div class="od-exe">Example ${i}</div><div class="od-exz">例句${i}</div></div></li>`).join('')}</ol></div><aside class="od-usage-note"><strong class="od-usage-title">易错提醒</strong>Keep consistent.</aside></section>`;
 const entry=a.mdxLexical(document,{word:'record',html});assert.equal(entry.meanings.length,4);assert.equal(entry.examples.length,4);assert.equal(entry.meanings[0].translation,'记录1');assert.equal(entry.meanings[0].phonetics.us,'noun');assert.equal(entry.usageNote,'Keep consistent.');
});
test('inflection stubs and unknown dictionaries are not falsely treated as complete entries',()=>{assert.equal(a.mdxLexical(document,{word:'formats',html:'<section class="od-sec" data-id="x"><ul class="od-infl"><li>format</li></ul></section>'}),null);assert.equal(a.mdxLexical(document,{word:'unknown',html:'<p>Unknown layout</p>'}),null);});
test('actual dictionary conversion covers headwords and all lookup candidates', {skip:!process.env.HIWORDS_MDX_SAMPLE},async()=>{
 const data=await readFile(process.env.HIWORDS_MDX_SAMPLE);const reader=await a.MdxReader.open(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
 for(const word of ['data','record','appeal','give up','software']){const e=a.mdxLexical(document,reader.lookup(word)[0]);assert.ok(e,word);const p=pack();addCard(p,e);assert.ok(a.isHiWordsPack(p),word);assert.deepEqual(a.validateHiWordsPack(p),[],word);}
});

function manager(settings){
 const vm=Object.create(a.VocabularyManager.prototype);
 Object.assign(vm,{definitions:new Map(),favoriteDefinitions:[],memoryOnlyWords:new Map(),wordDefinitionCache:new Map(),allWordsCache:[],bookWordsCache:new Map(),studyItemCache:new Map(),settings,cacheValid:false});
 return vm;
}
function storageFixture({failSettings=false}={}){
 const files=new Map(),snapshots=[];let writes=0;
 const settings={mdxPath:'dict/test.mdx',vocabularyBooks:[],favorites:[],favoritesMigrationVersion:1,studyProgress:{}};
 const vm=manager(settings);
 const plugin={settings,app:{vault:{adapter:{exists:async p=>files.has(p),read:async p=>files.get(p)},create:()=>{throw Error('No file creation allowed')},process:()=>{throw Error('No vocabulary mutation allowed')}}},
 saveSettings:async()=>{writes++;if(failSettings)throw Error('settings failed');snapshots.push(structuredClone(settings))},vocabularyManager:vm,refreshHighlighter:()=>{},mdxService:{lookup:async()=>{throw Error('dictionary unavailable')}}};
 return {plugin,files,vm,service:new a.FavoritesService(plugin),snapshots,writes:()=>writes};
}
test('bookmarks persist references only, serialize concurrent changes and never create a vocabulary file',async()=>{
 const f=storageFixture(),one=a.openLearnerEntry(row),two=a.openLearnerEntry({...row,id:'w2',word:'data',inflections:{}});
 await Promise.all([f.service.save(one),f.service.save(two),f.service.save(one)]);
 assert.equal(f.service.all().length,2);assert.equal(f.writes(),2);assert.equal(f.files.size,0);assert.equal(f.plugin.settings.vocabularyBooks.length,0);
 assert.equal(f.service.all()[0].data,undefined);assert.equal(f.service.all()[0].readingRecords,undefined);assert.equal(f.service.all()[0].note,undefined);
 assert.ok(f.vm.getAllWords().includes('record'));assert.equal(f.vm.getDefinition('records').word,'record');
 const restored=storageFixture();restored.plugin.settings.favorites=structuredClone(f.plugin.settings.favorites);await restored.service.initialize();
 assert.equal(restored.vm.getDefinition('record').bookmarkOnly,true);assert.ok(restored.vm.getAllWords().includes('record'));
 await f.service.remove(one);assert.equal(f.vm.getDefinition('record'),null);assert.equal(f.files.size,0);
});
test('failed persistence rolls back bookmark flags and does not change vocabulary or study records',async()=>{
 const f=storageFixture({failSettings:true}),entry=a.openLearnerEntry(row),before=structuredClone(f.plugin.settings);
 await assert.rejects(f.service.save(entry),/settings failed/);assert.deepEqual(f.plugin.settings,before);assert.equal(f.vm.getDefinition('record'),null);assert.equal(f.files.size,0);
});
test('migration retains every legacy byte and note; removing a star keeps its vocabulary card and progress',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row),p=pack(),card=addCard(p,entry);
 card.note={text:'my note'};card.readingRecords=[{id:'reading',text:'Keep a record.',selectedText:'record',source:'reading.md',createdAt:'now'}];
 const path='dict/test.favorites.hiwords',raw=JSON.stringify(p);f.files.set(path,raw);
 f.plugin.settings.favoritesMigrationVersion=0;f.plugin.settings.vocabularyBooks=[{path,name:'Favorites',enabled:true}];
 f.plugin.settings.studyProgress={'en:word:record':{status:'mastered',updatedAt:'now'}};
 f.vm.definitions.set(path,[{...a.bookmarkDefinition(a.bookmarkOf(entry),entry),source:path,bookmarkOnly:false,card}]);
 await f.service.initialize();assert.equal(f.service.all().length,1);assert.equal(f.files.get(path),raw);assert.equal(f.plugin.settings.vocabularyBooks[0].name,'Saved entries');
 assert.equal(f.vm.getDefinition('record').source,path);assert.equal(f.vm.getDefinition('record').favorite,true);
 await f.service.remove(entry);assert.equal(f.vm.getDefinition('record').favorite,false);assert.equal(f.vm.getDefinition('record').card.note.text,'my note');
 assert.equal(f.vm.getDefinition('record').mastered,true);assert.equal(f.files.get(path),raw);
 await f.service.initialize();assert.equal(f.service.all().length,0);
});
test('bookmark and vocabulary overlap deduplicates without replacing edited vocabulary content',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row),card=addCard(pack(),entry);card.data.meanings[0].translation='User edit';
 const real={...a.bookmarkDefinition(a.bookmarkOf(entry),entry),card,source:'words.hiwords',bookmarkOnly:false};
 f.vm.definitions.set(real.source,[real]);await f.service.save(entry);
 assert.equal(f.vm.getStudyItems().filter(x=>x.word==='record').length,1);assert.equal(f.vm.getDefinition('record').source,'words.hiwords');assert.equal(f.vm.getDefinition('record').card.data.meanings[0].translation,'User edit');
 assert.equal((await f.vm.getWordDefinitionsByBook(a.FAVORITES_SOURCE))[0].source,'words.hiwords');
 await f.service.remove(entry);assert.equal(f.vm.getAllWords().includes('record'),true);assert.equal(f.vm.getDefinition('record').favorite,false);
});

test('form index skips ambiguous lemmas and bookmarks do not override vocabulary content',()=>{
 const vm=Object.create(a.VocabularyManager.prototype);vm.definitions=new Map();vm.memoryOnlyWords=new Map();vm.wordDefinitionCache=new Map();vm.bookWordsCache=new Map();vm.studyItemCache=new Map();vm.settings={vocabularyBooks:[],studyProgress:{}};
 const definition=(word,source,forms,favorite=false)=>({word,source,nodeId:word,studyKey:'en:word:'+word,definition:word,cardKind:'language.word',favorite,card:{id:word,title:word,data:{...a.lexicalContentOf(a.openLearnerEntry({...row,id:word,word})),forms:forms.map(text=>({text,types:['plural']}))}}});
 vm.definitions.set('level.hiwords',[definition('format','level.hiwords',['formats']),definition('axis','level.hiwords',['axes']),definition('axe','level.hiwords',['axes'])]);vm.definitions.set('favorites.hiwords',[definition('format','favorites.hiwords',['formats'],true)]);vm.rebuildCache();
 assert.equal(vm.getDefinition('formats').source,'level.hiwords');assert.equal(vm.getDefinition('axes'),null);assert.equal(vm.getAllWords().filter(w=>w==='format').length,1);
});
test('approved AI fields preserve personal content and clear dangling sense links',()=>{
 const p=pack(),c=addCard(p,a.openLearnerEntry(row));c.note={text:'mine'};c.readingRecords=[{id:'r',text:'Reading',selectedText:'record',source:'x.md',createdAt:'now'}];const d=structuredClone(c);d.data.meanings=[{id:'new',partsOfSpeech:['verb'],translation:'New'}];d.data.examples=[{id:'ex',text:'Example',meaningId:'new'}];d.note.text='must not replace';
 const next=a.applyLexicalDraft(c,d,new Set(['examples']));assert.equal(next.note.text,'mine');assert.equal(next.readingRecords[0].source,'x.md');assert.equal(next.data.meanings[0].id,'w1.1');assert.equal(next.data.examples[0].meaningId,undefined);
});
test('reading source opens Markdown/PDF locally and HTTP externally, rejecting executable URLs',async()=>{
 const opened=[],external=[];globalThis.window.open=(...args)=>external.push(args);const app={workspace:{openLinkText:async(...args)=>opened.push(args),getMostRecentLeaf:()=>undefined}};
 await a.openReadingSource(app,'note.md','Sentence');await a.openReadingSource(app,'paper.pdf#page=3','Sentence');await a.openReadingSource(app,'https://example.org/article');await assert.rejects(a.openReadingSource(app,'javascript:alert(1)'),/cannot/);assert.equal(opened[1][0],'paper.pdf#page=3');assert.equal(external[0][0],'https://example.org/article');
});

test('bookmark changes never enable an unrelated disabled vocabulary book',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row);f.plugin.settings.vocabularyBooks=[{path:'words.hiwords',name:'Words',enabled:false}];
 await f.service.save(entry);await f.service.remove(entry);assert.equal(f.plugin.settings.vocabularyBooks[0].enabled,false);
});
test('a renamed registered favorites file migrates by metadata without rewriting the file',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row),p=pack();addCard(p,entry);
 const path='dict/my-saved-words.hiwords',raw=JSON.stringify(p);f.files.set(path,raw);
 f.plugin.settings.vocabularyBooks=[{path,name:'My collection',enabled:true}];f.plugin.settings.favoritesMigrationVersion=0;
 await f.service.initialize();assert.equal(f.service.all().length,1);assert.equal(f.files.get(path),raw);assert.equal(f.plugin.settings.vocabularyBooks[0].name,'My collection');
});
test('MDX tip and explanatory notes map to separate fields and preserve multiple notes',()=>{
 const html='<section class="od-sec" data-id="usage"><h2 class="od-hw">transport</h2><div class="od-pg"><span class="od-pos">n.</span><li class="od-s"><div class="od-zh">运输</div></li></div><aside class="od-usage-note tip"><strong class="od-usage-title">易错提醒</strong>Practical tip</aside><aside class="od-usage-note"><strong class="od-usage-title">近义词辨析</strong>Regional difference</aside><aside class="od-usage-note"><strong class="od-usage-title">说明</strong>Extra note</aside></section>';
 const entry=a.mdxLexical(document,{word:'transport',html});
 assert.equal(entry.tip,'Practical tip');assert.equal(entry.usageNote,'Regional difference\nExtra note');
});
test('failed removal preserves the bookmark and highlight state until persistence succeeds',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row);await f.service.save(entry);
 const previous=f.plugin.saveSettings;f.plugin.saveSettings=async()=>{throw Error('disk unavailable')};
 await assert.rejects(f.service.remove(entry),/disk unavailable/);
 assert.equal(f.service.all().length,1);assert.equal(f.vm.getDefinition('record').favorite,true);
 f.plugin.saveSettings=previous;await f.service.remove(entry);assert.equal(f.vm.getDefinition('record'),null);
});
test('favorites alone merge into reading words and preserve mastered state without a vocabulary file',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row);f.plugin.settings.studyProgress={'en:word:record':{status:'mastered',updatedAt:'now'}};
 await f.service.save(entry);assert.equal(f.vm.getStudyItems().length,1);assert.equal(f.vm.getDefinition('record').mastered,true);
 const definition=f.vm.getDefinition('record');assert.equal((await f.vm.getWordDefinitionByNodeId(a.FAVORITES_SOURCE,definition.nodeId)).word,'record');
 assert.equal(f.plugin.settings.vocabularyBooks.length,0);
});

test('shared scanners match bookmark inflections after restart without changing stored aliases',async()=>{
 const f=storageFixture(),entry=a.openLearnerEntry(row);await f.service.save(entry);
 const projected=f.vm.getStudyDefinitions().find(d=>d.word==='record');
 assert.ok(projected.aliases.includes('records'));assert.ok(projected.aliases.includes('recorded'));
 assert.ok(f.vm.getStudyDefinitionsForHighlight().find(d=>d.word==='record').aliases.includes('records'));
 assert.equal(f.service.all()[0].aliases,undefined);assert.equal(f.vm.getDefinition('record').aliases,undefined);
 const other=a.openLearnerEntry({...row,id:'w2',word:'other'});await f.service.save(other);
 assert.equal(f.vm.getStudyDefinitions().some(d=>d.aliases.includes('records')),false);
});

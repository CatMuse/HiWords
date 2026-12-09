import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
const b=await build({stdin:{contents:`export * from './src/lexical/field-catalog';export * from './src/editor/word-editor-layout';export {dictText} from './src/dictionary/text';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'obsidian',setup(b){b.onResolve({filter:/^obsidian$/},()=>({path:'obsidian',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`export const getLanguage=()=>globalThis.__fieldNameLanguage || 'en';`}));}}]});
const a=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
test('editor, field manager and reading labels share the canonical field catalog in both languages',()=>{
 const aliases={definition:'meanings',example:'examples',forms:'forms',collocations:'phrases',wordFamily:'derivedWords',relatedWords:'relations',usageTips:'tip',caution:'usageNote',cefr:'cefr',topic:'topic',phonetic:'phonetics',sources:'sources',frequency:'frequency'};
 for(const language of ['en','zh-CN']){
  globalThis.__fieldNameLanguage=language;
  for(const field of a.LEXICAL_FIELDS)assert.equal(a.lexicalFieldLabel(field.id),a.getLexicalFieldLabel(field.id,language));
  for(const [key,id]of Object.entries(aliases))assert.equal(a.dictText(key),a.lexicalFieldLabel(id),`${language}: ${key}`);
  for(const section of a.WORD_EDITOR_SECTIONS.filter(s=>s.fields.length===1))assert.equal(a.wordEditorSectionLabel(section.id),a.lexicalFieldLabel(section.fields[0]));
 }
 globalThis.__fieldNameLanguage='en';
 assert.equal(a.lexicalFieldLabel('usageNote'),'Usage notes');assert.equal(a.lexicalFieldLabel('cefr'),'CEFR level');
 assert.equal(a.LEXICAL_FIELDS.length,17);assert.equal(new Set(a.LEXICAL_FIELDS.map(f=>f.id)).size,17);
});

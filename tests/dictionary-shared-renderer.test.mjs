import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {parseHTML} from 'linkedom';
const b=await build({stdin:{contents:`export {DictionaryDetailTab} from './src/ui/dictionary-detail-tab';export {renderWordCard} from './src/ui/word-card-renderer';export {mdxLexical} from './src/dictionary/mdx-lexical';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'boundaries',setup(b){
 b.onResolve({filter:/^obsidian$/},()=>({path:'obsidian',namespace:'mock'}));
 b.onResolve({filter:/^\.\/mdx-result$/},()=>({path:'fallback',namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='fallback'?`export function renderMdxResult(body,result,owner,options){body.createEl('iframe');options.ready(result.articles[0].word,'fallback',result.articles[0]);}`:`export class Component {addChild(){} removeChild(){} registerDomEvent(t,n,f){t.addEventListener(n,f)} } export const getLanguage=()=> 'zh';export const normalizePath=p=>p;`}));
}}]});
const api=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const {document,HTMLElement,Event}=parseHTML('<html><body></body></html>');
HTMLElement.prototype.createEl=function(tag,o={}){const e=document.createElement(tag);if(o.cls)e.className=o.cls;if(o.text)e.textContent=o.text;for(const [k,v]of Object.entries(o.attr||{}))e.setAttribute(k,v);this.append(e);return e;};
HTMLElement.prototype.createDiv=function(o){return this.createEl('div',o)};
HTMLElement.prototype.createSpan=function(o){return this.createEl('span',o)};
HTMLElement.prototype.empty=function(){this.replaceChildren()};
const article={word:'sample',html:'<div class="od"><section class="od-sec" data-id="sample"><h2 class="od-hw">sample</h2><div class="od-meta"><span class="od-b">四级</span></div><div class="od-pg"><span class="od-pos">n.</span><ol><li class="od-s"><div class="od-zh">样本</div><div class="od-ex"><div class="od-exe">A sample sentence.</div><div class="od-exz">样例。</div></div><div class="od-rel"><span class="od-rk">同义</span><a class="od-chip">example</a></div></li></ol></div></section></div>'};
test('dictionary details use the vocabulary renderer and keep word navigation and scroll history',async()=>{
 const body=document.body.createDiv(),ready=[],calls=[];
 const plugin={settings:{mdxPath:'test.mdx',pronunciationVariant:'us'},mdxService:{lookup:async word=>{calls.push(word);return {articles:[{...article,word}],css:''}}}};
 const tab=new api.DictionaryDetailTab(plugin,body,{current:()=>true,navigate:()=>{},ready:w=>ready.push(w),history:()=>{}});
 await tab.show('sample');
 assert.equal(body.querySelector('iframe'),null);
 assert.equal(body.querySelectorAll('.hi-words-card-sense .hi-words-card-example').length,1);
 assert.match(body.textContent,/四级/);assert.equal(body.querySelectorAll('.hi-words-structured-relation-target').length,1);
 const entry=api.mdxLexical(document,article),other=document.createElement('div');
 api.renderWordCard(other,{word:entry.text,definition:'',source:'words.hiwords',nodeId:entry.id,cardKind:'language.word',card:{id:entry.id,title:entry.text,data:entry}},{mode:'sidebar'});
 assert.equal(body.textContent,other.textContent);
 body.scrollTop=91;
 body.querySelector('.hi-words-card-word-link').dispatchEvent(new Event('click'));
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,['sample','example']);
 tab.back();await new Promise(r=>setImmediate(r));assert.equal(body.scrollTop,91);assert.deepEqual(calls,['sample','example']);
});
test('unstructured dictionaries retain their original fallback and content',async()=>{
 const body=document.body.createDiv();
 const tab=new api.DictionaryDetailTab({settings:{mdxPath:'generic.mdx'}},body,{current:()=>true,navigate:()=>{},ready:()=>{},history:()=>{}});
 await tab.show('plain',{articles:[{word:'plain',html:'<p>Generic dictionary content</p>'}],css:''});
 assert.ok(body.querySelector('iframe'));
});

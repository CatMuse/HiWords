import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { webcrypto } from 'node:crypto';
const bundle = await build({
    stdin: { contents: `export {AiDetailPanel} from './src/ui/ai-detail-panel';export {SelectionTranslatePopover} from './src/ui/selection-translate-popover';export {DEFAULT_SETTINGS} from './src/settings';`, resolveDir: process.cwd() },
    bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{ name: 'ui-boundaries', setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
            export class Component {children=[];cleanups=[];addChild(c){this.children.push(c);return c}removeChild(c){c.children.slice().forEach(x=>c.removeChild(x));c.cleanups.splice(0).forEach(f=>f());c.onunload?.();this.children=this.children.filter(x=>x!==c)}register(f){this.cleanups.push(f)}registerDomEvent(t,n,f,o){t.addEventListener(n,f,o);this.register(()=>t.removeEventListener(n,f,o))}registerEvent(){}}
            export class TFile {} export class Modal {} export class Notice {} export class View {} export class MarkdownView extends View {} export class App {}
            export const getLanguage=()=> 'en';export const normalizePath=x=>x;export const setIcon=()=>{};export const requestUrl=()=>{throw Error('Unexpected network request')};
        ` }));
        b.onResolve({ filter: /^\.\/mdx-result$/ }, () => ({ path: 'renderer', namespace: 'boundary' }));
        b.onResolve({ filter: /^\.\/mdx-preview$/ }, () => ({ path: 'preview', namespace: 'boundary' }));
        b.onLoad({ filter: /.*/, namespace: 'boundary' }, a => ({ contents: a.path === 'renderer' ? `
            export function renderMdxResult(body,result,owner,options){const article=result.articles[0];const frame=body.createEl('iframe');frame.contentDocument={scrollingElement:{scrollTop:options.scrollTop||0},getSelection:()=>({toString:()=>''})};frame.navigate=options.navigate;globalThis.dictionaryFrames.push({frame,options,word:article.word});options.ready(article.word,article.html)}
        ` : `export function renderMdxPreview(body,result,onSelect,accent,navigate){if(result.articles[0].word==='formats'){const link=body.createEl('button',{cls:'base-word-link',text:'format'});link.addEventListener('click',()=>navigate('format'))}body.createDiv({cls:'preview-only',text:'n. brief meaning'});onSelect({word:result.articles[0].word,definition:'n. brief meaning',baseForms:result.articles[0].word==='formats'?[{word:'format'}]:[],meanings:result.articles[0].word==='formats'?[]:[{pos:'n.',text:'brief meaning'}]},result)}` }));
    } }],
});
const api = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
class Element {
    children=[];listeners=new Map();attributes={};style={};disabled=false;scrollTop=0;
    constructor(tag='div',options={}){this.tag=tag;this.className=options.cls||'';this.textContent=options.text||'';this.value=options.value||'';Object.assign(this.attributes,options.attr)}
    classList={add:n=>{this.className+=' '+n},remove:n=>{this.className=this.className.split(' ').filter(x=>x!==n).join(' ')}};
    get isConnected(){return this.root||!!this.parentNode?.isConnected}
    appendChild(e){e.parentNode=this;e.ownerDocument=this.ownerDocument;this.children.push(e);return e}
    createEl(tag,options){return this.appendChild(new Element(tag,options))}createDiv(o){return this.createEl('div',o)}createSpan(o){return this.createEl('span',o)}
    empty(){this.children.forEach(e=>e.parentNode=undefined);this.children=[];this.textContent=''}
    remove(){this.parentNode?.removeChild(this)}removeChild(e){this.children=this.children.filter(x=>x!==e);e.parentNode=undefined}
    setAttribute(k,v){this.attributes[k]=v}getAttribute(k){return this.attributes[k]}
    addEventListener(n,f){if(!this.listeners.has(n))this.listeners.set(n,new Set());this.listeners.get(n).add(f)}removeEventListener(n,f){this.listeners.get(n)?.delete(f)}
    fire(n,e={}){if(!this.disabled)for(const f of [...(this.listeners.get(n)||[])])f({target:this,preventDefault(){},stopPropagation(){},...e})}
    find(c){return this.className.split(' ').includes(c)?this:this.children.map(x=>x.find(c)).find(Boolean)}
    all(tag){return [...(this.tag===tag?[this]:[]),...this.children.flatMap(x=>x.all(tag))]}
    querySelector(s){return s==='iframe'?this.all('iframe')[0]:s.startsWith('.')?this.find(s.slice(1)):this.all(s)[0]}
    contains(e){return this===e||this.children.some(x=>x.contains(e))}closest(tag){return this.tag===tag?this:this.parentNode?.closest(tag)}focus(){this.focused=true}
    getBoundingClientRect(){return {left:20,top:20,bottom:230,width:350,height:210}}
}
function events(object){const e=new Element();object.addEventListener=e.addEventListener.bind(e);object.removeEventListener=e.removeEventListener.bind(e);object.fire=e.fire.bind(e);return object}
function fixture(lookup=async word=>({articles:[{word,html:'full '+word}],css:'',dictionary:'Test'})){
    globalThis.dictionaryFrames=[];
    const win=events({innerWidth:1100,innerHeight:800,scrollX:0,scrollY:0,crypto:webcrypto,requestAnimationFrame:cb=>cb()});globalThis.window=win;
    const body=new Element();body.root=true;
    const doc=events({body,defaultView:win,documentElement:{scrollTop:0,scrollLeft:0},createDocumentFragment(){const e=new Element('fragment');e.ownerDocument=doc;return e}});body.ownerDocument=doc;
    const added=[],calls=[];
    const plugin={settings:{...structuredClone(api.DEFAULT_SETTINGS),mdxFolder:'dict',mdxPath:'dict/test.mdx'},getAIAPIKey:()=>'',mdxService:{lookup:async w=>{calls.push(w);return lookup(w)}},addOrEditWord:(...a)=>added.push(a)};
    const context={document:doc,owner:{},sentence:'Original sentence.',sourcePath:'note.md',rect:{left:40,top:80,bottom:100},isCurrent:()=>true};
    const panel=new api.AiDetailPanel(plugin);let ai=0;
    panel.service.translateDetailed=async word=>{ai++;return JSON.stringify({kind:'word',text:word,meanings:[{partsOfSpeech:['noun'],translation:'AI '+word}]})};
    return {win,body,doc,plugin,context,panel,added,calls,ai:()=>ai};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('selection remains compact; Details opens offline tab and AI starts only on its explicit tab',async()=>{
    const f=fixture(),popover=new api.SelectionTranslatePopover(f.plugin);popover.detailPanel=f.panel;
    popover.showSelection('record',f.context);await flush();
    assert.ok(f.body.find('preview-only'));assert.equal(f.body.all('iframe').length,0);assert.equal(f.ai(),0);
    assert.equal(f.body.find('hi-words-lookup-footer'),undefined);
    assert.equal(f.body.find('hi-words-ai-detail-button'),undefined);
    assert.ok(f.body.find('hi-words-lookup-details').parentNode.className.includes('hi-words-word-popover-actions'));
    f.body.find('hi-words-lookup-details').fire('click');await flush();
    assert.equal(f.body.find('hi-words-translate-popover'),undefined);assert.equal(f.ai(),0);assert.deepEqual(f.calls,['record']);
    assert.ok(f.body.find('hi-words-detail-phonetics').parentNode.className.includes('hi-words-ai-detail-heading'));
    const dictionary=f.body.find('hi-words-dictionary-detail-body'),aiPane=f.body.find('hi-words-detail-ai-pane');
    assert.equal(dictionary.hidden,false);assert.equal(aiPane.hidden,true);
    const frame=f.body.all('iframe')[0];frame.contentDocument.scrollingElement.scrollTop=79;
    f.body.find('hi-words-detail-tab-ai').fire('click');await flush();assert.equal(f.ai(),1);
    const aiBody=f.body.find('hi-words-ai-detail-body');aiBody.scrollTop=143;
    f.body.find('hi-words-detail-tab-dictionary').fire('click');assert.equal(frame.contentDocument.scrollingElement.scrollTop,79);
    f.body.find('hi-words-detail-tab-ai').fire('click');await flush();assert.equal(f.ai(),1);assert.equal(aiBody.scrollTop,143);
    f.panel.close();assert.equal(f.body.children.length,0);
});
test('dictionary links have back navigation and restore cached dictionary and AI state',async()=>{
    const f=fixture();f.panel.open('first',f.context,'dictionary');await flush();
    dictionaryFrames.at(-1).frame.contentDocument.scrollingElement.scrollTop=65;
    f.body.find('hi-words-detail-tab-ai').fire('click');await flush();assert.equal(f.ai(),1);
    f.body.find('hi-words-detail-tab-dictionary').fire('click');
    dictionaryFrames.at(-1).frame.navigate('second');await flush();assert.equal(f.body.find('hi-words-ai-detail-source').textContent,'second');
    assert.equal(f.body.find('hi-words-detail-back').hidden,false);
    f.body.find('hi-words-detail-back').fire('click');await flush();
    assert.equal(f.body.find('hi-words-ai-detail-source').textContent,'first');assert.equal(dictionaryFrames.at(-1).options.scrollTop,65);
    assert.deepEqual(f.calls,['first','second']);
    f.body.find('hi-words-detail-tab-ai').fire('click');await flush();assert.equal(f.ai(),1);
});
test('closing or replacing a word rejects late dictionary and AI results',async()=>{
    let finishDictionary;const f=fixture(word=>word==='old'?new Promise(r=>finishDictionary=r):Promise.resolve({articles:[{word,html:'new definition'}],css:'',dictionary:'Test'}));
    let finishAI;f.panel.service.translateDetailed=()=>new Promise(r=>finishAI=r);
    f.panel.open('old',f.context,'dictionary');f.body.find('hi-words-detail-tab-ai').fire('click');
    f.panel.open('new',f.context,'dictionary');await flush();
    finishDictionary({articles:[{word:'old',html:'stale dictionary'}],css:'',dictionary:'Test'});
    finishAI(JSON.stringify({kind:'word',text:'old',meanings:[{partsOfSpeech:['noun'],translation:'stale AI'}]}));await flush();
    assert.equal(f.body.find('hi-words-ai-detail-source').textContent,'new');assert.equal(f.body.find('hi-words-card-sense-translation'),undefined);
    assert.equal(dictionaryFrames.at(-1).word,'new');f.panel.close();assert.equal(f.body.children.length,0);
});
test('dictionary miss remains offline and AI entry starts in AI tab; keyboard tabs are accessible',async()=>{
    const f=fixture(async()=>({articles:[],css:'',dictionary:'Test'}));
    f.panel.open('missing',f.context,'dictionary');await flush();assert.equal(f.ai(),0);
    assert.ok(f.body.find('hi-words-dictionary-detail-body').all('div').some(x=>x.textContent.includes('Not found')));
    f.body.find('hi-words-detail-tab-dictionary').fire('keydown',{key:'ArrowRight'});await flush();assert.equal(f.ai(),1);
    assert.equal(f.body.find('hi-words-detail-tab-ai').attributes['aria-selected'],'true');
    f.panel.close();f.panel.open('direct',f.context);await flush();assert.equal(f.ai(),2);
    assert.equal(f.body.find('hi-words-detail-tab-ai').attributes['aria-selected'],'true');
});

test('base word navigation updates the compact card and seeds Details with the original context',async()=>{
    const f=fixture(),popover=new api.SelectionTranslatePopover(f.plugin);popover.detailPanel=f.panel;
    popover.showSelection('formats',f.context);await flush();
    assert.equal(f.body.find('hi-words-lookup-details').hidden,true);
    assert.equal(f.body.find('hi-words-lookup-details').style.display,'none');
    f.body.find('base-word-link').fire('click');await flush();
    assert.deepEqual(f.calls,['formats','format']);
    assert.equal(f.body.find('hi-words-translate-title').textContent,'format');
    assert.equal(f.body.find('hi-words-lookup-details').hidden,false);
    f.body.find('hi-words-lookup-details').fire('click');await flush();
    assert.equal(f.body.find('hi-words-ai-detail-source').textContent,'format');
    assert.deepEqual(f.calls,['formats','format']);assert.equal(f.ai(),0);
    assert.equal(f.body.find('hi-words-ai-reading-sentence').textContent,f.context.sentence);
});

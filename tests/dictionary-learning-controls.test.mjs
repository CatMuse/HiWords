import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
const bundle = await build({
    stdin: { contents: `export {DictionaryLearningControls} from './src/ui/dictionary-learning-controls';`, resolveDir: process.cwd() },
    bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{ name: 'obsidian', setup(b) {
        b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `export class Component { cleanups=[]; register(f){this.cleanups.push(f)} registerDomEvent(el,name,fn){el.addEventListener(name,fn);this.register(()=>el.removeEventListener(name,fn))} registerEvent(){} } export class Modal{} export class Notice{} export const setIcon=(el,icon)=>el.dataset.icon=icon; export const getLanguage=()=> 'en';` }));
    } }],
});
const {DictionaryLearningControls} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const flush = () => new Promise(resolve => setImmediate(resolve));
test('dictionary controls never create note or sentence actions and only save after explicit favorite click', async () => {
    const { document, HTMLElement, Event } = parseHTML('<html><body><header></header><footer><button>Details</button></footer><main></main></body></html>');
    HTMLElement.prototype.createEl = function(tag, options = {}) {
        const el = document.createElement(tag); if (options.cls) el.className = options.cls;
        for (const [key,value] of Object.entries(options.attr || {})) el.setAttribute(key,value);
        this.appendChild(el); return el;
    };
    HTMLElement.prototype.toggleClass = function(name,on) { this.classList.toggle(name,on); };
    let saved, writes = 0;
    const plugin = { app: { vault: { on: () => ({}) } }, favoritesService: {
        find: async () => saved,
        save: async entry => { writes++; saved = { id: 'saved', title: entry.text, data: entry }; return saved; },
        remove: async () => { saved = undefined; },
    } };
    const header=document.querySelector('header'), footer=document.querySelector('footer');
    const controls = new DictionaryLearningControls(plugin, { id:'word',text:'ephemeral',language:'en',translationLanguage:'zh-CN',itemType:'word',meanings:[] }, header, {
        current: () => true, reading: { text:'Life is ephemeral.',source:'Reading.md' }, footer, content: document.querySelector('main'),
    });
    controls.onload(); await flush();
    assert.equal(writes,0); assert.equal(footer.children.length,1); assert.equal(footer.textContent,'Details');
    const favorite=header.querySelector('button'); assert.equal(favorite.getAttribute('aria-pressed'),'false');
    favorite.dispatchEvent(new Event('click')); await flush();
    assert.equal(writes,1); assert.equal(favorite.getAttribute('aria-pressed'),'true');
    for (const cleanup of controls.cleanups) cleanup();
    assert.equal(header.children.length,0);
});

test('favorite controls initialize in detached render fragments before they are mounted',async()=>{
 const {document,HTMLElement}=parseHTML('<html><body></body></html>');
 HTMLElement.prototype.createEl=function(tag,o={}){const e=document.createElement(tag);if(o.cls)e.className=o.cls;for(const [k,v]of Object.entries(o.attr||{}))e.setAttribute(k,v);this.appendChild(e);return e;};
 HTMLElement.prototype.toggleClass=function(name,on){this.classList.toggle(name,on)};
 const root=document.createElement('div');
 const plugin={favoritesService:{find:()=>({id:'bookmark'}),subscribe:()=>()=>{}}};
 const c=new DictionaryLearningControls(plugin,{id:'x',text:'word'},root,{current:()=>true});c.onload();await flush();
 assert.equal(root.querySelector('button').disabled,false);assert.equal(root.querySelector('button').getAttribute('aria-pressed'),'true');
 for(const cleanup of c.cleanups)cleanup();
});

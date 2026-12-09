import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const bundle=await build({entryPoints:['src/ui/reading-popover-session.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {claimReadingPopover,releaseReadingPopover,closeReadingPopover}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
test('lookup closes pending hover, hover cannot replace lookup, and stale release cannot close its successor',()=>{
 const doc={},hover={},lookup={};let closed=0;
 assert.equal(claimReadingPopover(doc,hover,'hover',()=>{closed++;releaseReadingPopover(doc,hover)}),true);
 assert.equal(claimReadingPopover(doc,lookup,'lookup',()=>closed++),true);assert.equal(closed,1);
 assert.equal(claimReadingPopover(doc,hover,'hover',()=>closed++),false);
 releaseReadingPopover(doc,hover);closeReadingPopover(doc);assert.equal(closed,2);
 assert.equal(claimReadingPopover(doc,hover,'hover',()=>closed++),true);
});
test('separate documents have independent previews and claiming removes abandoned roots',()=>{
 let removed=0,a=0,b=0;const doc={querySelectorAll:()=>[{remove:()=>removed++}]},other={};
 claimReadingPopover(doc,{},'hover',()=>a++);claimReadingPopover(other,{},'hover',()=>b++);
 assert.equal(removed,1);closeReadingPopover(doc);assert.equal(a,1);assert.equal(b,0);closeReadingPopover(other);assert.equal(b,1);
});

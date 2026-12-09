// Run: node scripts/build-open-learner-packs.mjs --source /release-dir --output /new-output-dir [--sample]
// Uses same converter as MDX; no network or automatic vocabulary registration.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2), arg = key => args[args.indexOf(key)+1];
const source = arg('--source'), output = arg('--output');
if (!source || !output || !args.includes('--source') || !args.includes('--output')) throw Error('Provide --source and --output');
try { await fs.access(output); throw Error('Output already exists; choose a new directory.'); } catch(e) { if (e.code !== 'ENOENT') throw e; }
const temp = await fs.mkdtemp(path.join(os.tmpdir(),'hiwords-converter-'));
try {
 await build({stdin:{contents:`export {openLearnerEntry} from './src/dictionary/open-learner-entry';export {isHiWordsPack,validateHiWordsPack} from './src/schema/hiwords';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',outfile:path.join(temp,'converter.mjs')});
 const {openLearnerEntry,isHiWordsPack,validateHiWordsPack} = await import(pathToFileURL(path.join(temp,'converter.mjs')));
 const rows = [], byWord = new Map(), read = async name => (await fs.readFile(path.join(source,'jsonl',name+'.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
 for(const layer of ['core','phrases','gloss','proper','collocations']) for(const row of await read(layer)) { rows.push(row); const key=(row.word||row.phrase||row.collocation).toLowerCase();if(!byWord.has(key)) byWord.set(key,row); }
 for (const row of rows) for (const alias of row.spelling_variants || []) if (!byWord.has(alias.toLowerCase())) byWord.set(alias.toLowerCase(), row);
 const spellingKey = word => word.toLowerCase().replace(/[\s.\-’']/g, '');
 const spellings = new Map();
 for (const row of rows) { const key = spellingKey(row.word || row.phrase || row.collocation); const list = spellings.get(key) || []; list.push(row); spellings.set(key, list); }
 const related = new Map(), relatedPhrases = new Map();
 for(const row of rows) if(row.layer==='collocation') for(const word of row.headwords||[]) {const list=related.get(word)||[];list.push({text:row.collocation,type:'collocation',translation:row.zh});related.set(word,list);}
 for(const row of rows) if(row.layer==='phrase' && row.phrase.includes(' ')) { const head=row.phrase.split(' ')[0].toLowerCase(); const list=relatedPhrases.get(head)||[]; list.push(row); relatedPhrases.set(head,list); }
 for(const row of rows) {
  const collocs=(related.get(row.word)||[]).sort((a,b)=>a.text.length-b.text.length||a.text.localeCompare(b.text)).slice(0,10);
  const phrases=(relatedPhrases.get(row.word)||[]).sort((a,b)=>Number(!a.senses?.some(s=>s.examples?.length))-Number(!b.senses?.some(s=>s.examples?.length))||String(a.level||'Z').localeCompare(String(b.level||'Z'))||a.phrase.length-b.phrase.length||a.phrase.localeCompare(b.phrase)).slice(0,12).map(p=>({text:p.phrase,type:'phrase',translation:p.senses?.[0]?.zh}));
  row.relatedPhrases=[...collocs,...phrases];
 }
 await fs.mkdir(output,{recursive:true});const report=[];
 const anki = JSON.parse(await fs.readFile(path.join(source,'anki-members.json'),'utf8'));
 const files = Object.keys(anki).filter(n => !n.endsWith('-hant')).sort();
 for(const file of files) {
  const members=anki[file];
  const words=[...new Set(members)], missing=[], cards=[], seenIds=new Map(), matchedVariants=[],mergedMembers=[];
  for(const word of words) {
   let row=byWord.get(word.toLowerCase());
   if (!row) { const candidates=spellings.get(spellingKey(word)) || []; if (candidates.length===1) { row=candidates[0]; matchedVariants.push({member:word,canonical:row.word||row.phrase||row.collocation}); } }
   if(!row){missing.push(word);continue;}
   if(seenIds.has(row.id)) { const card=seenIds.get(row.id); if(word!==card.title)card.aliases=[...new Set([...(card.aliases||[]),word])];mergedMembers.push({member:word,canonical:card.title,id:row.id});continue; }
   const entry=openLearnerEntry(row); if(word!==entry.text)entry.aliases=[...new Set([...(entry.aliases||[]),word])];const {id,text,aliases,...data}=entry;
   const card={id:'dict:open-learner-dict:'+id,title:text,aliases,data};cards.push(card);seenIds.set(row.id,card);
   if(args.includes('--sample')&&cards.length>=20) break;
  }
  const name=file.replace('open-learner-dict-','').replace('open-learner-dict','top10000');const pack={schema:'hiwords',schemaVersion:3,id:'open-learner-dict:1.0.0:'+name,title:name,cardKind:'language.word',cardKindVersion:1,purpose:'graded',dictionary:{id:'open-learner-dict',name:'open-learner-dict',version:'1.0.0',license:'CC BY-SA 4.0'},cards};
  if(!isHiWordsPack(pack))throw Error('Invalid structure: '+name);const issues=validateHiWordsPack(pack);if(issues.length)throw Error(name+': '+JSON.stringify(issues.slice(0,3)));
  const content=JSON.stringify(pack,null,2)+'\n';await fs.writeFile(path.join(output,name+'.hiwords'),content);
  report.push({name,ankiDeck:file,members:members.length,duplicates:members.length-words.length,matchedVariants,mergedMembers,converted:cards.length,missing,bytes:Buffer.byteLength(content),fields:{withExamples:cards.filter(c=>c.data.examples?.length).length,withPhonetics:cards.filter(c=>c.data.phonetics).length}});
  if(args.includes('--sample'))break;
 }
 await fs.writeFile(path.join(output,'conversion-report.json'),JSON.stringify({version:'1.0.0',sample:args.includes('--sample'),groups:report},null,2));
 for(const name of ['LICENSE-DATA','NOTICE.md'])await fs.copyFile(path.join(source,name),path.join(output,name));
 await fs.writeFile(path.join(output,'LOCAL-MODIFICATIONS.md'),'Source: greypapl/open-learner-dict v1.0.0. Converted to HiWords schema v3, Simplified Chinese. Group membership follows the release Anki decks; learning fields use the same adapter as MDX. CC BY-SA 4.0. User study records are not included.\n');
 console.log(JSON.stringify(report));
} finally { await fs.rm(temp,{recursive:true,force:true}); }

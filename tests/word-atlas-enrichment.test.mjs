import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';

test('Word Atlas enrichment fills only empty fields in a copy and never matches aliases or overwrites personal content', () => {
    const result = spawnSync('python3', ['-c', `
import importlib.util,json
spec=importlib.util.spec_from_file_location('enrich','scripts/enrich-word-atlas.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
pack={'schema':'hiwords','schemaVersion':3,'cardKind':'language.word','id':'book','title':'Words','cards':[
 {'id':'a','title':'Public','note':{'text':'Mine'},'data':{'meanings':[{'id':'original'}],'examples':[{'id':'mine','text':'My example'}],'sources':[{'id':'original'}]}},
 {'id':'b','title':'absent','aliases':['Public'],'data':{'meanings':[]}}]}
original=json.dumps(pack)
entries=[{'w':'public','ex':[{'en':'Imported sentence','zh':'译文'}],'col':['public library｜公共图书馆'],'tip':'Tip','cefr':'B1','topic':'society'}]
copy,report=m.enrich(pack,entries)
assert json.dumps(pack)==original
assert copy['cards'][0]['data']['examples'][0]['id']=='mine'
assert copy['cards'][0]['data']['meanings']==[{'id':'original'}]
assert copy['cards'][0]['note']['text']=='Mine'
assert copy['cards'][0]['data']['phrases'][0]['translation']=='公共图书馆'
assert copy['cards'][0]['data']['sources'][0]['id']=='original'
assert copy['cards'][1]['data']==pack['cards'][1]['data']
assert report['unmatched']==['absent']
assert report['matched']==1
assert report['source']['license']=='CC BY 4.0'
try: m.enrich(pack, entries+entries)
except ValueError: pass
else: raise AssertionError('Ambiguous source was accepted')
print('ok')
`], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /ok/);
});

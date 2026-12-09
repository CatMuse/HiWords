import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['src/ui/mdx-settings.ts'], bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{ name: 'obsidian', setup(b) {
    b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `export const getLanguage = () => 'en';` }));
} }] });
const { MdxFolderSetting } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
function fixture() {
    const calls = [];
    const config = { mdxFolder: 'Dictionaries/old', mdxPath: 'Dictionaries/old/old.mdx', hidictPath: 'old.hidict' };
    const plugin = { settings: config, app: { vault: { getFolderByPath: path => path === 'missing' ? null : { path } } },
        mdxService: { scan: async folder => { calls.push(['scan', folder]); return [folder + '/dictionary.mdx']; },
            loadIndex: async (path, folder) => { calls.push(['load', path, folder]); assert.equal(config.mdxFolder, 'Dictionaries/old', 'validation must not mutate active settings'); }, invalidate: () => calls.push(['invalidate']) },
        hidictService: { invalidate() {} }, saveSettings: async () => calls.push(['save']) };
    const setting = new MdxFolderSetting(plugin), row = setting.definition();
    return { plugin, config, calls, setting, row };
}
test('dictionary settings use one native searchable folder control with no scan or dictionary selector', async () => {
    const f = fixture();
    assert.equal(f.row.control.type, 'folder'); assert.equal(f.row.control.key, 'mdxFolder');
    assert.equal(f.row.render, undefined); assert.equal(f.row.control.includeRoot, false);
    assert.equal(f.row.control.filter({ path: '.obsidian' }), false);
    assert.equal(f.row.control.filter({ path: 'Dictionaries' }), true);
    assert.equal(await f.row.control.validate('Dictionaries/new'), undefined);
    assert.equal(f.config.mdxFolder, 'Dictionaries/old');
    await f.setting.save('Dictionaries/new');
    assert.equal(f.config.mdxPath, 'Dictionaries/new/dictionary.mdx'); assert.equal(f.config.hidictPath, '');
    assert.ok(f.calls.some(c => c[0] === 'save'));
});
test('invalid, missing, empty, ambiguous and unsupported dictionaries preserve the working selection', async () => {
    const f = fixture(); const initial = { ...f.config };
    assert.match(await f.row.control.validate('../outside'), /inside this vault/);
    assert.match(await f.row.control.validate('missing'), /Folder not found/);
    f.plugin.mdxService.scan = async () => [];
    assert.match(await f.row.control.validate('empty'), /No MDX/);
    f.plugin.mdxService.scan = async () => ['a.mdx', 'b.mdx'];
    assert.match(await f.row.control.validate('multiple'), /Multiple MDX/);
    f.plugin.mdxService.scan = async () => ['broken.mdx'];
    f.plugin.mdxService.loadIndex = async () => { throw Error('Unsupported MDX'); };
    assert.equal(await f.row.control.validate('broken'), 'Unsupported MDX');
    await assert.rejects(f.setting.save('broken'), /Unsupported/);
    assert.deepEqual(f.config, initial); assert.ok(!f.calls.some(c => c[0] === 'save'));
});
test('failed persistence restores folder, dictionary and legacy configuration; clearing disables lookup', async () => {
    const f = fixture(); const initial = { ...f.config };
    f.plugin.saveSettings = async () => { throw Error('Disk full'); };
    await assert.rejects(f.setting.save('Dictionaries/new'), /Disk full/); assert.deepEqual(f.config, initial);
    f.plugin.saveSettings = async () => {};
    f.calls.length = 0; await f.setting.save('');
    assert.deepEqual(f.config, { mdxFolder: '', mdxPath: '', hidictPath: '' });
    assert.ok(!f.calls.some(c => c[0] === 'scan' || c[0] === 'load'));
});
test('a slower folder selection cannot overwrite a newer one', async () => {
    const f = fixture(); let finish;
    f.plugin.mdxService.scan = folder => folder === 'slow' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([folder + '/dictionary.mdx']);
    f.plugin.mdxService.loadIndex = async () => {};
    const old = f.setting.save('slow'); await f.setting.save('new');
    finish(['slow/dictionary.mdx']); assert.equal(await old, false);
    assert.equal(f.config.mdxFolder, 'new'); assert.equal(f.config.mdxPath, 'new/dictionary.mdx');
});

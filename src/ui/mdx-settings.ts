import type { SettingDefinition } from 'obsidian';
import type HiWordsPlugin from '../../main';
import { dictionaryPath } from '../dictionary/mdx-path';
import { dictText } from '../dictionary/text';

/** One native folder control; resource discovery and validation are automatic. */
export class MdxFolderSetting {
    private revision = 0;
    private writes: Promise<unknown> = Promise.resolve();
    constructor(private plugin: HiWordsPlugin) {}

    definition(): SettingDefinition {
        return {
            name: dictText('mdxFolder'), desc: dictText('mdxFolderDescription'),
            control: {
                type: 'folder', key: 'mdxFolder', placeholder: 'Dictionaries/open-learner-dict',
                includeRoot: false,
                filter: folder => { try { dictionaryPath(folder.path); return true; } catch { return false; } },
                validate: async value => {
                    try { await this.prepare(value); }
                    catch (error) { return error instanceof Error ? error.message : String(error); }
                },
            },
        };
    }

    private async prepare(value: string): Promise<{ mdxFolder: string; mdxPath: string }> {
        if (!value.trim()) return { mdxFolder: '', mdxPath: '' };
        const folder = dictionaryPath(value);
        if (!this.plugin.app.vault.getFolderByPath(folder)) throw Error(dictText('mdxFolderMissing'));
        const files = await this.plugin.mdxService.scan(folder);
        if (!files.length) throw Error(dictText('mdxEmpty'));
        if (files.length > 1) throw Error(dictText('mdxMultiple'));
        // Validate against the candidate directory without changing the working configuration.
        await this.plugin.mdxService.loadIndex(files[0], folder);
        return { mdxFolder: folder, mdxPath: files[0] };
    }

    async save(value: string): Promise<boolean> {
        const request = ++this.revision;
        const selected = await this.prepare(value);
        const write = this.writes.catch(() => undefined).then(async () => {
            if (request !== this.revision) return false;
            const previous = { mdxFolder: this.plugin.settings.mdxFolder, mdxPath: this.plugin.settings.mdxPath, hidictPath: this.plugin.settings.hidictPath };
            Object.assign(this.plugin.settings, selected, { hidictPath: '' });
            try { await this.plugin.saveSettings(); }
            catch (error) { Object.assign(this.plugin.settings, previous); throw error; }
            finally { this.plugin.mdxService.invalidate(); this.plugin.hidictService.invalidate(); }
            return true;
        });
        this.writes = write;
        return write;
    }
}

import { App, Component } from 'obsidian';
import { MdxReader, MdxArticle } from './mdx-reader';
import { dictionaryPath, inDictionaryFolder } from './mdx-path';
export { dictionaryPath, inDictionaryFolder } from './mdx-path';

export interface MdxResult { articles: MdxArticle[]; css: string; dictionary: string }
/** Uses the vault adapter: MDX/CSS need not be registered Obsidian file extensions. */
export class MdxService extends Component {
    private revision = 0;
    private cached?: { path: string; stamp: string; reader: MdxReader };
    private pending?: { path: string; stamp: string; promise: Promise<MdxReader> };
    constructor(private app: App, private config: () => { mdxFolder: string; mdxPath: string }) { super(); }
    onload(): void {
        this.registerEvent(this.app.vault.on('modify', file => { if (this.relevant(file.path)) this.invalidate(); }));
        this.registerEvent(this.app.vault.on('delete', file => { if (this.relevant(file.path)) this.invalidate(); }));
        this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
            if (this.relevant(file.path) || this.relevant(oldPath)) this.invalidate();
        }));
    }
    private relevant(path: string): boolean {
        const selected = this.config().mdxPath;
        return !!selected && (path === selected || selected.startsWith(path + '/'));
    }
    invalidate(): void { this.revision++; this.cached = undefined; this.pending = undefined; }
    onunload(): void { this.invalidate(); }
    async scan(folder: string): Promise<string[]> {
        const root = dictionaryPath(folder), found: string[] = [], queue = [root];
        let visited = 0;
        while (queue.length) {
            if (++visited > 2000) throw Error('Dictionary directory contains too many folders');
            const listing = await this.app.vault.adapter.list(queue.shift()!);
            found.push(...listing.files.filter(path => inDictionaryFolder(path, root) && /\.mdx$/i.test(path)));
            queue.push(...listing.folders.filter(path => inDictionaryFolder(path, root)));
        }
        return found.sort((a, b) => a.localeCompare(b));
    }
    async loadIndex(path = this.config().mdxPath, directory = this.config().mdxFolder): Promise<MdxReader> {
        const folder = dictionaryPath(directory);
        const configuredFolder = this.config().mdxFolder;
        if (!inDictionaryFolder(path, folder) || !/\.mdx$/i.test(path)) throw Error('Select an MDX inside the dictionary directory');
        const revision = this.revision;
        const stampOf = async () => {
            const stat = await this.app.vault.adapter.stat(path);
            if (!stat || stat.type !== 'file') throw Error('Dictionary file is missing. Select it again in settings.');
            if (stat.size > 256 * 1024 * 1024) throw Error('This preview supports MDX files up to 256 MB');
            return `${stat.mtime}:${stat.size}`;
        };
        const stamp = await stampOf();
        if (revision !== this.revision) throw Error('Dictionary changed. Select the word again.');
        if (this.cached?.path === path && this.cached.stamp === stamp) return this.cached.reader;
        if (this.pending?.path === path && this.pending.stamp === stamp) return this.pending.promise;
        const current = () => revision === this.revision && configuredFolder === this.config().mdxFolder;
        const promise = (async () => {
            const reader = await MdxReader.open(await this.app.vault.adapter.readBinary(path), current);
            if (!current() || stamp !== await stampOf()) throw Error('Dictionary changed. Select the word again.');
            this.cached = { path, stamp, reader };
            return reader;
        })();
        const pending = { path, stamp, promise }; this.pending = pending;
        try { return await promise; }
        finally { if (this.pending === pending) this.pending = undefined; }
    }
    async lookup(word: string): Promise<MdxResult> {
        const path = this.config().mdxPath, folder = path.slice(0, path.lastIndexOf('/'));
        const revision = this.revision, reader = await this.loadIndex(path);
        const articles = reader.lookup(word);
        // Same-directory CSS only, no HTML-provided paths or remote resources.
        const listing = articles.length ? await this.app.vault.adapter.list(folder) : { files: [] };
        const sheets = listing.files.filter(file => inDictionaryFolder(file, this.config().mdxFolder) && file.slice(0, file.lastIndexOf('/')) === folder && /\.css$/i.test(file)).sort();
        let css = '';
        for (const sheet of sheets) {
            const stat = await this.app.vault.adapter.stat(sheet);
            if (!stat || stat.size > 1024 * 1024 || css.length > 2 * 1024 * 1024) throw Error('Dictionary stylesheets exceed the supported size');
            css += '\n' + await this.app.vault.adapter.read(sheet);
        }
        if (revision !== this.revision || path !== this.config().mdxPath) throw Error('Dictionary changed. Select the word again.');
        return { articles, css, dictionary: reader.title };
    }
}

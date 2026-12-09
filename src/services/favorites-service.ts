import type HiWordsPlugin from '../../main';
import type { LexicalEntry } from '../lexical/types';
import { isHiWordsPack } from '../schema/hiwords';
import { mdxLexical } from '../dictionary/mdx-lexical';
import { bookmarkOf, bookmarkDefinition, bookmarkStudyKey, normalizeBookmarks, type FavoriteBookmark } from '../lexical/bookmarks';
export { favoriteCardId } from '../lexical/bookmarks';
export interface ReadingRecordInput { text: string; selectedText: string; source: string; location?: string }

/** A bookmark changes plugin state only; vocabulary files and personal records are never written. */
export class FavoritesService {
    private queue: Promise<unknown> = Promise.resolve();
    private resolved = new Map<string, LexicalEntry>();
    private listeners = new Set<() => void>();
    private hydration = 0;
    constructor(private plugin: HiWordsPlugin) {}
    subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
    all(): FavoriteBookmark[] { return this.plugin.settings.favorites || []; }
    find(entry: LexicalEntry): FavoriteBookmark | undefined {
        const key = bookmarkStudyKey({ word: entry.text, language: entry.language, itemType: entry.itemType });
        return this.all().find(item => bookmarkStudyKey(item) === key);
    }
    save(entry: LexicalEntry): Promise<FavoriteBookmark> {
        return this.write(async () => {
            if (!entry.text.trim() || !entry.language.trim()) throw Error('Enter a word and language before bookmarking.');
            const existing = this.find(entry); if (existing) return existing;
            const record = bookmarkOf(entry, this.plugin.settings.mdxPath);
            const previous = this.all(); this.plugin.settings.favorites = [...previous, record];
            try { await this.plugin.saveSettings(false); } catch (error) { this.plugin.settings.favorites = previous; throw error; }
            this.resolved.set(record.id, entry); this.publish(); return record;
        });
    }
    remove(entry: LexicalEntry): Promise<void> {
        return this.write(async () => {
            const record = this.find(entry); if (!record) return;
            const previous = this.all(); this.plugin.settings.favorites = previous.filter(item => item.id !== record.id);
            try { await this.plugin.saveSettings(false); } catch (error) { this.plugin.settings.favorites = previous; throw error; }
            this.resolved.delete(record.id); this.publish();
        });
    }
    private write<T>(operation: () => Promise<T>): Promise<T> { const job = this.queue.catch(() => {}).then(operation); this.queue = job; return job; }
    private publish(refresh = true): void {
        this.plugin.vocabularyManager.setFavoriteDefinitions(this.all().map(record => bookmarkDefinition(record, this.resolved.get(record.id))));
        for (const listener of this.listeners) listener();
        if (refresh) this.plugin.refreshHighlighter();
    }
    /** One-time migration reads old files, preserving every original byte and personal record. */
    async initialize(): Promise<void> {
        if ((this.plugin.settings.favoritesMigrationVersion || 0) < 1) {
            const previous = this.plugin.settings.favorites, previousBooks = this.plugin.settings.vocabularyBooks;
            const records = [...this.all()], oldPaths = new Set<string>();
            const paths = new Set(previousBooks.map(book => book.path));
            if (this.plugin.settings.mdxPath) paths.add(this.plugin.settings.mdxPath.replace(/\.mdx$/i, '.favorites.hiwords'));
            for (const path of paths) {
                if (!path.endsWith('.hiwords') || !await this.plugin.app.vault.adapter.exists(path)) continue;
                const pack: unknown = JSON.parse(await this.plugin.app.vault.adapter.read(path));
                if (!isHiWordsPack(pack) || pack.purpose !== 'favorites' || pack.cardKind !== 'language.word') continue;
                oldPaths.add(path);
                for (const card of pack.cards) {
                    const entry = { ...card.data, id: card.id, text: card.title, aliases: card.aliases } as LexicalEntry;
                    const record = bookmarkOf(entry, pack.dictionary?.path || this.plugin.settings.mdxPath);
                    record.collectedAt = card.collectedAt || record.collectedAt; records.push(record);
                }
            }
            this.plugin.settings.favorites = normalizeBookmarks(records);
            this.plugin.settings.vocabularyBooks = previousBooks.map(book => oldPaths.has(book.path) && /^(favorites|收藏)$/i.test(book.name) ? { ...book, name: 'Saved entries' } : book);
            this.plugin.settings.favoritesMigrationVersion = 1;
            try { await this.plugin.saveSettings(false); } catch (error) {
                this.plugin.settings.favorites = previous; this.plugin.settings.vocabularyBooks = previousBooks; this.plugin.settings.favoritesMigrationVersion = 0; throw error;
            }
        }
        this.publish(false);
        await this.refreshDefinitions();
    }
    /** Hydrate transient details from the selected dictionary, retaining a lightweight offline fallback. */
    async refreshDefinitions(): Promise<void> {
        const revision = ++this.hydration, records = [...this.all()]; let next = 0;
        const worker = async () => {
            while (next < records.length && revision === this.hydration) {
                const record = records[next++];
                if (!this.plugin.settings.mdxPath) continue;
                try {
                    const result = await this.plugin.mdxService.lookup(record.word);
                    for (const article of result.articles) {
                        const entry = mdxLexical(document, article);
                        if (entry && (!record.dictionaryId || entry.identity?.dictionaryId === record.dictionaryId)
                            && (!record.entryId || entry.identity?.entryId === record.entryId)) { this.resolved.set(record.id, entry); break; }
                    }
                } catch { /* Bookmarks still highlight by headword when their dictionary is unavailable. */ }
            }
        };
        await Promise.all(Array.from({ length: Math.min(4, records.length) }, worker));
        if (revision === this.hydration) this.publish();
    }
}

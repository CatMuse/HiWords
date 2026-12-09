import { lexicalContentOf, lexicalDefinition, type LexicalEntry } from './types';
import { buildStudyKey } from '../utils/study-key';
import type { WordDefinition } from '../utils/types';

export const FAVORITES_SOURCE = 'hiwords:bookmarks';
export interface FavoriteBookmark {
    id: string; word: string; language: string; itemType: 'word' | 'phrase' | 'term';
    dictionaryId?: string; entryId?: string; dictionaryPath?: string;
    aliases?: string[]; summary: string; collectedAt: string;
}
export const favoriteCardId = (entry: LexicalEntry) => `dict:${entry.identity?.dictionaryId || 'local'}:${entry.identity?.entryId || entry.id}`;
export const bookmarkStudyKey = (item: Pick<FavoriteBookmark, 'word' | 'language' | 'itemType'>) => buildStudyKey({ word: item.word, language: item.language, type: item.itemType });
export function bookmarkOf(entry: LexicalEntry, dictionaryPath?: string): FavoriteBookmark {
    return { id: favoriteCardId(entry), word: entry.text, language: entry.language, itemType: entry.itemType,
        dictionaryId: entry.identity?.dictionaryId, entryId: entry.identity?.entryId, dictionaryPath,
        aliases: entry.aliases?.slice(), summary: lexicalDefinition(entry).slice(0, 1200), collectedAt: new Date().toISOString() };
}
export function normalizeBookmarks(value: unknown): FavoriteBookmark[] {
    if (!Array.isArray(value)) return [];
    const result = new Map<string, FavoriteBookmark>();
    for (const item of value) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.word !== 'string' || !item.word.trim()
            || typeof item.language !== 'string' || !['word', 'phrase', 'term'].includes(item.itemType) || typeof item.collectedAt !== 'string') continue;
        const record: FavoriteBookmark = { id: item.id, word: item.word, language: item.language, itemType: item.itemType, collectedAt: item.collectedAt, summary: typeof item.summary === 'string' ? item.summary.slice(0, 1200) : '' };
        for (const key of ['dictionaryId', 'entryId', 'dictionaryPath'] as const) if (typeof item[key] === 'string') record[key] = item[key];
        if (Array.isArray(item.aliases)) record.aliases = item.aliases.filter((a: unknown): a is string => typeof a === 'string' && !!a.trim());
        const key = bookmarkStudyKey(record)!;
        if (!result.has(key)) result.set(key, record);
    }
    return [...result.values()];
}
export function bookmarkDefinition(record: FavoriteBookmark, entry?: LexicalEntry): WordDefinition {
    const data = entry ? lexicalContentOf(entry) : { language: record.language, translationLanguage: 'zh-CN', itemType: record.itemType,
        meanings: [{ id: `${record.id}:summary`, partsOfSpeech: ['unknown' as const], translation: record.summary || record.word }] };
    return { word: record.word, language: record.language, type: record.itemType, studyKey: bookmarkStudyKey(record),
        aliases: entry?.aliases || record.aliases, definition: entry ? lexicalDefinition(entry) : record.summary,
        source: FAVORITES_SOURCE, nodeId: record.id, favorite: true, bookmarkOnly: true,
        cardKind: 'language.word', card: { id: record.id, title: record.word, aliases: record.aliases, data } };
}
export function favoriteEntryOf(definition: WordDefinition): LexicalEntry | undefined {
    if (definition.cardKind && definition.cardKind !== 'language.word') return;
    if (definition.cardKind === 'language.word' && definition.card) return { ...definition.card.data as LexicalEntry, id: definition.card.id, text: definition.word, aliases: definition.aliases };
    if (!definition.word.trim()) return;
    return { id: definition.studyKey || definition.word, text: definition.word, aliases: definition.aliases, language: definition.language || 'en', translationLanguage: 'zh-CN',
        itemType: definition.type === 'phrase' || definition.type === 'term' ? definition.type : 'word',
        meanings: [{ id: 'summary', partsOfSpeech: ['unknown'], translation: definition.definition || definition.word }] };
}

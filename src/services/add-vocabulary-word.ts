import { isLexicalContent, validateLexicalContent } from '../lexical/validation';
import { lexicalContentOf, LexicalEntry } from '../lexical/types';
import { TFile } from 'obsidian';
import type HiWordsPlugin from '../../main';
import { createEmptyWordCard, parseHiWordsEditorDocument, serializeHiWordsPack } from '../editor/hiwords-document';
import { WORD_CARD_KIND } from '../schema/hiwords';
import type { HiWordsPack, HiWordsWordCard } from '../schema/hiwords';


export interface NewVocabularyWord { word: string; definition: string; aliases?: string[]; lexical?: LexicalEntry; originalDefinition?: string }

export function appendWordCard(pack: HiWordsPack, input: NewVocabularyWord): HiWordsWordCard {
    if (pack.cardKind !== WORD_CARD_KIND) throw new Error('Choose a word vocabulary book.');
    const word = input.word.trim();
    if (!word) throw new Error('Enter a word.');
    const normalize = (value: string) => value.trim().toLocaleLowerCase();
    const normalized = normalize(word);
    const aliases = [...new Map((input.aliases || []).map(alias => [normalize(alias), alias.trim()]))]
        .filter(([key]) => key && key !== normalized).map(([, alias]) => alias);
    const incoming = new Set([normalized, ...aliases.map(normalize)]);
    if (pack.cards.some(card => [card.title, ...(card.aliases || [])].some(value => incoming.has(normalize(value))))) {
        throw new Error('This word already exists in the selected vocabulary book.');
    }
    const card = createEmptyWordCard();
    card.title = word;
    card.aliases = aliases;
    if (input.lexical && input.lexical.text === word) {
        card.data = JSON.parse(JSON.stringify(lexicalContentOf(input.lexical)));
        if (input.originalDefinition !== undefined && input.definition !== input.originalDefinition) {
            // The compact field combines senses, so an edit becomes one user-authored meaning.
            // Preserve unrelated dictionary content without attributing the edit to its source.
            const meaning = createEmptyWordCard().data.meanings[0];
            meaning.translation = input.definition.trim() || undefined;
            card.data.meanings = [meaning];
            for (const example of [...(card.data.examples || []), ...(card.data.phrases || []).flatMap(phrase => phrase.examples || [])]) {
                delete example.meaningId;
            }
        }
    } else {
        card.data.language = /[\u4e00-\u9fff]/.test(word) ? 'zh' : 'en';
        card.data.itemType = /\s/.test(word) ? 'phrase' : 'word';
        card.data.meanings[0].translation = input.definition.trim() || undefined;
    }
    if (!isLexicalContent(card.data)) throw new Error('Invalid vocabulary content.');
    const issues = validateLexicalContent(card.data);
    if (issues.length) throw new Error(issues[0].message);
    pack.cards.push(card);
    return card;
}

export async function getAddableVocabularyBooks(plugin: HiWordsPlugin) {
    const books = plugin.settings.vocabularyBooks.filter(book => book.enabled);
    const available = await Promise.all(books.map(async book => {
        const file = plugin.app.vault.getAbstractFileByPath(book.path);
        if (!(file instanceof TFile)) return null;
        if (file.extension === 'canvas') return book;
        if (file.extension !== 'hiwords') return null;
        try {
            const document = parseHiWordsEditorDocument(await plugin.app.vault.read(file));
            return document.kind === 'hiwords' && document.pack.cardKind === WORD_CARD_KIND ? book : null;
        } catch { return null; }
    }));
    return available.filter((book): book is typeof books[number] => book !== null);
}

export async function addVocabularyWord(plugin: HiWordsPlugin, path: string, input: NewVocabularyWord, color?: number): Promise<boolean> {
    if (!plugin.settings.vocabularyBooks.some(book => book.enabled && book.path === path)) return false;
    if (path.endsWith('.canvas')) return plugin.vocabularyManager.addWordToCanvas(path, input.word, input.definition, color, input.aliases);
    if (!path.endsWith('.hiwords')) return false;
    const file = plugin.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;
    const editor = plugin.app.workspace.getLeavesOfType('hi-words-file-editor')
        .map(leaf => leaf.view as unknown as { file?: TFile; appendVocabularyWord?: (input: NewVocabularyWord) => Promise<boolean> })
        .find(view => view.file?.path === path && view.appendVocabularyWord);
    if (editor?.appendVocabularyWord) return editor.appendVocabularyWord(input);
    // Read the latest file inside the atomic mutation, preserving concurrent additions.
    await plugin.app.vault.process(file, data => {
        const document = parseHiWordsEditorDocument(data);
        if (document.kind !== 'hiwords') throw new Error(document.message);
        appendWordCard(document.pack, input);
        return serializeHiWordsPack(document.pack);
    });
    await plugin.vocabularyManager.reloadVocabularyBook(path);
    plugin.refreshHighlighter();
    return true;
}

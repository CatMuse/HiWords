import { renderWordPronunciations } from './word-card-renderer';
import { DictionaryLearningControls } from './dictionary-learning-controls';
import { mdxLexical } from '../dictionary/mdx-lexical';
import type { LexicalEntry } from '../lexical/types';
import type { MdxResult } from '../dictionary/mdx-service';
import { Component, setIcon } from 'obsidian';
import type HiWordsPlugin from '../../main';
import { TranslationService } from '../services/translation-service';
import { translationDefinition } from '../services/translation-result';
import type { TranslationResult } from '../services/translation-result';
import { parseDetailedTranslationResult } from '../services/detailed-translation-result';
import { dictText } from '../dictionary/text';
import { playWordTTS } from '../utils/tts';
import { renderAiTranslationResult } from './ai-translation-result';
import { aiDetailPosition } from './ai-detail-position';
import { registerAiDetailInteractions } from './ai-detail-interactions';
import { DictionaryDetailTab } from './dictionary-detail-tab';

export interface AiDetailContext {
    document: Document; owner?: object; sourcePath?: string; sentence: string; baseDefinition?: string; isCurrent: () => boolean;
    hostRect?: () => { left: number; top: number; right: number; bottom: number };
}
export type WordDetailTab = 'dictionary' | 'ai';
let panelId = 0;

/** Shared floating details. Offline lookup and explicit AI requests have separate lifecycles. */
export class AiDetailPanel extends Component {
    private root?: HTMLElement;
    private listeners?: Component;
    private revision = 0;
    private context?: AiDetailContext;
    private key = '';
    private selectTab?: (tab: WordDetailTab) => void;
    private service: TranslationService;
    constructor(private plugin: HiWordsPlugin) {
        super(); this.service = new TranslationService(plugin.settings, () => plugin.getAIAPIKey());
    }
    onload(): void {
        this.registerEvent(this.plugin.app.workspace.on('active-leaf-change', () => this.close()));
        this.registerEvent(this.plugin.app.workspace.on('file-open', () => this.close()));
    }
    contains(target: Node): boolean { return !!this.root?.contains(target); }
    closeForOwner(owner: object): void {
        if (this.context?.owner === owner && !this.context.isCurrent()) this.close();
    }
    open(text: string, context: AiDetailContext, initialTab: WordDetailTab = 'ai', seed?: MdxResult): void {
        const key = JSON.stringify([text, context.sentence]);
        if (this.root && this.key === key && this.context?.document === context.document && this.context.isCurrent() && context.isCurrent()) {
            this.selectTab?.(initialTab); return;
        }
        this.close(); this.service.updateSettings(this.plugin.settings); this.key = key; this.context = context;
        const doc = context.document, win = doc.defaultView;
        if (!win || !context.isCurrent()) return;
        const root = doc.createDocumentFragment().createDiv({ cls: 'hi-words-ai-detail-panel hi-words-detail-panel' }); this.root = root;
        const id = `hi-words-detail-${++panelId}`;
        root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'false'); root.setAttribute('aria-labelledby', `${id}-title`);
        const listeners = new Component(); this.addChild(listeners); this.listeners = listeners;
        const current = () => this.root === root && context.isCurrent();
        const header = root.createDiv({ cls: 'hi-words-ai-detail-header' });
        const back = header.createEl('button', { cls: 'hi-words-card-action hi-words-detail-back', attr: { type: 'button', 'aria-label': dictText('back') } });
        back.hidden = true; setIcon(back, 'arrow-left');
        const heading = header.createDiv({ cls: 'hi-words-ai-detail-heading' });
        const source = heading.createDiv({ cls: 'hi-words-ai-detail-source', text, attr: { id: `${id}-title` } });
        const phonetics = heading.createSpan({ cls: 'hi-words-detail-phonetics' });
        const actions = header.createDiv({ cls: 'hi-words-word-popover-actions' });
        const add = actions.createEl('button', { cls: 'hi-words-card-action', attr: { type: 'button', 'aria-label': dictText('addToVocabulary') } });
        add.disabled = true; setIcon(add, 'book-plus');
        const close = actions.createEl('button', { cls: 'hi-words-card-action hi-words-ai-detail-close', attr: { type: 'button', 'aria-label': dictText('close') } }); setIcon(close, 'x');
        const tabList = root.createDiv({ cls: 'hi-words-detail-tabs', attr: { role: 'tablist', 'aria-label': dictText('wordDetails') } });
        const buttons = {} as Record<WordDetailTab, HTMLButtonElement>;
        for (const tab of ['dictionary', 'ai'] as const) buttons[tab] = tabList.createEl('button', {
            cls: `hi-words-detail-tab hi-words-detail-tab-${tab}`, text: dictText(tab === 'dictionary' ? 'dictionaryDetails' : 'aiDetailAction'),
            attr: { type: 'button', role: 'tab', id: `${id}-${tab}-tab`, 'aria-controls': `${id}-${tab}` },
        });
        const dictionaryPane = root.createDiv({ cls: 'hi-words-dictionary-detail-body', attr: { role: 'tabpanel', id: `${id}-dictionary`, 'aria-labelledby': `${id}-dictionary-tab` } });
        const aiPane = root.createDiv({ cls: 'hi-words-detail-ai-pane', attr: { role: 'tabpanel', id: `${id}-ai`, 'aria-labelledby': `${id}-ai-tab` } });
        const sentence = context.sentence.trim().slice(0, 1000);
        if (sentence) {
            const readingContext = aiPane.createEl('details', { cls: 'hi-words-ai-reading-context' });
            readingContext.createEl('summary', { text: dictText('readingContext') });
            readingContext.createDiv({ cls: 'hi-words-ai-reading-sentence', text: sentence });
        }
        const summary = context.baseDefinition ? aiPane.createDiv({ cls: 'hi-words-ai-detail-summary', text: context.baseDefinition }) : undefined;
        const body = aiPane.createDiv({ cls: 'hi-words-ai-detail-body' });
        let word = text, tab: WordDetailTab = initialTab, dictionaryDefinition = '', definition = '', busy = false;
        let dictionaryEntry: LexicalEntry | undefined;
        let lexical: LexicalEntry | undefined, aiStarted = '', dictionaryStarted = false, historyAvailable = false;
        const aiCache = new Map<string, { result: TranslationResult; scroll: number }>();
        const pronounce = (variant: 'us' | 'uk') => playWordTTS(this.plugin, word, variant).catch(error => console.error('HiWords pronunciation failed:', error));
        const updateActions = () => {
            const existing = this.plugin.vocabularyManager?.getDefinition?.(word);
            const saved = !!existing && !existing.bookmarkOnly;
            add.disabled = !(tab === 'dictionary' ? dictionaryDefinition : definition) || saved;
            add.setAttribute('aria-label', dictText(saved ? 'inVocabulary' : 'addToVocabulary')); back.hidden = tab !== 'dictionary' || !historyAvailable; };
        const showAiResult = (result: TranslationResult, scroll = 0) => {
            renderAiTranslationResult(body, result); body.scrollTop = scroll;
            if (result.kind === 'word') renderWordPronunciations(phonetics, result, this.plugin.settings.pronunciationVariant || 'us', pronounce);
            if (summary) summary.hidden = word !== text || result.kind !== 'text';
            lexical = result.kind === 'word' ? result : undefined;
            definition = translationDefinition(result) || (word === text ? context.baseDefinition : '') || ''; updateActions();
        };
        const resetWord = (next: string) => {
            if (word === next) return;
            const cached = aiCache.get(word); if (cached) cached.scroll = body.scrollTop;
            word = next; source.textContent = word; phonetics.empty(); this.revision++; this.service.abort();
            busy = false; aiStarted = ''; definition = ''; dictionaryDefinition = ''; dictionaryEntry = undefined; lexical = undefined; body.empty();
            if (summary) summary.hidden = true;
            updateActions();
        };
        let learning: DictionaryLearningControls | undefined;
        const dictionary = new DictionaryDetailTab(this.plugin, dictionaryPane, {
            current, navigate: resetWord, pronunciationTarget: phonetics, onPronunciationClick: pronounce,
            result: result => {
                if (learning) { listeners.removeChild(learning); learning = undefined; }
                if (!this.plugin.favoritesService || !result.articles[0]) return;
                const entry = mdxLexical(doc, result.articles[0]); if (!entry) return;
                dictionaryEntry = entry;
                learning = new DictionaryLearningControls(this.plugin, entry, actions, { current,
                    reading: { text: context.sentence, selectedText: text, source: context.sourcePath || '' } });
                listeners.addChild(learning); add.hidden = false;
            },
            ready: (headword, value) => { resetWord(headword); dictionaryDefinition = value; updateActions(); },
            history: available => { historyAvailable = available; updateActions(); },
        });
        listeners.addChild(dictionary);
        const loadAi = async () => {
            if (busy || !current()) return;
            const requestedWord = word, cached = aiCache.get(word); aiStarted = word;
            if (cached) { showAiResult(cached.result, cached.scroll); return; }
            busy = true; definition = ''; lexical = undefined; updateActions(); body.empty();
            body.createDiv({ cls: 'hi-words-ai-detail-loading', text: dictText('aiGenerating') });
            const revision = ++this.revision;
            const valid = () => this.revision === revision && current() && word === requestedWord;
            try {
                const raw = await this.service.translateDetailed(requestedWord, context.sentence);
                if (!valid()) return;
                const result = parseDetailedTranslationResult(raw, requestedWord, { ...this.plugin.settings.aiService, translationLanguage: this.plugin.settings.selectionTranslate.targetLang });
                if (!result) { this.service.clearCache(); throw new Error(dictText('aiInvalidDetails')); }
                if (aiCache.size >= 8) aiCache.delete(aiCache.keys().next().value as string);
                aiCache.set(word, { result, scroll: 0 }); showAiResult(result);
            } catch (error) {
                if (!valid()) return;
                body.empty(); body.createDiv({ cls: 'hi-words-ai-detail-error', text: error instanceof Error ? error.message : dictText('aiFailed') });
                const retry = body.createEl('button', { text: dictText('retry') });
                retry.addEventListener('click', () => { void loadAi(); });
            } finally { if (this.revision === revision) busy = false; }
        };
        this.selectTab = selected => {
            if (!current()) return;
            tab = selected; add.hidden = false; if (learning) actions.querySelectorAll<HTMLElement>('.hi-words-favorite-button').forEach(e => e.hidden = tab !== 'dictionary'); dictionaryPane.hidden = tab !== 'dictionary'; aiPane.hidden = tab !== 'ai';
            for (const name of ['dictionary', 'ai'] as const) {
                buttons[name].setAttribute('aria-selected', String(name === tab)); buttons[name].setAttribute('tabindex', name === tab ? '0' : '-1');
            }
            updateActions();
            if (tab === 'dictionary' && !dictionaryStarted) { dictionaryStarted = true; void dictionary.show(word, seed); }
            if (tab === 'ai' && aiStarted !== word) void loadAi();
        };
        for (const name of ['dictionary', 'ai'] as const) {
            listeners.registerDomEvent(buttons[name], 'click', () => this.selectTab?.(name));
            listeners.registerDomEvent(buttons[name], 'keydown', event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === 'Home' ? 'dictionary' : event.key === 'End' ? 'ai' : name === 'dictionary' ? 'ai' : 'dictionary';
                this.selectTab?.(next); buttons[next].focus();
            });
        }
        listeners.registerDomEvent(back, 'click', () => dictionary.back());
        listeners.registerDomEvent(add, 'click', () => {
            if (!current()) return;
            const value = tab === 'dictionary' ? dictionaryDefinition : definition;
            const selected = tab === 'dictionary' ? dictionaryPane.querySelector<HTMLIFrameElement>('iframe')?.contentDocument?.getSelection()?.toString().trim() : '';
            if (value) this.plugin.addOrEditWord(word, context.sentence, selected || value, tab === 'ai' ? lexical : dictionaryEntry);
        });
        root.addEventListener('mousedown', event => event.stopPropagation()); doc.body.appendChild(root);
        const place = registerAiDetailInteractions(listeners, doc, root, header);
        listeners.registerDomEvent(close, 'click', () => this.close()); close.focus();
        const position = () => {
            const host = context.hostRect?.() || { left: 0, top: 70, right: win.innerWidth, bottom: win.innerHeight - 24 };
            place(aiDetailPosition(host, { width: win.innerWidth, height: win.innerHeight }));
        };
        position(); listeners.registerDomEvent(win, 'resize', position);
        listeners.registerDomEvent(doc, 'keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); this.close(); } });
        this.selectTab(initialTab);
    }
    close(): void {
        this.revision++; this.service.abort(); this.root?.remove(); this.root = undefined; this.context = undefined; this.selectTab = undefined;
        if (this.listeners) { this.removeChild(this.listeners); this.listeners = undefined; }
    }
    onunload(): void { this.close(); }
}

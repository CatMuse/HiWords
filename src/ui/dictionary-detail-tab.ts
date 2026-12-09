import { mdxLexical } from '../dictionary/mdx-lexical';
import { lexicalDefinition, lexicalContentOf } from '../lexical/types';
import { renderWordCard } from './word-card-renderer';
import { Component } from 'obsidian';
import type HiWordsPlugin from '../../main';
import type { MdxResult } from '../dictionary/mdx-service';
import { dictText } from '../dictionary/text';
import { renderMdxResult } from './mdx-result';

/** Offline tab with bounded navigation history and independent iframe scroll positions. */
export class DictionaryDetailTab extends Component {
    private revision = 0;
    private history: string[] = [];
    private word = '';
    private cache = new Map<string, { result: MdxResult; scroll: number }>();
    private articleListeners?: Component;
    constructor(private plugin: HiWordsPlugin, private body: HTMLElement, private options: {
        pronunciationTarget?: HTMLElement; onPronunciationClick?: (variant: 'us' | 'uk') => void | Promise<void>;
        current: () => boolean; navigate: (word: string) => void;
        ready: (word: string, definition: string) => void; result?: (result: MdxResult) => void; history: (available: boolean) => void;
    }) { super(); }
    back(): void {
        const previous = this.history.pop();
        if (previous) void this.show(previous, undefined, false);
    }
    async show(word: string, seed?: MdxResult, pushHistory = true): Promise<void> {
        const previous = this.cache.get(this.word);
        const frame = this.body.querySelector<HTMLIFrameElement>('iframe');
        if (previous) previous.scroll = frame?.contentDocument?.scrollingElement?.scrollTop ?? this.body.scrollTop;
        if (pushHistory && this.word && word !== this.word) { this.history.push(this.word); if (this.history.length > 20) this.history.shift(); }
        this.word = word; this.options.navigate(word); this.options.history(this.history.length > 0);
        if (this.articleListeners) { this.removeChild(this.articleListeners); this.articleListeners = undefined; }
        const revision = ++this.revision;
        const current = () => revision === this.revision && this.options.current();
        this.body.empty(); this.body.createDiv({ text: dictText('loading') });
        try {
            if (!seed && !this.plugin.settings.mdxPath) {
                this.body.empty(); this.body.createDiv({ text: dictText('dictionaryUnavailable') }); return;
            }
            const cached = this.cache.get(word);
            const result = seed || cached?.result || await this.plugin.mdxService.lookup(word);
            if (!current()) return;
            this.body.empty();
            if (!result.articles.length) { this.body.createDiv({ text: dictText('dictionaryMiss') }); return; }
            if (!cached) {
                if (this.cache.size >= 8) this.cache.delete(this.cache.keys().next().value as string);
                this.cache.set(word, { result, scroll: 0 });
            }
            const listeners = new Component(); this.addChild(listeners); this.articleListeners = listeners;
            const entries = typeof this.body.ownerDocument?.createElement === 'function' ? result.articles.map(article => mdxLexical(this.body.ownerDocument, article)) : [];
            if (entries.length && entries.every(entry => !!entry)) {
                let content = this.body;
                if (entries.length > 1) {
                    const select = this.body.createEl('select', { attr: { 'aria-label': dictText('candidates') } });
                    result.articles.forEach((article, index) => select.createEl('option', { value: String(index), text: article.label || article.word }));
                    content = this.body.createDiv();
                    listeners.registerDomEvent(select, 'change', () => showEntry(Number(select.value)));
                }
                const showEntry = (index: number) => {
                    if (!current()) return;
                    const entry = entries[index]!;
                    this.options.ready(entry.text, lexicalDefinition(entry));
                    renderWordCard(content, { word: entry.text, definition: lexicalDefinition(entry), source: '', nodeId: entry.id,
                        cardKind: 'language.word', card: { id: entry.id, title: entry.text, data: lexicalContentOf(entry) } },
                        { mode: 'sidebar', pronunciationTarget: this.options.pronunciationTarget, onPronunciationClick: this.options.onPronunciationClick, pronunciationVariant: this.plugin.settings.pronunciationVariant, onNavigate: word => { void this.show(word); } });
                    this.body.scrollTop = cached?.scroll || 0;
                    this.options.result?.({ ...result, articles: [result.articles[index]] });
                };
                showEntry(0);
                return;
            }
            renderMdxResult(this.body, result, listeners, {
                current, ready: (word, definition, article) => { this.options.ready(word, definition); this.options.result?.({ ...result, articles: article ? [article] : result.articles.filter(a => a.word === word) }); }, navigate: next => { void this.show(next); },
                reposition: () => {}, fill: true, scrollTop: cached?.scroll || 0,
            });
        } catch (error) {
            if (!current()) return;
            this.body.empty(); this.body.createDiv({ cls: 'hi-words-ai-detail-error', text: error instanceof Error ? error.message : dictText('dictionaryMiss') });
            const retry = this.body.createEl('button', { text: dictText('retry') });
            retry.addEventListener('click', () => { void this.show(word, undefined, false); });
        }
    }
    onunload(): void { this.revision++; this.cache.clear(); }
}

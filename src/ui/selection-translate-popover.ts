import { DictionaryLearningControls } from './dictionary-learning-controls';
import { mdxLexical } from '../dictionary/mdx-lexical';
import type { LexicalEntry } from '../lexical/types';
import { createWordPopoverShell, positionWordPopover } from './word-popover-shell';
import { playWordTTS } from '../utils/tts';
import { selectedWord } from '../dictionary/hidict';
import { prepareSelectionText } from '../utils/selection-text';
import { resolveSelection } from '../dictionary/selection-lookup';
import { dictText } from '../dictionary/text';
import { renderHidictResult } from './hidict-result';
import { mdxSelection } from '../dictionary/mdx-reader';
import { renderMdxPreview } from './mdx-preview';
import type { MdxResult } from '../dictionary/mdx-service';
import type { AiDetailContext } from './ai-detail-panel';
import { AiDetailPanel } from './ai-detail-panel';
import { parseTranslationResult, translationDefinition } from '../services/translation-result';
import type { PopoverContext } from './popover-context';
import { Component, MarkdownView, View, setIcon } from 'obsidian';
import HiWordsPlugin from '../../main';
import { TranslationService } from '../services/translation-service';
import { t } from '../i18n';
import { extractSentenceFromEditorMultiline, extractSentenceFromSelection } from '../utils/sentence-extractor';

/**
 * 划词查询与翻译浮窗组件
 * 监听用户选中文本，弹出翻译浮窗，支持翻译结果展示和添加到生词本
 */
export class SelectionTranslatePopover extends Component {
    private plugin: HiWordsPlugin;
    private translationService: TranslationService;
    private detailPanel?: AiDetailPanel;
    private externalContext?: PopoverContext;
    private requestRevision = 0;
    private externalListeners?: Component;
    private currentMdx?: MdxResult;
    private readingSource = '';
    private readingSelected = '';
    private learningControls?: DictionaryLearningControls;
    private activePopover: HTMLElement | null = null;
    private debounceTimer: number | null = null;
    private currentTranslateText = '';
    private isTranslating = false;
    private static readonly DEBOUNCE_MS = 300;

    constructor(plugin: HiWordsPlugin) {
        super();
        this.plugin = plugin;
        this.translationService = new TranslationService(plugin.settings, () => plugin.getAIAPIKey());
    }

    onload() {
        this.registerEvent(this.plugin.app.workspace.on('file-open', () => this.removePopover()));
        this.registerDomEvent(activeDocument, 'mouseup', (event: MouseEvent) => {
            this.handleMouseUp(event);
        });
        this.registerDomEvent(activeDocument, 'mousedown', (event: MouseEvent) => {
            if (this.activePopover && !this.activePopover.contains(event.target as Node)) {
                this.removePopover();
            }
        });
        this.registerDomEvent(window, 'scroll', () => this.removePopover(), { passive: true });
        this.registerDomEvent(window, 'resize', () => this.removePopover());
        this.registerDomEvent(activeDocument, 'keydown', (event: KeyboardEvent) => {
            if (event.key === 'Escape' && this.activePopover) {
                this.removePopover();
            }
        });
    }

    updateSettings() {
        this.translationService.updateSettings(this.plugin.settings);
        this.detailPanel?.close();
        this.removePopover();
    }

    showSelection(text: string, context: PopoverContext): void {
        const cleanText = prepareSelectionText(text);
        if (!cleanText) return;
        text = cleanText;
        if (!this.canLookup(text) || !context.isCurrent()) return;
        if (!text.trim() || text.length > 500) return;
        if (this.externalContext?.owner === context.owner && this.externalContext.sourcePath === context.sourcePath
            && this.currentTranslateText === text.trim() && this.activePopover) return;
        this.showPopover(text.trim(), context.rect, context);
    }

    /** Shared explicit entry for lookup and already-collected reading words. */
    openAIExplanation(text: string, context: AiDetailContext, seed?: MdxResult): void {
        this.openWordDetails(text, context, seed, 'ai');
    }

    openWordDetails(text: string, context: AiDetailContext, seed?: MdxResult, tab: 'dictionary' | 'ai' = 'dictionary'): void {
        const cleanText = prepareSelectionText(text);
        if (!cleanText || !context.isCurrent()) return;
        closeReadingPopover(context.document);
        if (!this.detailPanel) {
            this.detailPanel = new AiDetailPanel(this.plugin);
            this.addChild(this.detailPanel);
        }
        this.removePopover();
        this.detailPanel.open(cleanText, context, tab, seed);
    }

    private canLookup(text: string): boolean {
        const cleanText = prepareSelectionText(text);
        return !!cleanText && (this.plugin.settings.selectionTranslate.enabled || this.dictionarySelection(cleanText));
    }

    private dictionarySelection(text: string): boolean {
        return this.plugin.settings.mdxPath ? !!mdxSelection(text) : !!(this.plugin.settings.hidictPath && selectedWord(text));
    }

    closeForOwner(owner: object): void {
        this.detailPanel?.closeForOwner(owner);
        if (this.externalContext?.owner === owner) this.removePopover();
    }

    private handleMouseUp(event: MouseEvent) {
        if ((event.target as Element)?.closest?.('.hi-words-word-popover,.hi-words-detail-panel,.hi-words-file-editor,.modal,.hi-words-library')) return;
        if (!this.plugin.settings.selectionTranslate.enabled && !this.plugin.settings.hidictPath && !this.plugin.settings.mdxPath) {
            return;
        }
        if (this.detailPanel?.contains(event.target as Node) || (this.activePopover && this.activePopover.contains(event.target as Node))) {
            return;
        }
        if (this.debounceTimer !== null) {
            window.clearTimeout(this.debounceTimer);
        }

        this.debounceTimer = window.setTimeout(() => {
            this.debounceTimer = null;
            this.tryShowPopover(event);
        }, SelectionTranslatePopover.DEBOUNCE_MS);
    }

    private tryShowPopover(event: MouseEvent) {
        const selectedText = prepareSelectionText(this.getSelectedText());
        if (!selectedText || !this.canLookup(selectedText) || selectedText.length > 500) {
            return;
        }
        const target = event.target as HTMLElement;
        if (target?.closest?.('.hi-words-highlight')) {
            return;
        }
        if (this.currentTranslateText === selectedText && this.activePopover) {
            return;
        }

        this.currentTranslateText = selectedText;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return;

        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (rect.width < 2 && rect.height < 2) return;
        this.showPopover(selectedText, rect);
    }

    private getSelectedText(): string {
        const activeView = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
        const editor = activeView?.editor;
        const viewMode = activeView?.getMode();

        if (editor && viewMode === 'source') {
            return editor.getSelection().trim();
        }
        const selection = window.getSelection();
        return selection?.toString().trim() || '';
    }

    private getSentence(): string {
        const activeView = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
        const editor = activeView?.editor;
        const viewMode = activeView?.getMode();

        if (editor && viewMode === 'source') {
            return extractSentenceFromEditorMultiline(editor);
        }

        return extractSentenceFromSelection(window.getSelection());
    }

    private showPopover(text: string, rect: PopoverContext['rect'], context?: PopoverContext) {
        this.removePopover();
        const document = context?.document || activeDocument;
        claimReadingPopover(document, this, 'lookup', () => this.removePopover());
        this.previewDocument = document;

        this.externalContext = context;
        this.readingSelected = text;
        this.readingSource = context?.sourcePath || this.plugin.app.workspace.getActiveFile()?.path || '';
        if (!context) {
            const node = activeDocument.getSelection()?.anchorNode;
            const element = node?.nodeType === 1 ? node as Element : node?.parentElement;
            const page = element?.closest('.page[data-page-number]')?.getAttribute('data-page-number');
            if (page && /\.pdf$/i.test(this.readingSource)) this.readingSource += `#page=${page}`;
        }
        const sentence = context?.sentence ?? this.getSentence();
        const doc = context?.document || activeDocument;
        const win = doc.defaultView!;
        const dictionaryMode = this.dictionarySelection(text);
        const shell = createWordPopoverShell(doc, text, dictionaryMode ? 'dictionary' : 'translation');
        const { root: popover, title: titleEl, actions: actionsEl } = shell;
        popover.classList.add('hi-words-translate-popover');
        if (dictionaryMode) popover.classList.add('hi-words-hidict-popover');
        titleEl.classList.add('hi-words-translate-title');

        let resultWord = text;
        let resultLexical: LexicalEntry | undefined;
        let resultDefinition = '';
        const view = this.plugin.app?.workspace.getActiveViewOfType(View);
        const hostRect = context?.hostRect || (view?.containerEl ? () => view.containerEl.getBoundingClientRect() : undefined);
        const detailContext = (): AiDetailContext => ({ document: doc, owner: context?.owner, sentence, sourcePath: this.readingSource, baseDefinition: resultDefinition,
            isCurrent: context?.isCurrent || (() => !view || this.plugin.app.workspace.getActiveViewOfType(View) === view), hostRect });
        if (!dictionaryMode) {
            const aiBtn = actionsEl.createEl('button', { cls: 'hi-words-translate-btn hi-words-ai-detail-button', attr: { 'aria-label': dictText('aiDetailAction') } });
            setIcon(aiBtn, 'sparkles');
            aiBtn.addEventListener('click', event => {
                event.stopPropagation();
                if (context && !context.isCurrent()) return;
                this.openAIExplanation(resultWord, detailContext(), this.currentMdx);
            });
        }
        const addBtn = actionsEl.createEl('button', { cls: 'hi-words-translate-btn hi-words-translate-btn-add', attr: { 'aria-label': dictText('add') } });
        addBtn.disabled = true;
        setIcon(addBtn, 'book-plus');
        addBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (context && !context.isCurrent()) return;
            if (!resultDefinition) return;
            this.removePopover();
            this.plugin.addOrEditWord(resultWord, sentence, resultDefinition, resultLexical);
        });
        const contentEl = shell.content;
        contentEl.classList.add('hi-words-translate-content');
        popover.appendChild(contentEl);
        if (dictionaryMode) {
            const details = shell.actions.createEl('button', { cls: 'hi-words-translate-btn hi-words-card-action hi-words-lookup-details', attr: { type: 'button', 'aria-label': dictText('details') } });
            setIcon(details, 'book-open');
            details.addEventListener('click', event => {
                event.preventDefault(); event.stopPropagation();
                this.openWordDetails(resultWord, detailContext(), this.currentMdx);
            });
        }
        const loadingEl = contentEl.createDiv({ cls: 'hi-words-translate-loading' });
        const spinnerEl = loadingEl.createDiv({ cls: 'hi-words-translate-spinner' });
        setIcon(spinnerEl, 'loader');
        loadingEl.createSpan({ text: dictionaryMode ? dictText('loading') : t('translate.translating') });
        popover.addEventListener('mousedown', (e) => e.stopPropagation());

        doc.body.appendChild(popover);
        if (context) {
            const listeners = new Component(); this.addChild(listeners); this.externalListeners = listeners;
            listeners.registerDomEvent(doc, 'mousedown', event => { if (!popover.contains(event.target as Node)) this.removePopover(); });
            listeners.registerDomEvent(doc, 'keydown', event => { if (event.key === 'Escape') this.removePopover(); });
            listeners.registerDomEvent(win, 'resize', () => this.removePopover());
        }
        const position = () => positionWordPopover(popover, rect, doc);

        this.activePopover = popover;
        position();
        void this.doTranslate(text, contentEl, (word, definition, lexical) => {
            resultLexical = lexical;
            resultWord = word; resultDefinition = definition; titleEl.textContent = word;
            addBtn.disabled = !definition;
            position();
        }, shell).then(position);
    }

    private async doTranslate(text: string, contentEl: HTMLElement, ready: (word: string, definition: string, lexical?: LexicalEntry) => void, shell: ReturnType<typeof createWordPopoverShell>, allowAi = true) {
        if (this.isTranslating) {
            this.translationService.abort();
        }

        this.isTranslating = true;
        this.currentMdx = undefined;
        const revision = ++this.requestRevision;
        const context = this.externalContext;
        const current = () => revision === this.requestRevision && contentEl.isConnected && (!context || context.isCurrent());
        try {
            const mdxMode = !!(this.plugin.settings.mdxPath && mdxSelection(text));
            if (mdxMode) {
                const result = await this.plugin.mdxService.lookup(mdxSelection(text)!);
                if (!current()) return;
                if (result.articles.length) {
                    contentEl.empty();
                    shell.root.classList.add('hi-words-mdx-preview-popover'); shell.setMode('dictionary');
                    const phoneticsContainer = shell.heading.querySelector<HTMLElement>('.hi-words-tooltip-title-phonetic')
                        || shell.heading.createSpan({ cls: 'hi-words-tooltip-title-phonetic' });
                    renderMdxPreview(contentEl, result, (preview, selected) => {
                        if (!current()) return;
                        this.currentMdx = selected;
                        const entry = this.plugin.favoritesService ? mdxLexical(contentEl.ownerDocument, selected.articles[0]) : null;
                        ready(preview.word, preview.definition, entry || undefined);
                        if (this.learningControls) { this.removeChild(this.learningControls); this.learningControls = undefined; }
                        const details = shell.actions.querySelector<HTMLElement>('.hi-words-lookup-details');
                        if (details) {
                            const baseWordOnly = !!preview.baseForms?.length && !preview.meanings?.length;
                            details.hidden = baseWordOnly;
                            details.style.display = baseWordOnly ? 'none' : '';
                        }
                        addButtonHidden(false);
                        if (entry && this.plugin.favoritesService) {
                            addButtonHidden(true);
                            this.learningControls = new DictionaryLearningControls(this.plugin, entry, shell.actions, {
                                current, reading: { text: context?.sentence || this.getSentence(), selectedText: this.readingSelected, source: this.readingSource },
                            });
                            this.addChild(this.learningControls);
                        }
                        function addButtonHidden(hidden: boolean) {
                            const add = shell.actions.querySelector<HTMLElement>('.hi-words-translate-btn-add'); if (add) { add.hidden = hidden; add.style.display = hidden ? 'none' : ''; }
                        }
                        shell.setPronunciation(() => { void playWordTTS(this.plugin, preview.word).catch(error => console.error('HiWords pronunciation failed:', error)); }, dictText('pronounce'));
                    }, this.plugin.settings.pronunciationVariant, word => {
                        if (!current()) return;
                        ready(word, ''); shell.setPronunciation();
                        phoneticsContainer.empty();
                        contentEl.empty(); contentEl.createDiv({ text: dictText('loading') });
                        void this.doTranslate(word, contentEl, ready, shell, false);
                    }, { phoneticsContainer, onPhonetic: shell.bindPronunciation });
                    return;
                }
            }
            const result = await resolveSelection(text, {
                dictionary: !this.plugin.settings.mdxPath && !!this.plugin.settings.hidictPath, ai: allowAi && this.plugin.settings.selectionTranslate.enabled, current,
                lookup: word => this.plugin.hidictService.lookup(word), translate: value => this.translationService.translate(value),
            });

            if (!current()) return;
            contentEl.empty();
            if (result.kind === 'dictionary') {
                const pronounce = (word: string, variant?: 'uk' | 'us') => {
                    if (!current()) return;
                    void playWordTTS(this.plugin, word, variant).catch(error => console.error('HiWords pronunciation failed:', error));
                };
                renderHidictResult(contentEl, result.entries, (entry, definition) => {
                    ready(entry.text, definition, entry);
                    shell.setPronunciation(() => pronounce(entry.text), dictText('pronounce'));
                }, { phoneticsContainer: shell.heading, onPhonetic: shell.bindPronunciation, pronunciationVariant: this.plugin.settings.pronunciationVariant });
            } else if (result.kind === 'translation') {
                const translated = parseTranslationResult(result.text, text, { ...this.plugin.settings.aiService, translationLanguage: this.plugin.settings.selectionTranslate.targetLang });
                shell.root.classList.remove('hi-words-hidict-popover');
                shell.setMode('translation'); shell.setPronunciation();
                const definition = translationDefinition(translated);
                contentEl.createDiv({ cls: 'hi-words-translate-result', text: definition || translated.kind === 'text' && translated.translation || result.text });
                ready(text, definition || '', translated.kind === 'word' ? translated : undefined);
            } else if (result.kind === 'miss') contentEl.createDiv({ text: dictText('miss') });
        } catch (error) {
            if (!current()) return;
            contentEl.empty();
            const errorEl = contentEl.createDiv({ cls: 'hi-words-translate-error' });
            const errorIconEl = errorEl.createDiv({ cls: 'hi-words-translate-error-icon' });
            setIcon(errorIconEl, 'alert-circle');
            errorEl.createSpan({ text: error instanceof Error ? error.message : t('translate.failed') });
        } finally {
            if (revision === this.requestRevision) this.isTranslating = false;
        }
    }

    private removePopover() {
        releaseReadingPopover(this.previewDocument, this);
        this.previewDocument = undefined;
        this.requestRevision++;
        this.currentMdx = undefined;
        if (this.learningControls) { this.removeChild(this.learningControls); this.learningControls = undefined; }
        if (this.externalListeners) { this.removeChild(this.externalListeners); this.externalListeners = undefined; }
        if (this.debounceTimer !== null) { window.clearTimeout(this.debounceTimer); this.debounceTimer = null; }
        this.externalContext = undefined;
        this.translationService.abort();
        this.isTranslating = false;
        if (this.activePopover && this.activePopover.parentNode) {
            this.activePopover.parentNode.removeChild(this.activePopover);
        }
        this.activePopover = null;
        this.currentTranslateText = '';
    }
    private previewDocument?: Document;

    onunload() {
        this.detailPanel?.close();
        this.removePopover();
        this.translationService.abort();
        if (this.debounceTimer !== null) {
            window.clearTimeout(this.debounceTimer);
        }
    }
}
import { claimReadingPopover, releaseReadingPopover, closeReadingPopover } from './reading-popover-session';

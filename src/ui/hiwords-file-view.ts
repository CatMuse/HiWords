import { applyLexicalDraft } from '../lexical/apply-draft';
import { lexicalFieldLabel } from '../editor/word-editor-layout';
import { editorCardPage } from '../editor/card-list';
import { dictText } from '../dictionary/text';
import { LEXICAL_FIELDS } from '../lexical/field-catalog';
import { appendWordCard } from '../services/add-vocabulary-word';
import type { NewVocabularyWord } from '../services/add-vocabulary-word';
import { Menu, Modal, normalizePath, Notice, setIcon, TextFileView, TFile, WorkspaceLeaf } from 'obsidian';
import type HiWordsPlugin from '../../main';
import {
    createDefaultFieldsForKind,
    createEmptyHiWordsPack,
    HiWordsEditorDocument,
    parseHiWordsEditorDocument,
    serializeHiWordsPack,
    validateHiWordsPack,
} from '../editor/hiwords-document';
import { HiWordsCard, HiWordsImage, HiWordsPack, isConceptCard, isPersonCard, isWordCard } from '../schema/hiwords';
import { generateKnowledgeCardDraft } from '../services/knowledge-card-generation-service';
import type { CardDisplaySection, WordDefinition } from '../utils';
import { cardTypeRegistry, getOrderedCardDisplaySections } from '../knowledge';
import {
    getHiWordsEditorModules,
    renderAddCustomContentControl,
    renderHiWordsCardEditor,
} from './hiwords-card-editor';
import type { HiWordsEditorModule } from './hiwords-card-editor';
import { renderWordCard } from './word-card-renderer';
import { FieldManagerModal } from './field-manager-modal';

export const HIWORDS_FILE_VIEW_TYPE = 'hi-words-file-editor';
const CARD_LIST_RENDER_LIMIT = 400;
const DEFAULT_EDITOR_SIDEBAR_WIDTH = 260;
const DEFAULT_EDITOR_PREVIEW_WIDTH = 320;
const MIN_EDITOR_SIDEBAR_WIDTH = 200;
const MAX_EDITOR_SIDEBAR_WIDTH = 360;
const MIN_EDITOR_PREVIEW_WIDTH = 280;
const MAX_EDITOR_PREVIEW_WIDTH = 520;
const MIN_EDITOR_CONTENT_WIDTH = 520;

type EditorResizeTarget = 'sidebar' | 'preview';

interface HiWordsAIDraft {
    cardId: string;
    card: HiWordsCard;
    original: string;
    policy?: string;
}

export class HiWordsFileView extends TextFileView {
    private plugin: HiWordsPlugin;
    private document: HiWordsEditorDocument = { kind: 'invalid', message: 'No file loaded.', original: '' };
    private selectedCardId: string | null = null;
    private query = '';
    private documentDirty = false;
    private refreshTimer: number | null = null;
    private validationEl: HTMLElement | null = null;
    private listEl: HTMLElement | null = null;
    private previewEl: HTMLElement | null = null;
    private inspectorEl: HTMLElement | null = null;
    private selectedModule: HiWordsEditorModule = 'word';
    private previewOpen = true;
    private previewOverlayOpen = false;
    private layoutObserver: ResizeObserver | null = null;
    private cardListPage = 0;
    private activeColumnResizeCleanup: (() => void) | null = null;
    private aiDraft: HiWordsAIDraft | null = null;
    private aiGeneratingCardId: string | null = null;
    private aiRequestId = 0;

    constructor(leaf: WorkspaceLeaf, plugin: HiWordsPlugin) {
        super(leaf);
        this.plugin = plugin;
        this.navigation = true;
        this.contentEl.addClass('hi-words-file-view');
        this.register(() => this.layoutObserver?.disconnect());
    }

    getViewType(): string {
        return HIWORDS_FILE_VIEW_TYPE;
    }

    getDisplayText(): string {
        return this.file?.basename || 'HiWords editor';
    }

    getIcon(): string {
        return 'file-pen';
    }

    focusCard(cardId: string): void {
        if (this.document.kind !== 'hiwords' || !this.document.pack.cards.some(card => card.id === cardId)) return;
        if (this.aiDraft && this.aiDraft.cardId !== cardId) this.discardAIDraft();
        this.selectedCardId = cardId;
        this.query = '';
        const search = this.contentEl.querySelector<HTMLInputElement>('.hi-words-file-search');
        if (search) search.value = '';
        const card = this.document.pack.cards.find(item => item.id === cardId);
        this.selectedModule = card ? getHiWordsEditorModules(this.document.pack.cardKind, this.document.pack.fields)[0]?.id || 'identity' : 'identity';
        this.renderCardList(true);
        this.renderSelectedCard();
    }

    async mutateVocabularyPack(mutation: (pack: HiWordsPack) => void): Promise<void> {
        if (this.document.kind !== 'hiwords') throw Error('Invalid vocabulary document.');
        const previous = JSON.parse(JSON.stringify(this.document.pack)) as HiWordsPack;
        const previousOriginal = this.document.original;
        try {
            mutation(this.document.pack);
            this.documentDirty = true;
            await this.save();
            this.render();
            await this.refreshVocabularyAfterSave();
        } catch (error) { this.document.pack = previous; this.document.original = previousOriginal; this.documentDirty = true; this.render(); throw error; }
    }

    async appendVocabularyWord(input: NewVocabularyWord): Promise<boolean> {
        if (this.document.kind !== 'hiwords') return false;
        const card = appendWordCard(this.document.pack, input);
        this.markChanged(card);
        this.renderCardList();
        this.renderValidation();
        await this.save();
        if (this.refreshTimer !== null) { window.clearTimeout(this.refreshTimer); this.refreshTimer = null; }
        await this.refreshVocabularyAfterSave();
        return true;
    }

    async mutateHiWordsCard(
        cardId: string,
        mutation: (card: HiWordsCard, pack: HiWordsPack) => void
    ): Promise<HiWordsCard | null> {
        if (this.document.kind !== 'hiwords') return null;
        const card = this.document.pack.cards.find(item => item.id === cardId);
        if (!card) return null;

        await this.mutateVocabularyPack(pack => mutation(card, pack));
        return card;
    }

    getViewData(): string {
        if (this.document.kind !== 'hiwords') return this.document.original;
        if (!this.documentDirty) return this.document.original;
        const serialized = serializeHiWordsPack(this.document.pack);
        this.document.original = serialized;
        this.documentDirty = false;
        return serialized;
    }

    setViewData(data: string, clear: boolean): void {
        const previousSelection = clear ? null : this.selectedCardId;
        this.discardAIDraft();
        this.data = data;
        this.document = parseHiWordsEditorDocument(data);
        this.documentDirty = false;
        if (this.document.kind === 'hiwords') {
            const selectedStillExists = previousSelection && this.document.pack.cards.some(card => card.id === previousSelection);
            this.selectedCardId = selectedStillExists ? previousSelection : this.document.pack.cards[0]?.id || null;
        } else {
            this.selectedCardId = null;
        }
        this.render();
    }

    clear(): void {
        this.layoutObserver?.disconnect();
        this.layoutObserver = null;
        this.activeColumnResizeCleanup?.();
        this.activeColumnResizeCleanup = null;
        if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
        this.contentEl.empty();
        this.selectedCardId = null;
        this.validationEl = null;
        this.listEl = null;
        this.previewEl = null;
        this.inspectorEl = null;
        this.aiDraft = null;
        this.aiGeneratingCardId = null;
        this.aiRequestId++;
    }

    private render(): void {
        this.layoutObserver?.disconnect();
        this.activeColumnResizeCleanup?.();
        this.activeColumnResizeCleanup = null;
        this.contentEl.empty();
        if (this.document.kind === 'invalid') {
            this.renderInvalidState();
            return;
        }

        this.validationEl = this.contentEl.createDiv({ cls: 'hi-words-file-validation' });
        this.renderValidation();

        const body = this.contentEl.createDiv({ cls: 'hi-words-file-editor-layout' });
        body.toggleClass('is-preview-closed', !this.previewOpen);
        this.applyEditorColumnWidths(body);
        const sidebar = body.createEl('aside', { cls: 'hi-words-file-editor-sidebar' });
        const sidebarControls = sidebar.createDiv({ cls: 'hi-words-file-sidebar-controls' });
        const sidebarHeader = sidebarControls.createDiv({ cls: 'hi-words-file-sidebar-header' });
        const sidebarTitle = sidebarHeader.createDiv({ cls: 'hi-words-file-sidebar-title' });
        const wordListLabelId = `hi-words-file-list-${window.crypto.randomUUID()}`;
        sidebarTitle.createEl('strong', { text: 'HIWORDS', attr: { id: wordListLabelId } });
        const addButton = this.createHeaderAction(sidebarHeader, 'plus', 'Add card');
        addButton.onclick = event => this.requestAddCard(event);
        const searchRow = sidebar.createDiv({ cls: 'hi-words-file-search-row' });
        const search = searchRow.createEl('input', {
            type: 'search',
            cls: 'hi-words-file-search',
            placeholder: 'Search cards…',
            value: this.query,
        });
        search.oninput = () => {
            this.query = search.value;
            this.cardListPage = 0;
            this.renderCardList();
        };
        this.listEl = sidebar.createDiv({
            cls: 'hi-words-file-card-list',
            attr: { role: 'listbox', 'aria-labelledby': wordListLabelId },
        });
        this.createColumnResizer(body, 'sidebar');
        this.inspectorEl = body.createEl('main', { cls: 'hi-words-file-inspector-pane' });
        this.createColumnResizer(body, 'preview');
        this.previewEl = body.createEl('aside', { cls: 'hi-words-file-preview-pane' });
        this.renderCardList(true);
        this.renderSelectedCard();
        this.updateEditorLayout(body);
        this.layoutObserver = new ResizeObserver(() => this.updateEditorLayout(body));
        this.layoutObserver.observe(this.contentEl);
    }

    private updateEditorLayout(layout: HTMLElement): void {
        const width = this.contentEl.clientWidth;
        if (!width) return;
        const narrow = this.isNarrowEditor();
        // Close a temporary preview when crossing a breakpoint; widening restores the desktop preference.
        if (layout.hasClass('is-narrow') !== narrow) this.previewOverlayOpen = false;
        layout.toggleClass('is-narrow', narrow);
        layout.toggleClass('is-compact', width < 720);
        const visible = narrow ? this.previewOverlayOpen : this.previewOpen;
        layout.toggleClass('is-preview-closed', !visible);
        const button = this.contentEl.querySelector<HTMLElement>('.hi-words-file-preview-action');
        button?.toggleClass('is-active', visible);
        button?.setAttribute('aria-pressed', String(visible));
    }

    private isPreviewVisible(): boolean {
        return this.isNarrowEditor() ? this.previewOverlayOpen : this.previewOpen;
    }

    private isNarrowEditor(): boolean {
        const sidebar = this.clampColumnWidth(this.plugin.settings.hiWordsEditorSidebarWidth,
            MIN_EDITOR_SIDEBAR_WIDTH, MAX_EDITOR_SIDEBAR_WIDTH, DEFAULT_EDITOR_SIDEBAR_WIDTH);
        const preview = this.clampColumnWidth(this.plugin.settings.hiWordsEditorPreviewWidth,
            MIN_EDITOR_PREVIEW_WIDTH, MAX_EDITOR_PREVIEW_WIDTH, DEFAULT_EDITOR_PREVIEW_WIDTH);
        return this.contentEl.clientWidth < Math.max(1120, sidebar + MIN_EDITOR_CONTENT_WIDTH + preview);
    }

    private applyEditorColumnWidths(layout: HTMLElement): void {
        const sidebarWidth = this.clampColumnWidth(
            this.plugin.settings.hiWordsEditorSidebarWidth,
            MIN_EDITOR_SIDEBAR_WIDTH,
            MAX_EDITOR_SIDEBAR_WIDTH,
            DEFAULT_EDITOR_SIDEBAR_WIDTH,
        );
        const previewWidth = this.clampColumnWidth(
            this.plugin.settings.hiWordsEditorPreviewWidth,
            MIN_EDITOR_PREVIEW_WIDTH,
            MAX_EDITOR_PREVIEW_WIDTH,
            DEFAULT_EDITOR_PREVIEW_WIDTH,
        );
        layout.style.setProperty('--hi-words-editor-sidebar-width', `${sidebarWidth}px`);
        layout.style.setProperty('--hi-words-editor-preview-width', `${previewWidth}px`);
    }

    private createColumnResizer(layout: HTMLElement, target: EditorResizeTarget): void {
        const isSidebar = target === 'sidebar';
        const label = isSidebar ? 'Resize card list' : 'Resize preview';
        const min = isSidebar ? MIN_EDITOR_SIDEBAR_WIDTH : MIN_EDITOR_PREVIEW_WIDTH;
        const max = isSidebar ? MAX_EDITOR_SIDEBAR_WIDTH : MAX_EDITOR_PREVIEW_WIDTH;
        const defaultWidth = isSidebar ? DEFAULT_EDITOR_SIDEBAR_WIDTH : DEFAULT_EDITOR_PREVIEW_WIDTH;
        const settingKey = isSidebar ? 'hiWordsEditorSidebarWidth' : 'hiWordsEditorPreviewWidth';
        const resizer = layout.createDiv({
            cls: `hi-words-file-column-resizer is-${target}`,
            attr: {
                role: 'separator',
                tabindex: '0',
                'aria-label': label,
                'aria-orientation': 'vertical',
                'aria-valuemin': String(min),
                'aria-valuemax': String(max),
            },
        });

        const readWidth = (): number => this.clampColumnWidth(
            this.plugin.settings[settingKey],
            min,
            max,
            defaultWidth,
        );
        const renderWidth = (width: number): void => {
            const bounded = this.getBoundedColumnWidth(layout, target, width);
            layout.style.setProperty(
                isSidebar ? '--hi-words-editor-sidebar-width' : '--hi-words-editor-preview-width',
                `${bounded}px`,
            );
            resizer.setAttribute('aria-valuenow', String(Math.round(bounded)));
        };
        const persistWidth = async (width: number): Promise<void> => {
            const bounded = this.getBoundedColumnWidth(layout, target, width);
            this.plugin.settings[settingKey] = Math.round(bounded);
            renderWidth(bounded);
            await this.plugin.saveSettings();
        };

        renderWidth(readWidth());

        resizer.onpointerdown = event => {
            if (event.button !== 0) return;
            event.preventDefault();
            this.activeColumnResizeCleanup?.();
            const startX = event.clientX;
            const startWidth = readWidth();
            let currentWidth = startWidth;
            let active = true;
            resizer.setPointerCapture(event.pointerId);
            resizer.addClass('is-dragging');
            document.body.addClass('hi-words-is-resizing-columns');

            resizer.onpointermove = moveEvent => {
                if (!active || moveEvent.pointerId !== event.pointerId) return;
                const delta = moveEvent.clientX - startX;
                currentWidth = startWidth + (isSidebar ? delta : -delta);
                renderWidth(currentWidth);
            };

            const finish = (): void => {
                if (!active) return;
                active = false;
                resizer.onpointermove = null;
                resizer.onpointerup = null;
                resizer.onpointercancel = null;
                resizer.removeClass('is-dragging');
                document.body.removeClass('hi-words-is-resizing-columns');
                this.activeColumnResizeCleanup = null;
                void persistWidth(currentWidth);
            };
            this.activeColumnResizeCleanup = () => {
                if (!active) return;
                active = false;
                resizer.onpointermove = null;
                resizer.onpointerup = null;
                resizer.onpointercancel = null;
                resizer.removeClass('is-dragging');
                document.body.removeClass('hi-words-is-resizing-columns');
            };
            resizer.onpointerup = finish;
            resizer.onpointercancel = finish;
        };

        resizer.ondblclick = event => {
            event.preventDefault();
            void persistWidth(defaultWidth);
        };

        resizer.onkeydown = event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            const step = event.shiftKey ? 20 : 10;
            const direction = event.key === 'ArrowRight' ? 1 : -1;
            const nextWidth = readWidth() + direction * step * (isSidebar ? 1 : -1);
            void persistWidth(nextWidth);
        };
    }

    private getBoundedColumnWidth(layout: HTMLElement, target: EditorResizeTarget, width: number): number {
        const min = target === 'sidebar' ? MIN_EDITOR_SIDEBAR_WIDTH : MIN_EDITOR_PREVIEW_WIDTH;
        const max = target === 'sidebar' ? MAX_EDITOR_SIDEBAR_WIDTH : MAX_EDITOR_PREVIEW_WIDTH;
        const otherWidth = target === 'sidebar'
            ? this.clampColumnWidth(this.plugin.settings.hiWordsEditorPreviewWidth, MIN_EDITOR_PREVIEW_WIDTH, MAX_EDITOR_PREVIEW_WIDTH, DEFAULT_EDITOR_PREVIEW_WIDTH)
            : this.clampColumnWidth(this.plugin.settings.hiWordsEditorSidebarWidth, MIN_EDITOR_SIDEBAR_WIDTH, MAX_EDITOR_SIDEBAR_WIDTH, DEFAULT_EDITOR_SIDEBAR_WIDTH);
        const availableMax = layout.clientWidth - otherWidth - MIN_EDITOR_CONTENT_WIDTH;
        return Math.min(Math.max(width, min), Math.max(min, Math.min(max, availableMax)));
    }

    private clampColumnWidth(value: number | undefined, min: number, max: number, fallback: number): number {
        if (!Number.isFinite(value)) return fallback;
        return Math.min(max, Math.max(min, value as number));
    }

    private renderInvalidState(): void {
        if (this.document.kind !== 'invalid') return;
        const state = this.contentEl.createDiv({ cls: 'hi-words-file-state hi-words-file-state-error' });
        setIcon(state.createDiv({ cls: 'hi-words-file-state-icon' }), 'file-warning');
        state.createEl('h2', { text: 'Unable to open this vocabulary' });
        state.createEl('p', { text: this.document.message });
        state.createEl('p', { text: 'The original file has not been changed.' });
    }

    private renderCardList(revealSelected = false): void {
        if (!this.listEl || this.document.kind !== 'hiwords') return;
        this.contentEl.querySelector('.hi-words-file-pagination')?.remove();
        const cardKind = this.document.pack.cardKind;
        const fields = this.document.pack.fields;
        const scrollTop = this.listEl.scrollTop;
        this.listEl.empty();
        const page = editorCardPage(this.document.pack.cards, this.query, this.selectedCardId,
            this.cardListPage, revealSelected, CARD_LIST_RENDER_LIMIT);
        this.cardListPage = page.page;
        if (!page.total) {
            this.listEl.createDiv({ cls: 'hi-words-file-empty-list', text: 'No matching cards.' });
            return;
        }
        for (const card of page.cards) {
            const button = this.listEl.createDiv({
                cls: `hi-words-file-card-list-item${card.id === this.selectedCardId ? ' is-active' : ''}`,
                attr: {
                    role: 'option',
                    tabindex: card.id === this.selectedCardId ? '0' : '-1',
                    'aria-selected': String(card.id === this.selectedCardId),
                },
            });
            button.createEl('strong', { text: card.title || `New ${getCardKindLabel(this.document.pack.cardKind)}` });
            const meaning = getCardSummary(card, this.document.pack.cardKind, this.document.pack.fields) || 'Draft';
            button.createSpan({ text: meaning });
            const remove = this.createHeaderAction(button, 'trash-2', `Delete ${card.title || 'new card'}`);
            remove.addClass('hi-words-file-card-list-delete');
            remove.onclick = event => {
                event.preventDefault();
                event.stopPropagation();
                new DeleteCardModal(this.plugin, card.title || 'New card', () => this.deleteCard(card)).open();
            };
            const selectCard = () => {
                if (this.selectedCardId === card.id) return;
                const finishSelection = () => {
                    this.selectedCardId = card.id;
                    this.selectedModule = getHiWordsEditorModules(cardKind, fields)[0]?.id || 'identity';
                    this.renderCardList();
                    this.renderSelectedCard();
                };
                if (this.aiDraft) {
                    new LeaveAIDraftModal(
                        this.plugin,
                        () => {
                            const storedCard = this.getStoredCard(this.aiDraft?.cardId || '');
                            if (storedCard) this.reviewAIDraft(storedCard, finishSelection);
                        },
                        () => {
                            this.discardAIDraft();
                            finishSelection();
                        },
                    ).open();
                    return;
                }
                finishSelection();
            };
            button.onclick = selectCard;
            button.onkeydown = event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                selectCard();
            };
        }
        this.listEl.scrollTop = scrollTop;
        if (revealSelected) {
            const selected = this.listEl.querySelector<HTMLElement>('.is-active');
            window.requestAnimationFrame(() => {
                if (selected?.isConnected) selected.scrollIntoView({ block: 'nearest' });
            });
        }
        this.renderCardPagination(page);
    }

    private renderCardPagination(page: { page: number; pageCount: number; start: number; total: number; cards: HiWordsCard[] }): void {
        this.contentEl.querySelector('.hi-words-file-pagination')?.remove();
        if (!this.listEl || page.pageCount < 2) return;
        const footer = this.listEl.parentElement!.createDiv({ cls: 'hi-words-file-pagination' });
        const previous = this.createHeaderAction(footer, 'chevron-left', dictText('previousPage'));
        previous.disabled = page.page === 0;
        footer.createSpan({ text: `${(page.start + 1).toLocaleString()}–${(page.start + page.cards.length).toLocaleString()} / ${page.total.toLocaleString()}`,
            attr: { role: 'status', 'aria-live': 'polite' } });
        const next = this.createHeaderAction(footer, 'chevron-right', dictText('nextPage'));
        next.disabled = page.page + 1 >= page.pageCount;
        const changePage = (delta: number) => {
            this.cardListPage += delta;
            this.renderCardList();
            this.listEl!.scrollTop = 0;
            this.listEl!.querySelector<HTMLElement>('.hi-words-file-card-list-item')?.focus();
        };
        previous.onclick = () => changePage(-1);
        next.onclick = () => changePage(1);
    }

    private renderSelectedCard(): void {
        if (!this.previewEl || !this.inspectorEl || this.document.kind !== 'hiwords') return;
        const card = this.document.pack.cards.find(item => item.id === this.selectedCardId);
        if (!card) {
            this.inspectorEl.empty();
            this.previewEl.empty();
            const empty = this.inspectorEl.createDiv({ cls: 'hi-words-file-editor-empty' });
            empty.createEl('h2', { text: 'Start your collection' });
            empty.createEl('p', { text: this.document.pack.cards.length === 0
                ? 'Choose a card type to begin.'
                : `Add a ${getCardKindLabel(this.document.pack.cardKind)} card to continue.` });
            const add = empty.createEl('button', { text: 'Add card', cls: 'mod-cta' });
            add.onclick = event => this.requestAddCard(event);
            return;
        }

        this.renderCardInspector(this.getEditableCard(card));
        this.renderCardPreview(card);
    }

    private renderCardPreview(card: HiWordsCard): void {
        if (!this.previewEl || this.document.kind !== 'hiwords') return;
        this.previewEl.empty();

        const hasAIDraft = this.aiDraft?.cardId === card.id;
        const previewCard = hasAIDraft && this.aiDraft ? this.aiDraft.card : card;

        const previewHeader = this.previewEl.createDiv({ cls: 'hi-words-file-preview-panel-header' });
        const previewTitle = previewHeader.createDiv({ cls: 'hi-words-file-preview-title' });
        previewTitle.createEl('strong', { text: hasAIDraft ? 'AI preview' : 'Preview' });
        if (hasAIDraft) previewTitle.createSpan({ text: 'Draft' });
        const previewActions = previewHeader.createDiv({ cls: 'hi-words-file-preview-actions' });
        const close = this.createHeaderAction(previewActions, 'x', 'Close preview');
        close.onclick = () => this.setPreviewOpen(false);
        const previewScroll = this.previewEl.createDiv({ cls: 'hi-words-file-preview-scroll' });
        const wordDefinition: WordDefinition = {
            word: previewCard.title || 'New card',
            type: isWordCard(previewCard, this.document.pack.cardKind) ? previewCard.data.itemType : 'concept',
            language: isWordCard(previewCard, this.document.pack.cardKind) ? previewCard.data.language : 'und',
            aliases: previewCard.aliases,
            definition: getCardSummary(previewCard, this.document.pack.cardKind, this.document.pack.fields),
            source: this.file?.path || '',
            nodeId: previewCard.id,
            card: previewCard,
            cardKind: this.document.pack.cardKind,
            cardModuleOrder: this.document.pack.display?.moduleOrder,
            cardFields: this.document.pack.fields,
            userNote: previewCard.note?.text,
            lexicalFields: this.document.pack.lexicalFields,
        };
        const sidebar = previewScroll.createDiv({ cls: 'hi-words-sidebar hi-words-file-live-sidebar' });
        const wordList = sidebar.createDiv({ cls: 'hi-words-word-list' });
        const wordCard = wordList.createDiv({ cls: 'hi-words-word-card is-expanded' });
        const title = wordCard.createDiv({ cls: 'hi-words-word-title' });
        title.createSpan({ text: wordDefinition.word, cls: 'hi-words-word-text' });
        const phoneticTarget = title.createSpan({ cls: 'hi-words-word-title-phonetic-slot' });
        title.createDiv({ cls: 'hi-words-card-toggle-spacer' });
        const definition = wordCard.createDiv({ cls: 'hi-words-word-definition hi-words-word-definition-structured' });
        const rendered = definition.createDiv({
            cls: this.plugin.settings.blurDefinitions ? 'hi-words-definition blur-enabled' : 'hi-words-definition',
        });
        renderWordCard(rendered, wordDefinition, {
            mode: isWordCard(previewCard, this.document.pack.cardKind) ? 'sidebar' : 'editor',
            app: this.app,
            pronunciationVariant: this.plugin.settings.pronunciationVariant || 'us',
            pronunciationTarget: phoneticTarget,
            display: {
                previewSections: [],
                detailSections: this.getEditorPreviewSections(),
                hiddenSections: [],
            },
        });
    }

    private renderCardInspector(card: HiWordsCard): void {
        if (!this.inspectorEl || this.document.kind !== 'hiwords') return;
        const cardKind = this.document.pack.cardKind;
        const editingAIDraft = this.aiDraft?.cardId === card.id && this.aiDraft.card === card;
        this.inspectorEl.empty();
        this.inspectorEl.toggleClass('is-ai-draft', editingAIDraft);
        const header = this.inspectorEl.createDiv({ cls: 'hi-words-file-editor-header' });
        const identity = header.createDiv({ cls: 'hi-words-file-editor-identity' });
        identity.createEl('h1', { text: card.title || `New ${getCardKindLabel(this.document.pack.cardKind)}` });
        if (isWordCard(card, this.document.pack.cardKind) && card.data.phonetics?.us) identity.createSpan({ text: `US /${card.data.phonetics.us}/` });
        if (isWordCard(card, this.document.pack.cardKind) && card.data.phonetics?.uk) identity.createSpan({ text: `UK /${card.data.phonetics.uk}/` });
        const actions = header.createDiv({ cls: 'hi-words-file-editor-actions' });
        this.renderEditorActions(actions, card);

        const editorScroll = this.inspectorEl.createDiv({ cls: 'hi-words-file-editor-scroll' });
        const workspace = editorScroll.createDiv({ cls: 'hi-words-file-editor-workspace' });
        const outline = workspace.createEl('nav', { cls: 'hi-words-file-editor-outline', attr: { 'aria-label': 'Word sections' } });
        outline.createDiv({ cls: 'hi-words-file-editor-outline-title', text: 'Sections' });
        if (isWordCard(card, cardKind)) workspace.addClass('is-lexical-workspace');
        const editor = workspace.createDiv({ cls: 'hi-words-file-editor-content' });
        const updateDraftIndicators = () => {
            outline.querySelectorAll<HTMLElement>('.hi-words-file-editor-outline-item').forEach(item => {
                const module = item.dataset.module as HiWordsEditorModule | undefined;
                item.toggleClass('is-incomplete', !!module && this.isRequiredModuleIncomplete(card, module));
            });
        };
        const callbacks = {
            onChange: () => {
                if (!editingAIDraft) this.markChanged(card);
                updateDraftIndicators();
                this.renderCardPreview(card);
                if (!editingAIDraft) this.renderValidation();
            },
            onWordChange: () => {
                identity.querySelector('h1')?.setText(card.title || `New ${getCardKindLabel(cardKind)}`);
                updateDraftIndicators();
                if (!editingAIDraft) {
                    this.markChanged(card);
                    this.renderCardList();
                }
                this.renderCardPreview(card);
                if (!editingAIDraft) this.renderValidation();
            },
            onStructureChange: () => {
                const scrollTop = editorScroll.scrollTop;
                if (!editingAIDraft) {
                    this.markChanged(card);
                    this.renderCardList();
                }
                this.renderCardPreview(card);
                this.renderCardInspector(card);
                const nextScroll = this.inspectorEl?.querySelector<HTMLElement>('.hi-words-file-editor-scroll');
                if (nextScroll) nextScroll.scrollTop = scrollTop;
                if (!editingAIDraft) this.renderValidation();
            },
            onDelete: () => new DeleteCardModal(this.plugin, card.title, () => this.deleteCard(card)).open(),
        };
        const moduleOrder = this.getEditorModuleOrder(card).filter(module => module !== 'custom' || this.hasCustomContent(card));
        const moduleDefinitions = getHiWordsEditorModules(this.document.pack.cardKind, this.document.pack.fields, this.document.pack.lexicalFields);
        for (const module of moduleOrder) {
            const meta = moduleDefinitions.find(item => item.id === module);
            if (!meta) continue;
            const outlineItem = outline.createDiv({
                cls: `hi-words-file-editor-outline-item${module === this.selectedModule ? ' is-active' : ''}${this.isRequiredModuleIncomplete(card, module) ? ' is-incomplete' : ''}`,
                attr: { role: 'button', tabindex: '0', draggable: isWordCard(card, cardKind) ? 'false' : 'true', 'data-module': module },
            });
            if (!isWordCard(card, cardKind)) setIcon(outlineItem.createSpan({ cls: 'hi-words-file-editor-outline-grip' }), 'grip-vertical');
            outlineItem.createSpan({
                cls: 'hi-words-file-editor-outline-label',
                text: meta.title,
            });
            const section = editor.createDiv({
                cls: `hi-words-file-editor-module${this.isEditorModuleEmpty(card, module) ? ' is-empty' : ''}`,
                attr: { 'data-module': module },
            });
            renderHiWordsCardEditor(section, this.document.pack, card, callbacks, module);
            if (module === 'custom') {
                section.querySelectorAll<HTMLElement>('.hi-words-file-collection-item[data-custom-section-id]').forEach((customRow, index) => {
                    const customSection = card.customSections?.[index];
                    if (!customSection) return;
                    const child = outline.createDiv({
                        cls: 'hi-words-file-editor-outline-item hi-words-file-editor-outline-custom',
                        attr: { role: 'button', tabindex: '0' },
                    });
                    const label = child.createSpan({
                        cls: 'hi-words-file-editor-outline-label',
                        text: customSection.title.trim() || 'Untitled section',
                    });
                    const titleInput = customRow.querySelector<HTMLInputElement>('input');
                    titleInput?.addEventListener('input', () => label.setText(titleInput.value.trim() || 'Untitled section'));
                    const navigateCustom = () => customRow.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    child.onclick = navigateCustom;
                    child.onkeydown = event => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        navigateCustom();
                    };
                });
            }
            const navigate = () => {
                this.selectedModule = module;
                this.updateOutlineActive(outline, module);
                section.scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
            outlineItem.onclick = navigate;
            outlineItem.onkeydown = event => {
                if (!isWordCard(card, cardKind) && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                    event.preventDefault();
                    this.moveEditorModule(module, event.key === 'ArrowUp' ? -1 : 1, card);
                    return;
                }
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                navigate();
            };
            if (!isWordCard(card, cardKind)) {
            outlineItem.ondragstart = event => {
                event.dataTransfer?.setData('text/hiwords-module', module);
                if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
                outlineItem.addClass('is-dragging');
            };
            outlineItem.ondragend = () => {
                outlineItem.removeClass('is-dragging');
                outline.querySelectorAll('.is-drop-target').forEach(item => item.removeClass('is-drop-target'));
            };
            outlineItem.ondragover = event => {
                event.preventDefault();
                outlineItem.addClass('is-drop-target');
                if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
            };
            outlineItem.ondragleave = () => outlineItem.removeClass('is-drop-target');
            outlineItem.ondrop = event => {
                event.preventDefault();
                outlineItem.removeClass('is-drop-target');
                const source = event.dataTransfer?.getData('text/hiwords-module') as HiWordsEditorModule;
                if (source && source !== module) this.reorderEditorModules(source, module, card);
            };
            }
        }
        if (!isWordCard(card, cardKind)) renderAddCustomContentControl(editor, card, callbacks);
        editorScroll.onscroll = () => this.syncOutlineWithScroll(outline, editor, editorScroll);
    }

    private renderEditorActions(container: HTMLElement, card: HiWordsCard): void {
        container.empty();
        const hasAIDraft = this.aiDraft?.cardId === card.id;
        const aiSupported = this.document.kind === 'hiwords' && cardTypeRegistry.get(this.document.pack.cardKind).capabilities.aiGeneratable;
        const aiGroup = container.createDiv({ cls: `hi-words-file-ai-actions${hasAIDraft ? ' has-draft' : ''}` });
        const aiButton = this.createHeaderAction(
            aiGroup,
            this.aiGeneratingCardId === card.id ? 'loader-circle' : 'sparkles',
            hasAIDraft ? 'Show AI preview' : 'Generate with AI',
        );
        aiButton.addClass('hi-words-file-ai-action');
        aiButton.toggleClass('is-loading', this.aiGeneratingCardId === card.id);
        aiButton.toggleClass('is-active', hasAIDraft);
        aiButton.disabled = this.aiGeneratingCardId !== null || !aiSupported;
        aiButton.onclick = () => {
            if (hasAIDraft) {
                this.setPreviewOpen(true);
                return;
            }
            void this.generateAIDraft(card);
        };

        if (hasAIDraft) {
            const apply = this.createHeaderAction(aiGroup, 'check', 'Apply AI draft');
            apply.addClass('is-confirm');
            apply.onclick = () => this.reviewAIDraft(card);

            const discard = this.createHeaderAction(aiGroup, 'x', 'Discard AI draft');
            discard.addClass('hi-words-file-ai-discard');
            discard.onclick = () => {
                const storedCard = this.getStoredCard(card.id);
                this.discardAIDraft();
                if (!storedCard) return;
                this.renderCardInspector(storedCard);
                this.renderCardPreview(storedCard);
            };
        }

        if (!aiSupported) aiGroup.hide();

        const fieldsButton = this.createHeaderAction(container, 'list-plus', 'Manage fields');
        fieldsButton.onclick = () => this.openFieldManager(card);

        const previewButton = this.createHeaderAction(container, 'eye', 'Preview');
        previewButton.addClass('hi-words-file-preview-action');
        previewButton.toggleClass('is-active', this.isPreviewVisible());
        previewButton.setAttribute('aria-pressed', String(this.isPreviewVisible()));
        previewButton.onclick = () => this.setPreviewOpen(!this.isPreviewVisible());
    }

    private openFieldManager(card: HiWordsCard): void {
        if (this.document.kind !== 'hiwords') return;
        const pack = this.document.pack;
        const reservedLabels = getHiWordsEditorModules(pack.cardKind).map(module => module.title);
        new FieldManagerModal(this.plugin, pack.fields || [], fields => {
            const currentOrder = this.getEditorModuleOrder(card).filter(module => !module.startsWith('field:'));
            const commonIndex = currentOrder.findIndex(module => module === 'note' || module === 'images' || module === 'custom');
            const fieldModules = fields.map(field => `field:${field.id}` as HiWordsEditorModule);
            currentOrder.splice(commonIndex < 0 ? currentOrder.length : commonIndex, 0, ...fieldModules);
            pack.fields = fields.length ? fields : undefined;
            pack.display = { ...(pack.display || {}), moduleOrder: currentOrder };
            if (!getHiWordsEditorModules(pack.cardKind, pack.fields).some(module => module.id === this.selectedModule)) {
                this.selectedModule = getHiWordsEditorModules(pack.cardKind, pack.fields)[0]?.id || 'identity';
            }
            this.markChanged(card);
            this.render();
        }, reservedLabels, new Set(
            [...pack.cards, ...(this.aiDraft ? [this.aiDraft.card] : [])]
                .flatMap(item => Object.entries(item.fieldValues || {})
                    .filter(([, value]) => value !== undefined)
                    .map(([id]) => id))
        ), pack.cardKind === 'language.word' ? { policy: JSON.parse(JSON.stringify(pack.lexicalFields || {})), save: policy => { pack.lexicalFields = policy; } } : undefined).open();
    }

    private refreshEditorActions(card: HiWordsCard): void {
        if (this.selectedCardId !== card.id) return;
        const actions = this.inspectorEl?.querySelector<HTMLElement>('.hi-words-file-editor-actions');
        if (actions) this.renderEditorActions(actions, card);
    }

    private getEditorModuleItemCount(card: HiWordsCard, module: HiWordsEditorModule): number {
        if (this.document.kind !== 'hiwords') return 0;
        if (module.startsWith('field:')) {
            const value = card.fieldValues?.[module.slice('field:'.length)];
            if (Array.isArray(value)) return (value as Array<string | HiWordsImage>).filter(item => typeof item === 'string' ? Boolean(item.trim()) : Boolean(item.path.trim())).length;
            if (typeof value === 'string') return value.trim() ? 1 : 0;
            return value === undefined ? 0 : 1;
        }
        if (module === 'note') return card.note?.text.trim() ? 1 : 0;
        if (module === 'images') return card.images?.length || 0;
        if (module === 'custom') return card.customSections?.length || 0;
        const kind = this.document.pack.cardKind;
        if (isPersonCard(card, kind)) {
            const data = card.data;
            switch (module) {
                case 'timeline': return data.timeline?.length || 0;
                case 'achievements': return data.achievements?.length || 0;
                case 'works': return data.works?.length || 0;
                case 'personRelations': return data.relations?.length || 0;
                default: return 0;
            }
        }
        if (isConceptCard(card, kind)) {
            const data = card.data;
            switch (module) {
                case 'principles': return data.principles?.length || 0;
                case 'examples': return data.examples?.length || 0;
                case 'misconceptions': return data.misconceptions?.length || 0;
                case 'prerequisites': return data.prerequisites?.length || 0;
                case 'relatedConcepts': return data.relatedConcepts?.length || 0;
                default: return 0;
            }
        }
        if (!isWordCard(card, kind)) return 0;
        switch (module) {
            case 'meanings': return card.data.meanings.length;
            case 'sources': return card.data.sources?.length || 0;
            case 'frequency': return card.data.frequency ? 1 : 0;
            case 'examples': return card.data.examples?.length || 0;
            case 'forms': return card.data.forms?.length || 0;
            case 'derivedWords': return card.data.derivedWords?.length || 0;
            case 'phrases': return card.data.phrases?.length || 0;
            case 'relations': return card.data.relations?.length || 0;
            default: return 0;
        }
    }

    private isEditorModuleEmpty(card: HiWordsCard, module: HiWordsEditorModule): boolean {
        if (this.document.kind === 'hiwords' && isWordCard(card, this.document.pack.cardKind)) return false;
        if (module === 'word' || module === 'meanings' || module === 'identity' || module === 'biography' || module === 'definition') return false;
        if (this.document.kind !== 'hiwords' || !isWordCard(card, this.document.pack.cardKind)) return this.getEditorModuleItemCount(card, module) === 0;
        return this.getEditorModuleItemCount(card, module) === 0;
    }

    private isRequiredModuleIncomplete(card: HiWordsCard, module: HiWordsEditorModule): boolean {
        if (this.document.kind !== 'hiwords') return false;
        if (module.startsWith('field:')) {
            const fieldId = module.slice('field:'.length);
            const field = this.document.pack.fields?.find(item => item.id === fieldId);
            if (!field?.required) return false;
            const value = card.fieldValues?.[fieldId];
            return value === undefined || value === '' || (Array.isArray(value) && !(value as Array<string | HiWordsImage>).some(item => typeof item === 'string' ? Boolean(item.trim()) : Boolean(item.path.trim())));
        }
        const kind = this.document.pack.cardKind;
        if (module === 'word' || module === 'identity') return !card.title.trim();
        if (isPersonCard(card, kind) && module === 'biography') return !card.data.summary.trim();
        if (isConceptCard(card, kind) && module === 'definition') return !card.data.definition.trim();
        if (isWordCard(card, kind) && module === 'meanings') {
            return !card.data.meanings.some(meaning =>
                !!meaning.partsOfSpeech.length && !!(meaning.translation?.trim() || meaning.definition?.trim())
            );
        }
        return false;
    }

    private hasCustomContent(card: HiWordsCard): boolean {
        return Boolean(card.customSections?.length);
    }

    private setPreviewOpen(open: boolean): void {
        if (this.isNarrowEditor()) this.previewOverlayOpen = open;
        else this.previewOpen = open;
        const layout = this.contentEl.querySelector<HTMLElement>('.hi-words-file-editor-layout');
        if (layout) this.updateEditorLayout(layout);
        if (open) {
            const card = this.document.kind === 'hiwords' ? this.document.pack.cards.find(item => item.id === this.selectedCardId) : null;
            if (card) this.renderCardPreview(card);
        }
        const button = this.contentEl.querySelector<HTMLElement>('.hi-words-file-preview-action');
        button?.toggleClass('is-active', open);
        button?.setAttribute('aria-pressed', String(open));
    }

    private async generateAIDraft(card: HiWordsCard): Promise<void> {
        const title = card.title.trim();
        if (!title) {
            new Notice('Enter a card title before generating content.');
            this.inspectorEl?.querySelector<HTMLInputElement>('input')?.focus();
            return;
        }
        if (this.aiGeneratingCardId) return;

        const requestId = ++this.aiRequestId;
        this.aiGeneratingCardId = card.id;
        this.refreshEditorActions(card);
        try {
            if (this.document.kind !== 'hiwords') return;
            const original = JSON.stringify(card);
            const draftCard = await generateKnowledgeCardDraft(this.plugin, this.cloneCard(card), this.document.pack.cardKind, this.document.pack.lexicalFields);
            if (requestId !== this.aiRequestId || this.selectedCardId !== card.id) return;
            this.aiDraft = { cardId: card.id, card: draftCard, original, policy: JSON.stringify(this.document.pack.lexicalFields || {}) };
            this.previewOpen = true;
            const layout = this.contentEl.querySelector<HTMLElement>('.hi-words-file-editor-layout');
            layout?.removeClass('is-preview-closed');
            this.renderCardInspector(draftCard);
            this.renderCardPreview(draftCard);
        } catch (error) {
            console.error('HiWords AI generation failed:', error);
            new Notice(error instanceof Error ? error.message : 'AI generation failed.');
        } finally {
            if (requestId === this.aiRequestId) {
                this.aiGeneratingCardId = null;
                this.refreshEditorActions(card);
            }
        }
    }

    private reviewAIDraft(card: HiWordsCard, applied?: () => void): void {
        if (!this.aiDraft || this.document.kind !== 'hiwords' || this.document.pack.cardKind !== 'language.word') { if (this.applyAIDraft(card)) applied?.(); return; }
        const draft = this.aiDraft.card as import('../schema/hiwords').HiWordsWordCard;
        const stored = this.getStoredCard(card.id) as import('../schema/hiwords').HiWordsWordCard;
        const modal = new Modal(this.app); modal.setTitle('Review AI fields');
        modal.contentEl.createEl('p', { text: 'Choose the fields to apply. Existing content is unchecked by default.' });
        const selected = new Set<string>();
        for (const field of [...LEXICAL_FIELDS.filter(f => f.ai), { id: 'aliases', label: 'Aliases' }]) {
            const before = field.id === 'aliases' ? stored.aliases : (stored.data as unknown as Record<string, unknown>)[field.id];
            const after = field.id === 'aliases' ? draft.aliases : (draft.data as unknown as Record<string, unknown>)[field.id];
            if (JSON.stringify(before) === JSON.stringify(after) || after === undefined) continue;
            const row = modal.contentEl.createEl('details'); row.createEl('summary', { text: field.id === 'aliases' ? field.label : lexicalFieldLabel(field.id) });
            const label = row.createEl('label', { text: 'Apply this field' }); const input = label.createEl('input', { attr: { type: 'checkbox' } });
            const empty = !before || (Array.isArray(before) && !before.length) || (field.id === 'meanings' && !stored.data.meanings.some(m => m.translation?.trim() || m.definition?.trim()));
            input.checked = empty; if (empty) selected.add(field.id);
            input.onchange = () => { if (input.checked) selected.add(field.id); else selected.delete(field.id); };
            row.createEl('pre', { text: JSON.stringify({ existing: before, proposed: after }, null, 2) });
        }
        modal.contentEl.createEl('button', { text: 'Cancel' }).onclick = () => modal.close();
        modal.contentEl.createEl('button', { text: 'Apply selected fields', cls: 'mod-cta' }).onclick = () => { if (this.applyAIDraft(card, selected)) { modal.close(); applied?.(); } };
        modal.open();
    }

    private applyAIDraft(card: HiWordsCard, fields?: ReadonlySet<string>): boolean {
        if (!this.aiDraft || this.aiDraft.cardId !== card.id) return false;
        const storedCard = this.getStoredCard(card.id);
        if (!storedCard) return false;
        if (this.aiDraft.policy !== undefined && this.document.kind === 'hiwords' && this.aiDraft.policy !== JSON.stringify(this.document.pack.lexicalFields || {})) { new Notice('Field settings changed. Generate a new draft.'); return false; }
        if (JSON.stringify(storedCard) !== this.aiDraft.original) {
            new Notice('This card changed after generation started. Your changes are saved. Discard this draft and generate again.');
            return false;
        }
        const appliedCard = fields && this.document.kind === 'hiwords' && this.document.pack.cardKind === 'language.word'
            ? applyLexicalDraft(storedCard as import('../schema/hiwords').HiWordsWordCard, this.aiDraft.card as import('../schema/hiwords').HiWordsWordCard, fields)
            : this.cloneCard(this.aiDraft.card);
        const cardIndex = this.document.kind === 'hiwords'
            ? this.document.pack.cards.findIndex(item => item.id === card.id)
            : -1;
        if (cardIndex < 0 || this.document.kind !== 'hiwords') return false;
        this.document.pack.cards[cardIndex] = appliedCard;
        this.aiDraft = null;
        this.markChanged(appliedCard);
        this.renderCardList();
        this.renderCardInspector(appliedCard);
        this.renderCardPreview(appliedCard);
        this.renderValidation();
        new Notice('AI content applied.');
        return true;
    }

    private discardAIDraft(): void {
        this.aiDraft = null;
        this.aiRequestId++;
        this.aiGeneratingCardId = null;
    }

    private getStoredCard(cardId: string): HiWordsCard | null {
        if (this.document.kind !== 'hiwords') return null;
        return this.document.pack.cards.find(card => card.id === cardId) || null;
    }

    private getEditableCard(card: HiWordsCard): HiWordsCard {
        return this.aiDraft?.cardId === card.id ? this.aiDraft.card : card;
    }

    private cloneCard(card: HiWordsCard): HiWordsCard {
        return JSON.parse(JSON.stringify(card)) as HiWordsCard;
    }

    private getEditorModuleOrder(card: HiWordsCard): HiWordsEditorModule[] {
        if (this.document.kind !== 'hiwords') return [];
        const kind = this.document.pack.cardKind;
        const definitions = getHiWordsEditorModules(kind, this.document.pack.fields, this.document.pack.lexicalFields);
        // Language navigation comes from the shared field catalog, not the retired five-section layout.
        if (kind === 'language.word') return definitions.map(item => item.id);
        const stored = this.document.pack.display?.moduleOrder;
        const valid = Array.isArray(stored)
            ? stored.filter((value): value is HiWordsEditorModule =>
                typeof value === 'string' && definitions.some(item => item.id === value))
            : [];
        const missing = definitions.map(item => item.id).filter(module => !valid.includes(module));
        return [...new Set([...valid, ...missing])];
    }

    private getEditorPreviewSections(): CardDisplaySection[] {
        const card = this.document.kind === 'hiwords' ? this.document.pack.cards.find(item => item.id === this.selectedCardId) : undefined;
        if (!card || this.document.kind !== 'hiwords') return [];
        const sections = getOrderedCardDisplaySections(
            this.document.pack.cardKind,
            this.document.pack.display?.moduleOrder,
            this.document.pack.fields
        );
        if (this.document.pack.cardKind === 'language.word') return sections.map(section => section.id);
        const sectionByModule = new Map(sections.map(section => [section.editorModule, section.id]));
        return this.getEditorModuleOrder(card)
            .map(module => sectionByModule.get(module))
            .filter((section): section is CardDisplaySection => !!section);
    }

    private saveEditorModuleOrder(order: HiWordsEditorModule[], card: HiWordsCard): void {
        if (this.document.kind !== 'hiwords') return;
        if (this.aiDraft?.cardId === card.id && this.aiDraft.card === card) return;
        this.document.pack.display = { ...(this.document.pack.display || {}), moduleOrder: order };
        this.markChanged(card);
    }

    private reorderEditorModules(source: HiWordsEditorModule, target: HiWordsEditorModule, card: HiWordsCard): void {
        const order = this.getEditorModuleOrder(card);
        const sourceIndex = order.indexOf(source);
        const targetIndex = order.indexOf(target);
        if (sourceIndex < 0 || targetIndex < 0) return;
        order.splice(sourceIndex, 1);
        order.splice(order.indexOf(target), 0, source);
        this.selectedModule = source;
        this.saveEditorModuleOrder(order, card);
        this.renderCardInspector(card);
        this.renderCardPreview(card);
        window.setTimeout(() => this.scrollToEditorModule(source), 0);
    }

    private moveEditorModule(module: HiWordsEditorModule, offset: number, card: HiWordsCard): void {
        const order = this.getEditorModuleOrder(card);
        const index = order.indexOf(module);
        const target = Math.max(0, Math.min(order.length - 1, index + offset));
        if (index < 0 || target === index) return;
        const targetModule = order[target];
        if (targetModule) this.reorderEditorModules(module, targetModule, card);
    }

    private scrollToEditorModule(module: HiWordsEditorModule): void {
        this.inspectorEl?.querySelector<HTMLElement>(`.hi-words-file-editor-module[data-module="${module}"]`)
            ?.scrollIntoView({ block: 'start' });
    }

    private updateOutlineActive(outline: HTMLElement, module: HiWordsEditorModule): void {
        outline.querySelectorAll<HTMLElement>('.hi-words-file-editor-outline-item').forEach(item => {
            item.toggleClass('is-active', item.dataset.module === module);
        });
    }

    private syncOutlineWithScroll(outline: HTMLElement, editor: HTMLElement, scrollContainer: HTMLElement): void {
        const sections = Array.from(editor.querySelectorAll<HTMLElement>('.hi-words-file-editor-module'));
        if (!sections.length) return;
        const distanceFromBottom = scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight;
        if (distanceFromBottom <= 4) {
            const lastModule = sections.at(-1)?.dataset.module as HiWordsEditorModule | undefined;
            if (lastModule && lastModule !== this.selectedModule) {
                this.selectedModule = lastModule;
                this.updateOutlineActive(outline, lastModule);
            }
            return;
        }
        const threshold = scrollContainer.getBoundingClientRect().top + 64;
        let active = sections[0];
        for (const section of sections) {
            if (section.getBoundingClientRect().top <= threshold) active = section;
            else break;
        }
        const module = active?.dataset.module as HiWordsEditorModule | undefined;
        if (!module || module === this.selectedModule) return;
        this.selectedModule = module;
        this.updateOutlineActive(outline, module);
    }

    private addCard(): void {
        if (this.document.kind !== 'hiwords') return;
        const card = cardTypeRegistry.get(this.document.pack.cardKind).createCard();
        this.document.pack.cards.push(card);
        this.selectedCardId = card.id;
        this.selectedModule = getHiWordsEditorModules(this.document.pack.cardKind, this.document.pack.fields)[0]?.id || 'identity';
        this.markChanged(card);
        this.render();
        window.setTimeout(() => this.inspectorEl?.querySelector<HTMLInputElement>('input')?.select(), 0);
    }

    private requestAddCard(event: MouseEvent): void {
        if (this.document.kind !== 'hiwords') return;
        if (this.document.pack.cards.length > 0) {
            this.addCard();
            return;
        }

        const menu = new Menu();
        for (const definition of cardTypeRegistry.list()) {
            menu.addItem(item => item
                .setTitle(definition.label)
                .setIcon(definition.icon)
                .onClick(() => {
                    if (this.document.kind !== 'hiwords' || this.document.pack.cards.length > 0) return;
                    this.document.pack.cardKind = definition.kind;
                    this.document.pack.fields = createDefaultFieldsForKind(definition.kind);
                    this.document.pack.display = undefined;
                    this.addCard();
                }));
        }
        menu.showAtMouseEvent(event);
    }

    private deleteCard(card: HiWordsCard): void {
        if (this.document.kind !== 'hiwords') return;
        if (this.aiDraft?.cardId === card.id) this.discardAIDraft();
        const index = this.document.pack.cards.findIndex(item => item.id === card.id);
        if (index < 0) return;
        this.document.pack.cards.splice(index, 1);
        this.selectedCardId = this.document.pack.cards[Math.min(index, this.document.pack.cards.length - 1)]?.id || null;
        this.markChanged();
        this.render();
    }

    private markChanged(card?: HiWordsCard): void {
        this.documentDirty = true;
        this.requestSave();
        if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
        this.refreshTimer = window.setTimeout(() => {
            this.refreshTimer = null;
            void this.refreshVocabularyAfterSave();
        }, 2300);
    }

    private async refreshVocabularyAfterSave(): Promise<void> {
        if (!this.file) return;
        const isBook = this.plugin.settings.vocabularyBooks.some(book => book.path === this.file?.path && book.enabled);
        if (isBook) {
            await this.plugin.vocabularyManager.reloadVocabularyBook(this.file.path);
            this.plugin.refreshHighlighter();
        }
    }

    private renderValidation(): void {
        if (!this.validationEl || this.document.kind !== 'hiwords') return;
        this.validationEl.empty();
        const issues = validateHiWordsPack(this.document.pack).filter(issue =>
            !issue.cardId || issue.message.includes('unique stable ID')
        );
        if (!issues.length) {
            this.validationEl.removeClass('has-errors');
            this.validationEl.addClass('is-valid');
            return;
        }
        this.validationEl.removeClass('is-valid');
        this.validationEl.addClass('has-errors');
        const selectedIssues = issues.filter(issue => !issue.cardId || issue.cardId === this.selectedCardId);
        this.validationEl.createSpan({ text: `${issues.length} issue${issues.length === 1 ? '' : 's'}` });
        if (selectedIssues[0]) this.validationEl.createSpan({ text: selectedIssues[0].message });
    }

    private createHeaderAction(container: HTMLElement, icon: string, label: string): HTMLButtonElement {
        const button = container.createEl('button', {
            cls: 'hi-words-file-header-action clickable-icon',
            attr: { type: 'button', 'aria-label': label },
        });
        setIcon(button, icon);
        return button;
    }
}

export async function createAndOpenHiWordsFile(plugin: HiWordsPlugin): Promise<TFile> {
    const activeFile = plugin.app.workspace.getActiveFile();
    const parentPath = activeFile?.parent?.path || '';
    let index = 0;
    let path = '';
    do {
        const suffix = index === 0 ? '' : ` ${index + 1}`;
        path = normalizePath(`${parentPath ? `${parentPath}/` : ''}Untitled vocabulary${suffix}.hiwords`);
        index++;
    } while (plugin.app.vault.getAbstractFileByPath(path));

    const title = path.slice(path.lastIndexOf('/') + 1, -'.hiwords'.length);
    const pack = createEmptyHiWordsPack(title);
    const file = await plugin.app.vault.create(path, serializeHiWordsPack(pack));
    plugin.settings.vocabularyBooks.push({ path: file.path, name: file.basename, enabled: true });
    await plugin.saveSettings();
    await plugin.vocabularyManager.reloadVocabularyBook(file.path);
    plugin.refreshHighlighter();
    await plugin.app.workspace.getLeaf('tab').openFile(file);
    return file;
}

class LeaveAIDraftModal extends Modal {
    constructor(plugin: HiWordsPlugin, onApply: () => void, onDiscard: () => void) {
        super(plugin.app);
        this.setTitle('AI draft not applied');
        this.contentEl.createEl('p', {
            text: 'Apply your AI draft before switching cards, or discard it and restore the original entry.',
        });
        const actions = this.contentEl.createDiv({ cls: 'hi-words-file-modal-actions' });
        const keepEditing = actions.createEl('button', { text: 'Keep editing' });
        keepEditing.onclick = () => this.close();
        const discard = actions.createEl('button', { text: 'Discard' });
        discard.onclick = () => {
            onDiscard();
            this.close();
        };
        const apply = actions.createEl('button', { text: 'Apply', cls: 'mod-cta' });
        apply.onclick = () => {
            onApply();
            this.close();
        };
    }
}

class DeleteCardModal extends Modal {
    constructor(plugin: HiWordsPlugin, word: string, onConfirm: () => void) {
        super(plugin.app);
        this.setTitle('Delete card');
        this.contentEl.createEl('p', { text: `Delete “${word}” from this collection? This changes the .hiwords file.` });
        const actions = this.contentEl.createDiv({ cls: 'hi-words-file-modal-actions' });
        const cancel = actions.createEl('button', { text: 'Cancel' });
        cancel.onclick = () => this.close();
        const confirm = actions.createEl('button', { text: 'Delete', cls: 'mod-warning' });
        confirm.onclick = () => {
            onConfirm();
            this.close();
        };
    }
}

function getCardSummary(card: HiWordsCard, kind: HiWordsPack['cardKind'], fields: HiWordsPack['fields'] = []): string {
    return cardTypeRegistry.get(kind).getSummary(card, fields);
}

function getCardKindLabel(kind: HiWordsPack['cardKind']): string {
    return cardTypeRegistry.get(kind).label.toLowerCase();
}

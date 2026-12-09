import { FAVORITES_SOURCE, favoriteEntryOf } from '../lexical/bookmarks';
import { createFavoriteButton } from './favorite-button';
import { dictText } from '../dictionary/text';
import { App, ItemView, MarkdownRenderer, Modal, Notice, setIcon, WorkspaceLeaf } from 'obsidian';
import type HiWordsPlugin from '../../main';
import type { CardDisplaySection, VocabularyBook, VocabularyBookDisplaySettings, WordDefinition } from '../utils';
import { mapCanvasColorToCSSVar, getColorWithOpacity, playWordTTS } from '../utils';
import { t } from '../i18n';
import { renderWordCard } from './word-card-renderer';
import { AddWordModal } from './add-word-modal';
import { WordPopoverActions } from './word-popover-actions';
import { isConceptCard, isCustomCard, isPersonCard, isWordCard } from '../schema/hiwords';
import { cardTypeRegistry, getOrderedCardDisplaySections } from '../knowledge';

export const LIBRARY_VIEW_TYPE = 'hi-words-library';

type StatusFilter = 'all' | 'learning' | 'mastered';
type TypeFilter = 'all' | 'word' | 'phrase' | 'person' | 'concept' | 'custom' | 'term';
const WORD_BATCH_SIZE = 200;

interface DisplaySectionOption {
    key: CardDisplaySection;
    label: string;
    previewByDefault: boolean;
}

interface BookStats {
    rawCount: number;
    uniqueCount: number;
    masteredCount: number;
    learningCount: number;
    progress: number;
}

function getCardSearchValues(definition: WordDefinition): string[] {
    const card = definition.card;
    if (!card || !definition.cardKind) return [];
    const values: string[] = [];
    if (isWordCard(card, definition.cardKind)) values.push(...card.data.meanings.flatMap(meaning => [...meaning.partsOfSpeech, meaning.definition || "", meaning.translation || ""]));
    if (isPersonCard(card, definition.cardKind)) values.push(
        card.data.summary,
        ...(card.data.nationalities || []),
        ...(card.data.occupations || []),
        ...(card.data.achievements || []).flatMap(item => [item.title, item.description || '']),
    );
    if (isConceptCard(card, definition.cardKind)) values.push(
        card.data.domain || '', card.data.definition, card.data.explanation || '',
        ...(card.data.principles || []), ...(card.data.misconceptions || []),
    );
    for (const field of definition.cardFields || []) {
        if (field.searchable === false) continue;
        const value = card.fieldValues?.[field.id];
        if (Array.isArray(value)) {
            for (const item of value) {
                if (typeof item === 'string') values.push(item);
                else values.push(item.alt || '', item.caption || '', item.source || '');
            }
        }
        else if (value !== undefined) values.push(String(value));
    }
    return values;
}

function getDefinitionType(definition: WordDefinition): Exclude<TypeFilter, 'all'> | undefined {
    if (definition.card && definition.cardKind && isPersonCard(definition.card, definition.cardKind)) return 'person';
    if (definition.card && definition.cardKind && isConceptCard(definition.card, definition.cardKind)) return 'concept';
    if (definition.card && definition.cardKind && isCustomCard(definition.card, definition.cardKind)) return 'custom';
    return definition.type;
}

function getLibraryRowSummary(definition: WordDefinition): string {
    const value = definition.card && definition.cardKind
        ? cardTypeRegistry.get(definition.cardKind).getSummary(definition.card, definition.cardFields)
        : definition.definition;
    return (value || definition.definition || '').replace(/\s+/g, ' ').trim();
}

class BookDisplaySettingsModal extends Modal {
    private plugin: HiWordsPlugin;
    private book: VocabularyBook;
    private onSaved: () => void | Promise<void>;
    private previewSections: CardDisplaySection[];
    private detailSections: CardDisplaySection[];
    private hiddenSections: CardDisplaySection[];
    private sectionOptions: DisplaySectionOption[];

    constructor(
        app: App,
        plugin: HiWordsPlugin,
        book: VocabularyBook,
        onSaved: () => void | Promise<void>,
        sectionOptions: DisplaySectionOption[]
    ) {
        super(app);
        this.plugin = plugin;
        this.book = book;
        this.onSaved = onSaved;
        this.sectionOptions = sectionOptions;
        const previewDefaults = this.sectionOptions.filter(option => option.previewByDefault).map(option => option.key);
        this.previewSections = this.normalizeSections(book.display?.previewSections || previewDefaults);
        const detailDefaults = this.sectionOptions.map(option => option.key).filter(section => !this.previewSections.includes(section));
        this.detailSections = this.normalizeSections(book.display?.detailSections || detailDefaults)
            .filter(section => !this.previewSections.includes(section));
        this.hiddenSections = this.normalizeSections(book.display?.hiddenSections || []);
        for (const section of this.sectionOptions.map(option => option.key)) {
            if (!this.previewSections.includes(section) && !this.detailSections.includes(section) && !this.hiddenSections.includes(section)) {
                this.detailSections.push(section);
            }
        }
        this.previewSections = this.orderByFile(this.previewSections);
        this.detailSections = this.orderByFile(this.detailSections);
    }

    onOpen() {
        this.titleEl.setText(t('library.book_display_settings'));
        this.contentEl.empty();
        this.contentEl.addClass('hi-words-library-display-modal');

        this.contentEl.createDiv({
            cls: 'setting-item-description',
            text: this.format(t('library.book_display_settings_desc'), this.book.name),
        });

        this.renderSectionOrder();

        const actions = this.contentEl.createDiv({ cls: 'hi-words-library-display-actions' });
        const reset = actions.createEl('button', { text: t('library.reset_display_settings') });
        reset.onclick = () => {
            this.previewSections = this.sectionOptions.filter(option => option.previewByDefault).map(option => option.key);
            this.detailSections = this.sectionOptions.map(option => option.key).filter(section => !this.previewSections.includes(section));
            this.hiddenSections = [];
            void this.saveAndClose().catch(error => {
                console.error('HiWords 保存显示设置失败:', error);
            });
        };

        const save = actions.createEl('button', { text: t('library.save_display_settings'), cls: 'mod-cta' });
        save.onclick = () => {
            void this.saveAndClose().catch(error => {
                console.error('HiWords 保存显示设置失败:', error);
            });
        };
    }

    private async saveAndClose() {
        const index = this.plugin.settings.vocabularyBooks.findIndex(book => book.path === this.book.path);
        if (index >= 0) {
            const nextDisplay: VocabularyBookDisplaySettings = {
                previewSections: this.previewSections,
                detailSections: this.detailSections,
                hiddenSections: this.hiddenSections,
            };
            this.plugin.settings.vocabularyBooks[index] = {
                ...this.plugin.settings.vocabularyBooks[index],
                display: nextDisplay,
            };
            await this.plugin.saveSettings();
            await this.onSaved();
        }
        this.close();
    }

    private renderSectionOrder() {
        const list = this.contentEl.createDiv({ cls: 'hi-words-library-display-list' });
        const renderZone = (title: string, sections: CardDisplaySection[], previewZone: boolean) => {
            list.createDiv({ cls: 'hi-words-library-display-zone', text: title });
            sections.forEach(section => {

                const isHidden = this.hiddenSections.includes(section);
                const row = list.createDiv({ cls: `hi-words-library-display-row ${isHidden ? 'is-hidden' : ''}` });
                const toggle = row.createEl('input', {
                    type: 'checkbox',
                    cls: 'hi-words-library-display-toggle',
                });
                toggle.checked = !isHidden;
                toggle.onchange = () => this.toggleSection(section, toggle.checked);
                row.createDiv({ cls: 'hi-words-library-display-row-label', text: this.getSectionLabel(section) });

                const actions = row.createDiv({ cls: 'hi-words-library-display-row-actions' });
                const moveLabel = previewZone ? 'Move to details' : 'Move to preview';
                const move = actions.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': moveLabel } });
                setIcon(move, previewZone ? 'arrow-down' : 'arrow-up');
                move.onclick = () => {
                    if (previewZone) {
                        this.previewSections = this.previewSections.filter(item => item !== section);
                        this.detailSections = this.orderByFile([...this.detailSections, section]);
                    } else {
                        this.detailSections = this.detailSections.filter(item => item !== section);
                        this.previewSections = this.orderByFile([...this.previewSections, section]);
                    }
                    this.onOpen();
                };
            });
        };
        renderZone(t('library.preview_area'), this.orderByFile(this.previewSections), true);
        renderZone(t('library.detail_area'), this.orderByFile(this.detailSections), false);
    }

    private toggleSection(section: CardDisplaySection, visible: boolean) {
        if (visible && this.hiddenSections.includes(section)) {
            this.hiddenSections = this.hiddenSections.filter(item => item !== section);
        }
        if (!visible && !this.hiddenSections.includes(section)) {
            this.hiddenSections.push(section);
        }

        this.onOpen();
    }

    private getSectionLabel(section: CardDisplaySection): string {
        const option = this.sectionOptions.find(item => item.key === section);
        return option?.label || section;
    }

    private normalizeSections(sections: CardDisplaySection[]): CardDisplaySection[] {
        const allowed = new Set(this.sectionOptions.map(option => option.key));
        const normalized: CardDisplaySection[] = [];
        for (const section of sections) {
            if (allowed.has(section) && !normalized.includes(section)) {
                normalized.push(section);
            }
        }
        return normalized;
    }

    private orderByFile(sections: CardDisplaySection[]): CardDisplaySection[] {
        const selected = new Set(sections);
        return this.sectionOptions.map(option => option.key).filter(section => selected.has(section));
    }

    private format(template: string, ...values: string[]): string {
        return values.reduce((result, value, index) => result.replace(new RegExp(`\\{${index}\\}`, 'g'), value), template);
    }
}

export class HiWordsLibraryView extends ItemView {
    private plugin: HiWordsPlugin;
    private selectedBookPath = '';
    private query = '';
    private statusFilter: StatusFilter = 'all';
    private typeFilter: TypeFilter = 'all';
    private visibleWordCount = WORD_BATCH_SIZE;
    private bookStatsCache = new Map<string, BookStats>();
    private bookDefinitionsCache = new Map<string, WordDefinition[]>();
    private searchTimer: number | null = null;
    private wordListEl: HTMLElement | null = null;
    private detailEl: HTMLElement | null = null;
    private isLoadingMoreWords = false;
    private activeTooltip: HTMLElement | null = null;
    private tooltipShowTimer: number | null = null;
    private tooltipHideTimer: number | null = null;
    private renderToken = 0;
    private resizeObserver: ResizeObserver | null = null;
    private loadMoreObserver: IntersectionObserver | null = null;
    private readonly popoverActions: WordPopoverActions;

    constructor(leaf: WorkspaceLeaf, plugin: HiWordsPlugin) {
        super(leaf);
        this.plugin = plugin;
        this.popoverActions = new WordPopoverActions(plugin);
    }

    getViewType(): string {
        return LIBRARY_VIEW_TYPE;
    }

    getDisplayText(): string {
        return t('library.title');
    }

    getIcon(): string {
        return 'library-big';
    }

    async onOpen() {
        const content = this.containerEl.children[1] as HTMLElement;
        content.empty();
        this.observeLibraryWidth(content);
        await this.render();
    }

    async refresh() {
        this.clearCaches();
        await this.render();
    }

    async onClose() {
        if (this.searchTimer !== null) {
            window.clearTimeout(this.searchTimer);
            this.searchTimer = null;
        }
        this.clearTooltipTimers();
        this.removeTooltip();
        this.popoverActions.destroy();
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        this.loadMoreObserver?.disconnect();
        this.loadMoreObserver = null;
        this.wordListEl = null;
        this.detailEl = null;
    }

    private async render() {
        const token = ++this.renderToken;
        const content = this.containerEl.children[1] as HTMLElement;
        const root = createDiv();
        this.removeTooltip();
        root.addClass('hi-words-library');
        this.wordListEl = null;
        this.detailEl = null;

        const enabledBooks = this.plugin.settings.vocabularyBooks.filter(book => book.enabled);
        if (!this.selectedBookPath && !enabledBooks.length && this.plugin.favoritesService.all().length) this.selectedBookPath = FAVORITES_SOURCE;
        if (!this.selectedBookPath && enabledBooks.length > 0) {
            this.selectedBookPath = enabledBooks[0].path;
        }

        const studyItems = this.plugin.vocabularyManager.getStudyItems();
        const totalCards = await this.getTotalRawCount();
        const masteredCount = studyItems.filter(item => item.mastered).length;
        const learningCount = studyItems.length - masteredCount;

        this.renderHeader(root, {
            totalBooks: this.plugin.settings.vocabularyBooks.length,
            enabledBooks: enabledBooks.length,
            totalCards,
            uniqueItems: studyItems.length,
            masteredCount,
            learningCount,
            progress: studyItems.length > 0 ? masteredCount / studyItems.length : 0,
        });

        const body = root.createDiv({ cls: 'hi-words-library-body' });
        await this.renderBookList(body);
        await this.renderBookDetail(body);

        if (token !== this.renderToken) return;

        content.empty();
        content.removeClass('hi-words-library');
        while (root.firstChild) {
            content.appendChild(root.firstChild);
        }
        content.addClass('hi-words-library');
        this.updateResponsiveClasses(content);
        this.observeLoadMoreSentinel(content);
    }

    private observeLibraryWidth(content: HTMLElement) {
        this.resizeObserver?.disconnect();
        this.updateResponsiveClasses(content);

        if (typeof ResizeObserver === 'undefined') {
            return;
        }

        this.resizeObserver = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            this.updateResponsiveClasses(content, entry.contentRect.width);
        });
        this.resizeObserver.observe(content);
    }

    private updateResponsiveClasses(content: HTMLElement, width = content.getBoundingClientRect().width) {
        content.toggleClass('is-narrow', width > 0 && width < 900);
        content.toggleClass('is-compact', width > 0 && width < 560);
        this.observeLoadMoreSentinel(content);
    }

    private clearCaches() {
        this.bookStatsCache.clear();
        this.bookDefinitionsCache.clear();
    }

    private renderHeader(root: HTMLElement, stats: {
        totalBooks: number;
        enabledBooks: number;
        totalCards: number;
        uniqueItems: number;
        masteredCount: number;
        learningCount: number;
        progress: number;
    }) {
        const header = root.createDiv({ cls: 'hi-words-library-header' });
        const title = header.createDiv({ cls: 'hi-words-library-title' });
        title.createEl('h2', { text: t('library.title') });
        title.createEl('p', { text: t('library.description') });

        const actions = header.createDiv({ cls: 'hi-words-library-actions' });
        const refreshButton = actions.createEl('button', { cls: 'hi-words-library-button' });
        setIcon(refreshButton, 'refresh-cw');
        refreshButton.createSpan({ text: t('library.refresh') });
        refreshButton.onclick = () => {
            void (async () => {
                await this.plugin.vocabularyManager.loadAllVocabularyBooks();
                this.clearCaches();
                this.plugin.refreshHighlighter();
                await this.render();
                new Notice(t('notices.vocabulary_refreshed'));
            })().catch(error => {
                console.error('HiWords 刷新词库失败:', error);
            });
        };

        const statsEl = root.createDiv({ cls: 'hi-words-library-stats' });
        this.addStat(statsEl, t('library.books'), `${stats.enabledBooks}/${stats.totalBooks}`);
        this.addStat(statsEl, t('library.cards'), stats.totalCards.toLocaleString());
        this.addStat(statsEl, t('library.items'), stats.uniqueItems.toLocaleString());
        this.addStat(statsEl, t('library.learning'), stats.learningCount.toLocaleString());
        this.addStat(statsEl, t('library.mastered'), stats.masteredCount.toLocaleString());
        this.addStat(statsEl, t('library.total_progress'), this.formatPercent(stats.progress));
    }

    private addStat(container: HTMLElement, label: string, value: string) {
        const item = container.createDiv({ cls: 'hi-words-library-stat' });
        item.createSpan({ text: label });
        item.createEl('strong', { text: value });
    }

    private async renderBookList(container: HTMLElement) {
        const aside = container.createDiv({ cls: 'hi-words-library-books' });
        aside.createEl('h3', { text: t('library.books') });
        const favorites = aside.createEl('button', { cls: `hi-words-library-collection-filter${this.selectedBookPath === FAVORITES_SOURCE ? ' is-selected' : ''}`, attr: { type: 'button', 'aria-pressed': String(this.selectedBookPath === FAVORITES_SOURCE) } });
        setIcon(favorites, 'star'); favorites.createSpan({ text: `${dictText('favorites')} (${this.plugin.favoritesService.all().length})` });
        favorites.onclick = () => { this.selectedBookPath = FAVORITES_SOURCE; this.resetVisibleWords(); void this.render(); };

        if (this.plugin.settings.vocabularyBooks.length === 0) {
            aside.createDiv({ cls: 'hi-words-library-empty', text: t('settings.no_vocabulary_books') });
            return;
        }

        for (const book of this.plugin.settings.vocabularyBooks) {
            const stats = await this.getBookStats(book);
            const row = aside.createDiv({
                cls: `hi-words-library-book ${book.path === this.selectedBookPath ? 'is-selected' : ''} ${!book.enabled ? 'is-disabled' : ''}`,
            });
            row.onclick = () => {
                void (async () => {
                    if (this.selectedBookPath === book.path) return;
                    this.selectedBookPath = book.path;
                    this.resetVisibleWords();
                    await this.render();
                })().catch(error => {
                    console.error('HiWords 切换词库失败:', error);
                });
            };

            const main = row.createDiv({ cls: 'hi-words-library-book-main' });
            main.createEl('strong', { text: book.name });
            main.createSpan({
                text: this.format(t('library.book_stat'), this.getBookType(book), stats.rawCount.toLocaleString(), stats.uniqueCount.toLocaleString()),
            });

            const meta = row.createDiv({ cls: 'hi-words-library-book-meta' });
            meta.createSpan({ text: book.enabled ? t('library.enabled') : t('library.disabled') });
            meta.createSpan({ text: this.formatPercent(stats.progress) });
        }
    }

    private async renderBookDetail(container: HTMLElement) {
        const section = container.createDiv({ cls: 'hi-words-library-detail' });
        this.detailEl = section;
        section.onscroll = () => {
            this.removeTooltip();
            void this.loadMoreWordsIfNeeded();
        };

        const book = this.selectedBookPath === FAVORITES_SOURCE ? { path: FAVORITES_SOURCE, name: dictText('favorites'), enabled: true } : this.plugin.settings.vocabularyBooks.find(item => item.path === this.selectedBookPath);
        if (!book) {
            section.createDiv({ cls: 'hi-words-library-empty', text: t('library.select_book') });
            return;
        }

        const stats = await this.getBookStats(book);
        const header = section.createDiv({ cls: 'hi-words-library-detail-header' });
        const title = header.createDiv();
        title.createEl('h3', { text: book.name });
        title.createEl('p', { text: book.path === FAVORITES_SOURCE ? dictText('bookmarksDescription') : book.path });
        if (book.path.endsWith('.hiwords')) {
            const displaySections = this.getAvailableDisplaySections(await this.getRawDefinitions(book.path));
            const detailActions = header.createDiv({ cls: 'hi-words-library-actions' });
            const displayButton = this.addIconButton(detailActions, 'settings', t('library.book_display_settings'), () => {
                new BookDisplaySettingsModal(this.app, this.plugin, book, () => {
                    void (async () => {
                        this.clearCaches();
                        await this.render();
                    })().catch(error => {
                        console.error('HiWords 更新显示设置失败:', error);
                    });
                }, displaySections).open();
            });
            displayButton.addClass('hi-words-library-book-settings-button');
        }

        const summary = section.createDiv({ cls: 'hi-words-library-book-summary' });
        this.addStat(summary, t('library.type'), this.getBookType(book));
        this.addStat(summary, t('library.cards'), stats.rawCount.toLocaleString());
        this.addStat(summary, t('library.items'), stats.uniqueCount.toLocaleString());
        this.addStat(summary, t('library.learning'), stats.learningCount.toLocaleString());
        this.addStat(summary, t('library.mastered'), stats.masteredCount.toLocaleString());
        this.addStat(summary, t('library.progress'), this.formatPercent(stats.progress));

        this.renderFilters(section);
        await this.renderWords(section, book);
    }

    private renderFilters(section: HTMLElement) {
        const filters = section.createDiv({ cls: 'hi-words-library-filters' });
        const search = filters.createEl('input', {
            type: 'search',
            placeholder: t('library.search_placeholder'),
            value: this.query,
        });
        search.oninput = () => {
            this.query = search.value;
            this.resetVisibleWords();
            this.scheduleRender();
        };

        const statusSelect = filters.createEl('select', { attr: { 'aria-label': t('library.all_statuses') } });
        this.addOption(statusSelect, 'all', t('library.all_statuses'), this.statusFilter);
        this.addOption(statusSelect, 'learning', t('library.learning'), this.statusFilter);
        this.addOption(statusSelect, 'mastered', t('library.mastered'), this.statusFilter);
        statusSelect.onchange = () => {
            this.statusFilter = statusSelect.value as StatusFilter;
            this.resetVisibleWords();
            void this.render().catch(error => {
                console.error('HiWords 渲染词库状态筛选失败:', error);
            });
        };

        const typeSelect = filters.createEl('select', { attr: { 'aria-label': t('library.all_types') } });
        this.addOption(typeSelect, 'all', t('library.all_types'), this.typeFilter);
        this.addOption(typeSelect, 'word', 'Word', this.typeFilter);
        this.addOption(typeSelect, 'phrase', 'Phrase', this.typeFilter);
        this.addOption(typeSelect, 'person', 'Person', this.typeFilter);
        this.addOption(typeSelect, 'concept', 'Concept', this.typeFilter);
        this.addOption(typeSelect, 'custom', 'Custom', this.typeFilter);
        this.addOption(typeSelect, 'term', 'Term', this.typeFilter);
        typeSelect.onchange = () => {
            this.typeFilter = typeSelect.value as TypeFilter;
            this.resetVisibleWords();
            void this.render().catch(error => {
                console.error('HiWords 渲染词库类型筛选失败:', error);
            });
        };

    }

    private addOption(select: HTMLSelectElement, value: string, label: string, current: string) {
        const option = select.createEl('option', { text: label, value });
        option.selected = value === current;
    }

    private async renderWords(section: HTMLElement, book: VocabularyBook) {
        const list = section.createDiv({ cls: 'hi-words-library-word-list' });
        this.wordListEl = list;
        await this.populateWordList(list, book);
    }

    private async populateWordList(list: HTMLElement, book: VocabularyBook) {
        list.empty();
        const definitions = await this.getBookStudyDefinitions(book.path);
        const filtered = definitions.filter(definition => this.matchesFilters(definition));
        this.visibleWordCount = Math.min(Math.max(this.visibleWordCount, WORD_BATCH_SIZE), Math.max(filtered.length, WORD_BATCH_SIZE));
        const visible = filtered.slice(0, this.visibleWordCount);

        if (filtered.length === 0) {
            list.createDiv({ cls: 'hi-words-library-empty', text: t('library.no_results') });
            return;
        }

        for (const definition of visible) {
            this.renderWordRow(list, definition);
        }

        this.renderWordLoadState(list, visible.length, filtered.length);
    }

    private async refreshWordList() {
        if (!this.wordListEl) {
            await this.render();
            return;
        }

        const book = this.selectedBookPath === FAVORITES_SOURCE ? { path: FAVORITES_SOURCE, name: dictText('favorites'), enabled: true } : this.plugin.settings.vocabularyBooks.find(item => item.path === this.selectedBookPath);
        if (!book) {
            await this.render();
            return;
        }

        await this.populateWordList(this.wordListEl, book);
    }

    private async loadMoreWordsIfNeeded(checkScrollPosition = true) {
        if (this.isLoadingMoreWords || !this.detailEl || !this.wordListEl) return;

        if (checkScrollPosition) {
            const distanceToBottom = this.detailEl.scrollHeight - this.detailEl.scrollTop - this.detailEl.clientHeight;
            if (distanceToBottom > 160) return;
        }

        const book = this.selectedBookPath === FAVORITES_SOURCE ? { path: FAVORITES_SOURCE, name: dictText('favorites'), enabled: true } : this.plugin.settings.vocabularyBooks.find(item => item.path === this.selectedBookPath);
        if (!book) return;

        const definitions = await this.getBookStudyDefinitions(book.path);
        const filteredCount = definitions.filter(definition => this.matchesFilters(definition)).length;
        if (this.visibleWordCount >= filteredCount) return;

        this.isLoadingMoreWords = true;
        const scrollTop = this.detailEl.scrollTop;
        this.visibleWordCount = Math.min(this.visibleWordCount + WORD_BATCH_SIZE, filteredCount);
        await this.populateWordList(this.wordListEl, book);
        this.detailEl.scrollTop = scrollTop;
        this.isLoadingMoreWords = false;
        this.observeLoadMoreSentinel(this.containerEl.children[1] as HTMLElement);
    }

    private renderWordLoadState(container: HTMLElement, visible: number, total: number) {
        const state = container.createDiv({
            cls: 'hi-words-library-load-state',
            attr: { 'data-hi-words-load-state': 'true' },
        });
        state.createSpan({
            text: visible < total
                ? this.format(t('library.load_more'), visible.toLocaleString(), total.toLocaleString())
                : this.format(t('library.loaded_all'), total.toLocaleString()),
        });
    }

    private observeLoadMoreSentinel(content: HTMLElement) {
        this.loadMoreObserver?.disconnect();
        this.loadMoreObserver = null;

        const sentinel = content.querySelector('[data-hi-words-load-state="true"]');
        if (!(sentinel instanceof HTMLElement) || typeof IntersectionObserver === 'undefined') {
            return;
        }

        this.loadMoreObserver = new IntersectionObserver((entries) => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            void this.loadMoreWordsIfNeeded(false).catch(error => {
                console.error('HiWords 加载更多词条失败:', error);
            });
        }, {
            root: content.classList.contains('is-narrow') ? null : this.detailEl,
            rootMargin: '160px',
        });
        this.loadMoreObserver.observe(sentinel);
    }

    private resetVisibleWords() {
        this.visibleWordCount = WORD_BATCH_SIZE;
        if (this.detailEl) {
            this.detailEl.scrollTop = 0;
        }
    }

    private renderWordRow(container: HTMLElement, definition: WordDefinition) {
        const row = container.createDiv({
            cls: `hi-words-library-word ${definition.mastered ? 'is-mastered' : ''}`,
            attr: { role: 'button', tabindex: '0' },
        });
        row.onclick = () => {
            this.removeTooltip();
            void this.plugin.showWordInSidebar(definition, 'library').catch(error => {
                console.error('HiWords 打开词卡详情失败:', error);
            });
        };
        row.onkeydown = (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            this.removeTooltip();
            void this.plugin.showWordInSidebar(definition, 'library').catch(error => {
                console.error('HiWords 打开词卡详情失败:', error);
            });
        };
        if (definition.color) {
            const accent = mapCanvasColorToCSSVar(definition.color, 'var(--color-base-60)');
            row.style.setProperty('--word-card-accent-color', accent);
            row.style.setProperty('--word-card-bg-color', getColorWithOpacity(accent, 0.08));
        }

        const main = row.createDiv({ cls: 'hi-words-library-word-main' });
        const title = main.createDiv({ cls: 'hi-words-library-word-title' });
        const word = title.createSpan({
            text: definition.word,
            cls: 'hi-words-library-word-name',
        });
        const pronounceable = !definition.cardKind || cardTypeRegistry.get(definition.cardKind).capabilities.pronounceable;
        if (pronounceable) {
            word.setAttribute('role', 'button');
            word.setAttribute('tabindex', '0');
            word.onclick = (event) => {
                event.stopPropagation();
                void playWordTTS(this.plugin, definition.word).catch(error => {
                    console.error('HiWords 播放发音失败:', error);
                });
            };
            word.onkeydown = (event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                void playWordTTS(this.plugin, definition.word).catch(error => {
                    console.error('HiWords 播放发音失败:', error);
                });
            };
        } else {
            word.addClass('is-not-pronounceable');
        }
        word.onmouseenter = () => this.scheduleTooltip(word, definition);
        word.onmouseleave = () => this.scheduleTooltipHide();
        const summary = getLibraryRowSummary(definition);
        if (summary) main.createDiv({ cls: 'hi-words-library-summary', text: summary, attr: { title: summary } });
        if (definition.aliases?.length) {
            main.createDiv({ cls: 'hi-words-library-aliases', text: definition.aliases.join(', ') });
        }

        const actions = row.createDiv({ cls: 'hi-words-library-actions' });
        const bookmarkEntry = favoriteEntryOf(definition);
        if (bookmarkEntry) createFavoriteButton(this.plugin, bookmarkEntry, actions);
        if (definition.bookmarkOnly) {
            this.addCardAction(actions, 'book-plus', dictText('addToVocabulary'), () => this.plugin.addOrEditWord(definition.word, '', definition.definition, bookmarkEntry));
        } else if (definition.source.endsWith('.hiwords') && definition.card) {
            this.addCardAction(actions, 'lucide-pen', t('library.edit_word'), () => {
                this.removeTooltip();
                void this.plugin.openHiWordsDefinition(definition).catch(error => {
                    console.error('HiWords 打开词库编辑器失败:', error);
                });
            });
        } else if (!definition.source.endsWith('.hiwords')) {
            this.addCardAction(actions, 'lucide-pen', t('library.edit_word'), () => {
                this.removeTooltip();
                new AddWordModal(this.app, this.plugin, definition.word, '', true, '', definition).open();
            });
        }
        this.addMasteredToggle(actions, definition);
    }

    private scheduleTooltip(target: HTMLElement, definition: WordDefinition) {
        if (this.tooltipHideTimer !== null) {
            window.clearTimeout(this.tooltipHideTimer);
            this.tooltipHideTimer = null;
        }
        if (this.tooltipShowTimer !== null) {
            window.clearTimeout(this.tooltipShowTimer);
        }

        this.tooltipShowTimer = window.setTimeout(() => {
            this.tooltipShowTimer = null;
            void this.showDefinitionTooltip(target, definition);
        }, 120);
    }

    private scheduleTooltipHide() {
        if (this.tooltipShowTimer !== null) {
            window.clearTimeout(this.tooltipShowTimer);
            this.tooltipShowTimer = null;
        }
        if (this.tooltipHideTimer !== null) {
            window.clearTimeout(this.tooltipHideTimer);
        }

        this.tooltipHideTimer = window.setTimeout(() => {
            this.tooltipHideTimer = null;
            this.removeTooltip();
        }, 100);
    }

    private async showDefinitionTooltip(target: HTMLElement, definition: WordDefinition) {
        this.removeTooltip();

        const tooltip = createDiv();
        tooltip.className = 'hi-words-tooltip hi-words-library-tooltip';
        if (definition.card) {
            tooltip.classList.add('hi-words-tooltip-structured');
        }

        tooltip.addEventListener('mouseenter', () => {
            if (this.tooltipHideTimer !== null) {
                window.clearTimeout(this.tooltipHideTimer);
                this.tooltipHideTimer = null;
            }
        });
        tooltip.addEventListener('mouseleave', () => {
            if (tooltip.hasClass('is-subview')) return;
            this.scheduleTooltipHide();
        });

        const titleContainer = tooltip.createDiv({ cls: 'hi-words-tooltip-title-container' });
        const title = titleContainer.createDiv({ cls: 'hi-words-tooltip-title', text: definition.word });
        title.onclick = (event) => {
            event.stopPropagation();
            void playWordTTS(this.plugin, definition.word).catch(error => {
                console.error('HiWords 播放发音失败:', error);
            });
        };

        if (this.plugin.masteredService.isEnabled) {
            const masteredButton = titleContainer.createDiv({
                cls: 'hi-words-card-action hi-words-tooltip-title-mastered-button hi-words-mastered-toggle',
                attr: { role: 'button', tabindex: '0' },
            });
            let mastered = !!definition.mastered;
            let busy = false;
            const renderMasteredState = () => {
                masteredButton.empty();
                masteredButton.dataset.mastered = String(mastered);
                setIcon(masteredButton, mastered ? 'undo-2' : 'check-check');
                masteredButton.createSpan({
                    cls: 'hi-words-visually-hidden',
                    text: mastered ? t('library.unmark_mastered') : t('library.mark_mastered'),
                });
            };
            const toggleMastered = async () => {
                if (busy) return;
                busy = true;
                masteredButton.setAttribute('aria-disabled', 'true');
                try {
                    if (mastered) {
                        await this.plugin.masteredService.unmarkWordAsMastered(definition.source, definition.nodeId, definition.word);
                    } else {
                        await this.plugin.masteredService.markWordAsMastered(definition.source, definition.nodeId, definition.word);
                    }
                    mastered = !mastered;
                    definition.mastered = mastered;
                    renderMasteredState();
                    const row = target.closest<HTMLElement>('.hi-words-library-word');
                    row?.toggleClass('is-mastered', mastered);
                    const rowAction = row?.querySelector<HTMLElement>('.hi-words-library-mastered-toggle');
                    if (rowAction) {
                        const label = mastered ? t('library.unmark_mastered') : t('library.mark_mastered');
                        rowAction.empty();
                        rowAction.dataset.mastered = String(mastered);
                        setIcon(rowAction, mastered ? 'undo-2' : 'check-check');
                        rowAction.createSpan({ cls: 'hi-words-visually-hidden', text: label });
                    }
                    this.clearCaches();
                } catch (error) {
                    console.error('HiWords 切换已掌握状态失败:', error);
                } finally {
                    busy = false;
                    masteredButton.removeAttribute('aria-disabled');
                }
            };
            masteredButton.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                void toggleMastered();
            });
            masteredButton.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                void toggleMastered();
            });
            renderMasteredState();
        }

        const content = tooltip.createDiv({ cls: 'hi-words-tooltip-content' });
        content.addClass(this.plugin.settings.blurDefinitions ? 'hi-words-definition blur-enabled' : 'hi-words-definition');

        activeDocument.body.appendChild(tooltip);
        this.activeTooltip = tooltip;

        if (definition.card) {
            renderWordCard(content, definition, {
                mode: 'popover',
                app: this.app,
                pronunciationVariant: this.plugin.settings.pronunciationVariant || 'us',
                onPronunciationClick: (variant) => {
                    void playWordTTS(this.plugin, definition.word, variant).catch(error => {
                        console.error('HiWords 播放发音失败:', error);
                    });
                },
                display: this.plugin.getVocabularyBookDisplaySettings(definition.source),
            });
        } else {
            await this.renderTooltipMarkdown(content, definition);
        }

        this.popoverActions.render({
            tooltip,
            contentEl: content,
            wordDef: definition,
            currentSentence: '',
            contextQuery: definition.word,
            sourcePath: '',
            onOpenDetail: () => {
                this.removeTooltip();
                void this.plugin.showWordInSidebar(definition, 'library').catch(error => {
                    console.error('HiWords 打开词卡详情失败:', error);
                });
            },
            onClose: () => this.removeTooltip(),
        });

        this.positionTooltip(target, tooltip);
    }

    private async renderTooltipMarkdown(container: HTMLElement, definition: WordDefinition) {
        const content = this.getTooltipDefinitionContent(definition);
        if (!content.trim()) {
            container.textContent = t('sidebar.no_definition');
            return;
        }

        try {
            await MarkdownRenderer.render(this.app, content, container, definition.source, this);
        } catch (error) {
            console.error('Failed to render library definition tooltip:', error);
            container.textContent = content;
        }
    }

    private getTooltipDefinitionContent(definition: WordDefinition): string {
        const sections = definition.sections;
        if (sections?.length && (this.plugin.settings.enableSectionTabs ?? true)) {
            return sections[0].content;
        }

        return definition.rawDefinition || definition.definition || '';
    }

    private positionTooltip(target: HTMLElement, tooltip: HTMLElement) {
        window.requestAnimationFrame(() => {
            const rect = target.getBoundingClientRect();
            const tooltipRect = tooltip.getBoundingClientRect();
            const margin = 10;
            let left = rect.left;
            let top = rect.bottom + 6;

            if (left + tooltipRect.width > window.innerWidth - margin) {
                left = window.innerWidth - tooltipRect.width - margin;
            }
            if (top + tooltipRect.height > window.innerHeight - margin) {
                top = rect.top - tooltipRect.height - 6;
            }

            tooltip.style.left = `${Math.max(margin, left)}px`;
            tooltip.style.top = `${Math.max(margin, top)}px`;
        });
    }

    private clearTooltipTimers() {
        if (this.tooltipShowTimer !== null) {
            window.clearTimeout(this.tooltipShowTimer);
            this.tooltipShowTimer = null;
        }
        if (this.tooltipHideTimer !== null) {
            window.clearTimeout(this.tooltipHideTimer);
            this.tooltipHideTimer = null;
        }
    }

    private removeTooltip() {
        this.popoverActions.cancel();
        if (this.activeTooltip?.parentNode) {
            this.activeTooltip.parentNode.removeChild(this.activeTooltip);
        }
        this.activeTooltip = null;
    }

    private addIconButton(container: HTMLElement, icon: string, label: string, onClick: () => Promise<void> | void) {
        const button = container.createEl('button', { cls: 'clickable-icon hi-words-library-icon-button', attr: { 'aria-label': label } });
        setIcon(button, icon);
        button.onclick = (event) => {
            event.stopPropagation();
            void Promise.resolve(onClick()).catch(error => {
                console.error('HiWords 执行图标按钮操作失败:', error);
            });
        };
        return button;
    }

    private addCardAction(container: HTMLElement, icon: string, label: string, onClick: () => Promise<void> | void): HTMLElement {
        const action = container.createDiv({
            cls: 'hi-words-card-action hi-words-library-edit-action',
            attr: { role: 'button', tabindex: '0' },
        });
        setIcon(action, icon);
        action.createSpan({ cls: 'hi-words-visually-hidden', text: label });
        const activate = (event: Event) => {
            event.preventDefault();
            event.stopPropagation();
            void Promise.resolve(onClick()).catch(error => {
                console.error('HiWords 执行词卡操作失败:', error);
            });
        };
        action.addEventListener('click', activate);
        action.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            activate(event);
        });
        return action;
    }

    private addMasteredToggle(container: HTMLElement, definition: WordDefinition): HTMLElement {
        const toggle = container.createDiv({
            cls: 'hi-words-card-action hi-words-mastered-toggle hi-words-library-mastered-toggle',
            attr: { role: 'button', tabindex: '0' },
        });
        let mastered = !!definition.mastered;
        let busy = false;
        const renderState = () => {
            toggle.empty();
            toggle.dataset.mastered = String(mastered);
            setIcon(toggle, mastered ? 'undo-2' : 'check-check');
            toggle.createSpan({
                cls: 'hi-words-visually-hidden',
                text: mastered ? t('library.unmark_mastered') : t('library.mark_mastered'),
            });
        };
        const activate = async () => {
            if (busy) return;
            busy = true;
            toggle.setAttribute('aria-disabled', 'true');
            try {
                if (mastered) {
                    await this.plugin.masteredService.unmarkWordAsMastered(definition.source, definition.nodeId, definition.word);
                } else {
                    await this.plugin.masteredService.markWordAsMastered(definition.source, definition.nodeId, definition.word);
                }
                mastered = !mastered;
                definition.mastered = mastered;
                renderState();
                this.clearCaches();
                await this.render();
            } catch (error) {
                console.error('HiWords 切换已掌握状态失败:', error);
            } finally {
                busy = false;
                toggle.removeAttribute('aria-disabled');
            }
        };
        toggle.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            void activate();
        });
        toggle.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            void activate();
        });
        renderState();
        return toggle;
    }

    private matchesFilters(definition: WordDefinition): boolean {
        if (this.statusFilter === 'learning' && definition.mastered) return false;
        if (this.statusFilter === 'mastered' && !definition.mastered) return false;
        if (this.typeFilter !== 'all' && getDefinitionType(definition) !== this.typeFilter) return false;

        const query = this.query.trim().toLowerCase();
        if (!query) return true;

        return [
            definition.word,
            definition.studyKey || '',
            definition.type || '',
            definition.language || '',
            ...(definition.aliases || []),
            ...getCardSearchValues(definition),
        ].some(value => value.toLowerCase().includes(query));
    }

    private async getTotalRawCount(): Promise<number> {
        let count = 0;
        for (const book of this.plugin.settings.vocabularyBooks) {
            count += (await this.getRawDefinitions(book.path)).length;
        }
        return count;
    }

    private async getBookStats(book: VocabularyBook): Promise<BookStats> {
        const cached = this.bookStatsCache.get(book.path);
        if (cached) return cached;

        const rawDefinitions = await this.getRawDefinitions(book.path);
        const unique = this.uniqueDefinitions(rawDefinitions);
        const masteredCount = unique.filter(definition => definition.mastered).length;
        const learningCount = unique.length - masteredCount;

        const stats = {
            rawCount: rawDefinitions.length,
            uniqueCount: unique.length,
            masteredCount,
            learningCount,
            progress: unique.length > 0 ? masteredCount / unique.length : 0,
        };
        this.bookStatsCache.set(book.path, stats);
        return stats;
    }

    private async getBookStudyDefinitions(bookPath: string): Promise<WordDefinition[]> {
        const definitions = await this.getRawDefinitions(bookPath);
        return this.uniqueDefinitions(definitions);
    }

    private async getRawDefinitions(bookPath: string): Promise<WordDefinition[]> {
        const cached = this.bookDefinitionsCache.get(bookPath);
        if (cached) return cached;

        const definitions = await this.plugin.vocabularyManager.getWordDefinitionsByBook(bookPath);
        this.bookDefinitionsCache.set(bookPath, definitions);
        return definitions;
    }

    private getAvailableDisplaySections(definitions: WordDefinition[]): DisplaySectionOption[] {
        const cardKind = definitions.find(definition => definition.card && definition.cardKind)?.cardKind;
        if (!cardKind) return [];
        const cards = definitions
            .filter(definition => definition.cardKind === cardKind && definition.card)
            .map(definition => definition.card!);
        const moduleOrder = definitions.find(definition => definition.cardKind === cardKind)?.cardModuleOrder;
        const fields = definitions.find(definition => definition.cardKind === cardKind)?.cardFields;
        return getOrderedCardDisplaySections(cardKind, moduleOrder, fields)
            .filter(section => section.id.startsWith('field:') || cards.some(card => section.isAvailable(card)))
            .map(section => ({
                key: section.id,
                label: section.label,
                previewByDefault: Boolean(section.previewByDefault),
            }));
    }

    private scheduleRender() {
        if (this.searchTimer !== null) {
            window.clearTimeout(this.searchTimer);
        }

        this.searchTimer = window.setTimeout(() => {
            this.searchTimer = null;
            void this.refreshWordList();
        }, 160);
    }

    private uniqueDefinitions(definitions: WordDefinition[]): WordDefinition[] {
        const byKey = new Map<string, WordDefinition>();
        definitions.forEach(definition => {
            const key = definition.studyKey || `${definition.source}:${definition.nodeId}`;
            const existing = byKey.get(key);
            if (!existing || (!existing.card && definition.card)) {
                byKey.set(key, definition);
            }
        });
        return [...byKey.values()].sort((a, b) => a.word.localeCompare(b.word));
    }

	private getBookType(book: VocabularyBook): string {
		if (book.path === FAVORITES_SOURCE) return dictText('favorites');
		if (book.path.endsWith('.hiwords')) return '.hiwords';
		if (book.path.endsWith('.canvas')) return '.canvas';
		return 'file';
	}

    private formatPercent(value: number): string {
        return `${Math.round(value * 100)}%`;
    }

    private format(template: string, ...values: string[]): string {
        return values.reduce((result, value, index) => result.replace(new RegExp(`\\{${index}\\}`, 'g'), value), template);
    }

}

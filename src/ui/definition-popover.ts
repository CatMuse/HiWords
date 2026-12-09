import { favoriteEntryOf } from '../lexical/bookmarks';
import { createFavoriteButton } from './favorite-button';
import { renderLearningAIAction } from './learning-ai-action';
import { lexicalDefinition } from '../lexical/types';
import { createWordPopoverShell, positionWordPopover } from './word-popover-shell';
import type { PopoverContext } from './popover-context';
import type { WordDefinition } from '../utils/types';
import { App, MarkdownRenderer, MarkdownView, Notice, setIcon, Component, View } from 'obsidian';
import { VocabularyManager, MasteredService } from '../core';
import { playWordTTS } from '../utils';
import { t } from '../i18n';
import HiWordsPlugin from '../../main';
import { renderWordCard } from './word-card-renderer';
import { isWordCard } from '../schema/hiwords';
import { getPopoverTargetSentence, WordPopoverActions } from './word-popover-actions';

interface HoverLinkWorkspace {
    trigger(name: 'hover-link', payload: {
        event: Event;
        source: string;
        hoverParent: HTMLElement;
        target: HTMLElement;
        linktext: string;
        sourcePath: string;
    }): void;
}

interface SearchViewLike {
    setQuery?: (query: string) => void;
}

export class DefinitionPopover extends Component {
    private app: App;
    private plugin: HiWordsPlugin;
    private externalContext?: PopoverContext;
    private renderRevision = 0;
    private externalListeners?: Component;
    private activeTooltip: HTMLElement | null = null;
    private vocabularyManager: VocabularyManager | null = null;
    private masteredService: MasteredService | null = null;
    private eventHandlers: {[key: string]: (event: Event) => void} = {};
    private tooltipHideTimeout: number | undefined;
    private currentTargetEl: HTMLElement | null = null; // 当前已显示 tooltip 的高亮元素，避免重复创建
    private hoverIntentTimer: number | null = null; // 悬停意图定时器，避免频繁抖动
    private lastShowTs = 0; // 上一次显示时间戳,做最小间隔限制
    private currentTooltipComponent: Component | null = null; // 当前 tooltip 使用的 Component
    private readonly popoverActions: WordPopoverActions;
    private static readonly SHOW_DELAY_MS = 120; // 悬停到显示的延迟
    private static readonly MIN_INTERVAL_MS = 150; // 两次显示的最小间隔

    constructor(plugin: HiWordsPlugin) {
        super();
        this.app = plugin.app;
        this.plugin = plugin;
        this.popoverActions = new WordPopoverActions(plugin);

        this.eventHandlers = {
            mouseover: (event: Event) => this.handleMouseOver(event as MouseEvent),
            mouseout: (event: Event) => this.handleMouseOut(event as MouseEvent),
            mousedown: (event: Event) => this.handleDocumentMouseDown(event as MouseEvent),
            keydown: (event: Event) => this.handleDocumentKeyDown(event as KeyboardEvent),
            scroll: (() => this.removeTooltip()).bind(this),
            resize: (() => this.removeTooltip()).bind(this),
        };

        this.registerEvents();
    }

    /**
     * 绑定内部链接与标签的交互：
     * - internal-link: 悬停触发原生预览，点击打开链接
     * - tag: 点击打开/复用搜索视图
     */
    private bindInternalLinksAndTags(root: HTMLElement, sourcePath: string, hoverParent: HTMLElement) {
        // 内部链接
        root.querySelectorAll('a.internal-link').forEach((a) => {
            const linkEl = a as HTMLAnchorElement;
            const linktext = (linkEl.getAttribute('href') || linkEl.dataset.href || '').trim();
            if (!linktext) return;

            linkEl.addEventListener('mouseover', (evt) => {
                // 触发原生悬停预览
                (this.app.workspace as unknown as HoverLinkWorkspace).trigger('hover-link', {
                    event: evt,
                    source: 'hi-words',
                    hoverParent,
                    target: linkEl,
                    linktext,
                    sourcePath
                });
            });

            linkEl.addEventListener('click', (evt) => {
                evt.preventDefault();
                evt.stopPropagation();
                void this.app.workspace.openLinkText(linktext, sourcePath).catch(error => {
                    console.error('HiWords 打开内部链接失败:', error);
                });
                // 关闭 tooltip（若存在）
                this.removeTooltip();
            });
        });

        // 标签
        root.querySelectorAll('a.tag').forEach((a) => {
            const tagEl = a as HTMLAnchorElement;
            const query = (tagEl.getAttribute('href') || tagEl.textContent || '').trim();
            if (!query) return;
            tagEl.addEventListener('click', (evt) => {
                evt.preventDefault();
                evt.stopPropagation();
                this.openOrUpdateSearch(query.startsWith('#') ? query : `#${query}`);
                this.removeTooltip();
            });
        });
    }

    /** 打开或复用全局搜索视图并设置查询 */
    private openOrUpdateSearch(query: string) {
        try {
            const leaves = this.app.workspace.getLeavesOfType('search');
            if (leaves.length > 0) {
                const view = leaves[0].view as SearchViewLike;
                view.setQuery?.(query);
                void this.app.workspace.revealLeaf(leaves[0]).catch(error => {
                    console.error('HiWords 打开搜索视图失败:', error);
                });
                return;
            }

            // 如果搜索视图不存在，提示用户启用搜索插件
            new Notice(t('notices.enable_search_plugin') || '请先启用核心搜索插件');
        } catch (e) {
            console.error('打开搜索失败:', e);
        }
    }

    setVocabularyManager(manager: VocabularyManager) {
        this.vocabularyManager = manager;
    }

    setMasteredService(service: MasteredService) {
        this.masteredService = service;
    }

    showDefinition(wordDef: WordDefinition, context: PopoverContext): void {
        if (!this.plugin.settings.showDefinitionOnHover || !context.isCurrent()) return;
        if (this.activeTooltip?.hasClass('is-subview')) return;
        const target = context.document.createDocumentFragment().createSpan({ text: wordDef.word });
        void this.createTooltip(target, wordDef.word, wordDef.definition, wordDef, context);
    }

    closeForOwner(owner: object, delayed = false): void {
        if (this.externalContext?.owner !== owner) return;
        if (!delayed) { this.removeTooltip(); return; }
        if (this.activeTooltip?.hasClass('is-subview')) return;
        window.clearTimeout(this.tooltipHideTimeout);
        this.tooltipHideTimeout = window.setTimeout(() => {
            if (this.externalContext?.owner === owner && !this.activeTooltip?.matches(':hover')) this.removeTooltip();
        }, 180);
    }

    private registerEvents() {
        // 使用 registerDomEvent 注册事件，确保在组件卸载时自动清理
        this.registerDomEvent(activeDocument, 'mouseover', this.eventHandlers.mouseover);
        this.registerDomEvent(activeDocument, 'mouseout', this.eventHandlers.mouseout);
        this.registerDomEvent(activeDocument, 'mousedown', this.eventHandlers.mousedown);
        this.registerDomEvent(activeDocument, 'keydown', this.eventHandlers.keydown);
        // 滚动或窗口尺寸变化时，直接关闭 tooltip，避免频繁重定位
        this.registerDomEvent(window, 'scroll', this.eventHandlers.scroll, { passive: true });
        this.registerDomEvent(window, 'resize', this.eventHandlers.resize);
    }

    /**
     * 优化后的移出事件，鼠标处于高亮词或者tooltip上时不消失
     */
    private handleMouseOut(event: MouseEvent) {
        if (this.activeTooltip?.hasClass('is-subview')) return;
        const from = event.target as Node | null;
        const to = event.relatedTarget as Node | null;
        const target = this.currentTargetEl;
        const tooltip = this.activeTooltip;
        const contains = (root: HTMLElement | null, node: Node | null) => !!root && !!node && node.instanceOf(Node) && root.contains(node);

        // Ignore unrelated document mouseout events, including entering a highlighted word.
        if (!contains(target, from) && !contains(tooltip, from)) return;
        if (contains(target, to) || contains(tooltip, to)) return;
        window.clearTimeout(this.tooltipHideTimeout);
        if (this.hoverIntentTimer !== null) {
            window.clearTimeout(this.hoverIntentTimer);
            this.hoverIntentTimer = null;
        }
        this.tooltipHideTimeout = window.setTimeout(() => this.removeTooltip(), 80);
    }

    private handleDocumentMouseDown(event: MouseEvent): void {
        if (!this.activeTooltip?.hasClass('is-subview')) return;
        const target = event.target as Node | null;
        if (!target || !target.instanceOf(Node)) return;
        if (this.activeTooltip.contains(target)) return;
        if (target.instanceOf(HTMLElement) && target.closest('.hi-words-highlight')) return;
        this.removeTooltip();
    }

    private handleDocumentKeyDown(event: KeyboardEvent): void {
        if (event.key === 'Escape' && this.activeTooltip) this.removeTooltip();
    }

    private async renderSectionContent(contentEl: HTMLElement, content: string, tooltip: HTMLElement): Promise<void> {
        contentEl.empty();

        if (!content || content.trim() === '') {
            contentEl.textContent = t('sidebar.no_definition');
            return;
        }

        try {
            const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
            const sourcePath = this.externalContext ? this.externalContext.sourcePath : (activeView && activeView.file?.path) || this.app.workspace.getActiveFile()?.path || '';

            if (this.currentTooltipComponent) {
                this.removeChild(this.currentTooltipComponent);
                this.currentTooltipComponent = null;
            }

            const tempComponent = new Component();
            this.addChild(tempComponent);
            this.currentTooltipComponent = tempComponent;

            await MarkdownRenderer.render(
                this.app,
                content,
                contentEl,
                sourcePath,
                tempComponent
            );

            window.requestAnimationFrame(() => this.bindInternalLinksAndTags(contentEl, sourcePath, tooltip));
        } catch (error) {
            console.error('Markdown 渲染失败:', error);
            contentEl.textContent = content;
        }
    }

    private handleMouseOver(event: MouseEvent) {
        // 检查是否启用了悬停预览功能
        if (!this.plugin.settings.showDefinitionOnHover) {
            return;
        }

        // 笔记、例句、语境属于需要持续交互的二级页面；保持锁定，
        // 避免移动鼠标经过其他高亮词时替换当前内容。
        if (this.activeTooltip?.hasClass('is-subview')) return;

        const raw = event.target instanceof Node && event.target.nodeType === Node.ELEMENT_NODE
            ? event.target as HTMLElement
            : null;
        const target = raw?.closest<HTMLElement>('.hi-words-highlight') ?? null;

        if (target) {
            window.clearTimeout(this.tooltipHideTimeout);
            // 如果当前已有 tooltip 且目标相同则忽略
            if (this.currentTargetEl === target && this.activeTooltip) return;
            // 先取消上一个 hoverIntent
            if (this.hoverIntentTimer !== null) {
                window.clearTimeout(this.hoverIntentTimer);
                this.hoverIntentTimer = null;
            }
            this.currentTargetEl = target;
            const word = target.getAttribute('data-word');
            const definition = target.getAttribute('data-definition');
            if (!word || !definition) return;

            // 悬停意图：延迟展示，避免快速划过时频繁创建
            this.hoverIntentTimer = window.setTimeout(() => {
                this.hoverIntentTimer = null;
                const now = Date.now();
                if (now - this.lastShowTs < DefinitionPopover.MIN_INTERVAL_MS) {
                    return; // 限流：距离上次显示太近
                }
                this.lastShowTs = now;
                // 使用 void 处理 async 函数
                void this.createTooltip(target, word, definition);
            }, DefinitionPopover.SHOW_DELAY_MS);
        }
    }

    private async createTooltip(target: HTMLElement, word: string, definition: string, suppliedDefinition?: WordDefinition, context?: PopoverContext) {
        this.removeTooltip();
        const document = context?.document || target.ownerDocument;
        if (!claimReadingPopover(document, this, 'hover', () => this.removeTooltip())) return;
        this.previewDocument = document;
        const revision = this.renderRevision;
        this.externalContext = context;
        this.currentTargetEl = context ? null : target;
        const doc = context?.document || target.ownerDocument;
        const win = doc.defaultView!;
        const wordDef = suppliedDefinition || this.vocabularyManager?.getDefinition(word);
        const readingView = this.app.workspace.getActiveViewOfType(View);
        const readingFile = this.app.workspace.getActiveFile()?.path;
        const isCurrentReading = context?.isCurrent || (() => target.isConnected
            && this.app.workspace.getActiveViewOfType(View) === readingView
            && this.app.workspace.getActiveFile()?.path === readingFile);
        const shell = createWordPopoverShell(doc, word, 'learning');
        const { root: tooltip, heading: headingEl } = shell;
        if (wordDef?.card) tooltip.classList.add('hi-words-tooltip-structured');
        if (!wordDef?.card || !wordDef.cardKind || isWordCard(wordDef.card, wordDef.cardKind)) {
            shell.setPronunciation(() => {
                void playWordTTS(this.plugin, word).catch(error => console.error('HiWords pronunciation failed:', error));
            });
        }

        const sections = wordDef?.card ? undefined : wordDef?.sections;
        const enableSectionTabs = this.plugin.settings.enableSectionTabs ?? true;

        if (sections && sections.length > 1 && enableSectionTabs) {
            const tabsContainer = createDiv();
            tabsContainer.className = 'hi-words-tooltip-tabs';

            sections.forEach((section, index) => {
                const tab = createDiv();
                tab.className = 'hi-words-tooltip-tab';
                if (index === 0) {
                    tab.classList.add('active');
                }
                tab.textContent = section.title;
                tab.addEventListener('click', () => {
                    tabsContainer.querySelectorAll('.hi-words-tooltip-tab').forEach(t => t.classList.remove('active'));
                    tab.classList.add('active');
                    void this.renderSectionContent(contentEl, sections[index].content, tooltip);
                });
                tabsContainer.appendChild(tab);
            });

            tooltip.appendChild(tabsContainer);
        }

        // 内容
        const contentEl = shell.content;

        // 如果启用了模糊效果，为内容添加模糊样式
        if (this.plugin.settings.blurDefinitions) {
            contentEl.classList.add('hi-words-definition', 'blur-enabled');
        } else {
            contentEl.classList.add('hi-words-definition');
        }

        // 先将 contentEl 添加到 tooltip，再渲染 Markdown
        // 这样后处理器可以通过 closest() 检测到 .hi-words-tooltip
        tooltip.appendChild(contentEl);

        if (wordDef?.card) {
            renderWordCard(contentEl, wordDef, {
                mode: 'popover',
                app: this.app,
                pronunciationVariant: this.plugin.settings.pronunciationVariant || 'us',
                onPronunciationClick: (variant) => playWordTTS(this.plugin, wordDef.word, variant),
                display: this.plugin.getVocabularyBookDisplaySettings(wordDef.source),
            });

            // The hover card header only needs the word and pronunciation. Move
            // the preferred pronunciation beside the title and discard learning
            // metadata badges (level, difficulty, priority, and frequency).
            const metaEl = contentEl.querySelector<HTMLElement>('.hi-words-structured-meta');
            const phoneticEl = metaEl?.querySelector<HTMLElement>('.hi-words-structured-phonetic');
            if (phoneticEl) {
                phoneticEl.addClass('hi-words-tooltip-title-phonetic');
                headingEl.appendChild(phoneticEl);
                shell.bindPronunciation(phoneticEl);
            }
            metaEl?.remove();
            if (wordDef.cardKind === 'language.word' && isWordCard(wordDef.card, wordDef.cardKind)) {
                const forms = [...new Set((wordDef.card.data.forms || []).map(form => form.text.trim()).filter(Boolean))];
                if (forms.length) contentEl.createDiv({ cls: 'hi-words-mdx-preview-forms', text: forms.join(' · '), attr: { title: forms.join(' · ') } });
            }
        } else {
            const contentToRender = sections && sections.length > 0 && enableSectionTabs
                ? sections[0].content
                : definition;

            if (!contentToRender || contentToRender.trim() === '') {
                contentEl.textContent = t('sidebar.no_definition');
            } else {
                await this.renderSectionContent(contentEl, contentToRender, tooltip);
            }
        }

        // 添加已掌握按钮和源信息
        if (this.vocabularyManager) {
            const detailDef = wordDef;
            if (detailDef && detailDef.source) {
                // 已掌握按钮（添加到标题容器中）
                if (this.masteredService && this.masteredService.isEnabled) {
                    const buttonContainer = doc.createElement('button');
                    buttonContainer.type = 'button';
                    buttonContainer.className = 'hi-words-card-action hi-words-tooltip-title-mastered-button hi-words-mastered-toggle';

                    let mastered = !!detailDef.mastered;
                    let busy = false;
                    const renderMasteredState = () => {
                        buttonContainer.empty();
                        buttonContainer.dataset.mastered = String(mastered);
                        setIcon(buttonContainer, mastered ? 'undo-2' : 'check-check');
                        buttonContainer.createSpan({
                            cls: 'hi-words-visually-hidden',
                            text: mastered ? t('actions.unmark_mastered') : t('actions.mark_mastered'),
                        });
                    };
                    const toggleMastered = async () => {
                        if (busy) return;
                        const masteredService = this.masteredService;
                        if (!masteredService) return;
                        busy = true;
                        buttonContainer.disabled = true;
                        buttonContainer.setAttribute('aria-disabled', 'true');
                        try {
                            if (mastered) {
                                await masteredService.unmarkWordAsMastered(detailDef.source, detailDef.nodeId, detailDef.word);
                            } else {
                                await masteredService.markWordAsMastered(detailDef.source, detailDef.nodeId, detailDef.word);
                            }
                            mastered = !mastered;
                            detailDef.mastered = mastered;
                            renderMasteredState();
                        } catch (error) {
                            console.error('切换已掌握状态失败:', error);
                        } finally {
                            busy = false;
                            buttonContainer.disabled = false;
                            buttonContainer.removeAttribute('aria-disabled');
                        }
                    };
                    buttonContainer.addEventListener('click', event => {
                        event.preventDefault();
                        event.stopPropagation();
                        void toggleMastered();
                    });
                    renderMasteredState();

                    // 添加到标题容器
                    shell.actions.appendChild(buttonContainer);
                }

            }
        }

        if (wordDef) {
            const bookmarkEntry = favoriteEntryOf(wordDef);
            if (bookmarkEntry) createFavoriteButton(this.plugin, bookmarkEntry, shell.actions, isCurrentReading);
            const occurrenceWord = target.textContent?.trim() || word;
            const currentSentence = context?.sentence ?? getPopoverTargetSentence(target, occurrenceWord);
            const sourcePath = context?.sourcePath ?? this.getTargetMarkdownPath(target);
            renderLearningAIAction(shell.actions, {
                definition: wordDef,
                text: occurrenceWord,
                context: {
                    document: doc, owner: context?.owner, sentence: currentSentence,
                    sourcePath,
                    baseDefinition: wordDef.card && wordDef.cardKind && isWordCard(wordDef.card, wordDef.cardKind)
                        ? lexicalDefinition(wordDef.card.data) : wordDef.definition,
                    isCurrent: isCurrentReading,
                    hostRect: context?.hostRect || (readingView?.containerEl
                        ? () => readingView.containerEl.getBoundingClientRect() : undefined),
                },
                open: (text, detailContext) => this.plugin.selectionTranslatePopover.openAIExplanation(text, detailContext),
                closePreview: () => this.removeTooltip(),
            });
            this.popoverActions.render({
                tooltip,
                contentEl,
                wordDef,
                currentSentence,
                contextQuery: occurrenceWord,
                sourcePath,
                onOpenDetail: () => {
                    if (context && !context.isCurrent()) return;
                    this.removeTooltip();
                    if (context?.onOpenDetail) { context.onOpenDetail(); return; }
                    void this.plugin.showWordInSidebar(wordDef, 'document', isCurrentReading).catch(error => {
                        console.error('HiWords failed to open word details:', error);
                    });
                },
                onClose: () => this.removeTooltip(),
            });
        }

        if (revision !== this.renderRevision || (context && !context.isCurrent())) { tooltip.remove(); return; }
        doc.body.appendChild(tooltip);
        if (context) {
            const listeners = new Component(); this.addChild(listeners); this.externalListeners = listeners;
            listeners.registerDomEvent(doc, 'keydown', event => { if (event.key === 'Escape') this.removeTooltip(); });
            listeners.registerDomEvent(doc, 'mousedown', event => { if (!tooltip.contains(event.target as Node)) this.removeTooltip(); });
            listeners.registerDomEvent(win, 'resize', () => this.removeTooltip());
        }
        tooltip.addEventListener('mouseenter', () => window.clearTimeout(this.tooltipHideTimeout));

        positionWordPopover(tooltip, context?.rect || target.getBoundingClientRect(), doc);

        // 只有 mouseleave 时真正关闭（不会一闪一闪了）
        tooltip.addEventListener('mouseleave', (e) => {
            if (tooltip.hasClass('is-subview')) return;
            window.clearTimeout(this.tooltipHideTimeout);
            this.tooltipHideTimeout = window.setTimeout(() => this.removeTooltip(), 180);
        });

        this.activeTooltip = tooltip;
    }

    private removeTooltip() {
        releaseReadingPopover(this.previewDocument, this);
        this.previewDocument = undefined;
        this.renderRevision++;
        this.externalContext = undefined;
        if (this.externalListeners) { this.removeChild(this.externalListeners); this.externalListeners = undefined; }
        if (this.hoverIntentTimer !== null) { window.clearTimeout(this.hoverIntentTimer); this.hoverIntentTimer = null; }
        this.popoverActions.cancel();
        window.clearTimeout(this.tooltipHideTimeout);
        if (this.activeTooltip && this.activeTooltip.parentNode) {
            this.activeTooltip.parentNode.removeChild(this.activeTooltip);
            this.activeTooltip = null;
        }
        // 清理 tooltip 关联的 Component
        if (this.currentTooltipComponent) {
            this.removeChild(this.currentTooltipComponent);
            this.currentTooltipComponent = null;
        }
        this.currentTargetEl = null;
    }
    private previewDocument?: Document;

    private getTargetMarkdownPath(target: HTMLElement): string {
        for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
            const view = leaf.view;
            if (view instanceof MarkdownView && view.containerEl.contains(target)) {
                return view.file?.path || '';
            }
        }

        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        return activeView?.file?.path || '';
    }

    onunload() {
        // registerDomEvent 注册的事件会自动清理，这里只需清理 tooltip
        this.removeTooltip();
        this.popoverActions.destroy();
    }
}
import { claimReadingPopover, releaseReadingPopover } from './reading-popover-session';

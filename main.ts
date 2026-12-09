import { FavoritesService } from './src/services/favorites-service';
import type { LexicalEntry } from './src/lexical/types';
import { HidictService } from './src/dictionary/hidict-service';
import { MdxService } from './src/dictionary/mdx-service';
import { Notice, Plugin, TFile, WorkspaceLeaf } from 'obsidian';
import { Extension } from '@codemirror/state';
// 使用新的模块化导入
import { HiWordsSettings, VocabularyBookDisplaySettings, WordDefinition } from './src/utils';
import { normalizeStoredSettings } from './src/settings-storage';
import type { SidebarWordOrigin } from './src/ui/sidebar-word-origin';
import { WebHighlighter } from './src/web/web-highlighter';
import { registerReadingModeHighlighter } from './src/ui/reading-mode-highlighter';
import { registerPDFHighlighter, cleanupPDFHighlighter } from './src/ui/pdf-highlighter';
import { VocabularyManager, MasteredService, createWordHighlighterExtension, highlighterManager } from './src/core';
import { DefinitionPopover, HiWordsFileView, HiWordsLibraryView, HiWordsSettingTab, HiWordsSidebarView, HIWORDS_FILE_VIEW_TYPE, LIBRARY_VIEW_TYPE, SIDEBAR_VIEW_TYPE, AddWordModal, SelectionTranslatePopover } from './src/ui';
import { i18n, t } from './src/i18n';
import { registerCommands } from './src/commands';
import { registerEvents } from './src/events';
import { shouldHighlightFile } from './src/utils/highlight-utils';

interface HiWordsRefreshHooks {
    _refreshReadingModeHighlighter?: () => void;
    _refreshPDFHighlighter?: () => void;
}

export default class HiWordsPlugin extends Plugin {
    settings!: HiWordsSettings;
    vocabularyManager!: VocabularyManager;
    definitionPopover!: DefinitionPopover;
    masteredService!: MasteredService;
    selectionTranslatePopover!: SelectionTranslatePopover;
    hidictService!: HidictService;
    mdxService!: MdxService;
    favoritesService = new FavoritesService(this);
    editorExtensions: Extension[] = [];
    private isSidebarInitialized = false;
    private discardedLegacyAPIKey = false;
    private webHighlighter?: WebHighlighter;

    async onload() {
        // 加载设置（快速完成）
        await this.loadSettings();
        
        // 初始化国际化模块
        i18n.setApp(this.app);

        if (this.discardedLegacyAPIKey) {
            new Notice(t('notices.ai_api_key_reset'), 10000);
        }
        
        // 初始化管理器（不加载数据）
        this.vocabularyManager = new VocabularyManager(this.app, this.settings);
        
        // 初始化已掌握服务
        this.masteredService = new MasteredService(this, this.vocabularyManager);
        
        // 初始化定义弹出框（作为 Component 需要加载）
        this.definitionPopover = new DefinitionPopover(this);
        this.addChild(this.definitionPopover);
        this.definitionPopover.setVocabularyManager(this.vocabularyManager);
        this.definitionPopover.setMasteredService(this.masteredService);
        
        // 初始化划词翻译浮窗
        this.hidictService = new HidictService(this.app, () => this.settings.hidictPath);
        this.addChild(this.hidictService);
        this.mdxService = new MdxService(this.app, () => this.settings);
        this.addChild(this.mdxService);
        this.selectionTranslatePopover = new SelectionTranslatePopover(this);
        this.addChild(this.selectionTranslatePopover);
        
        // 注册侧边栏视图
        this.registerView(
            SIDEBAR_VIEW_TYPE,
            (leaf) => new HiWordsSidebarView(leaf, this)
        );

        this.registerView(
            LIBRARY_VIEW_TYPE,
            (leaf) => new HiWordsLibraryView(leaf, this)
        );

        this.registerView(
            HIWORDS_FILE_VIEW_TYPE,
            (leaf) => new HiWordsFileView(leaf, this)
        );
        this.registerExtensions(['hiwords'], HIWORDS_FILE_VIEW_TYPE);
        
        // 注册编辑器扩展
        this.setupEditorExtensions();
        
        // 注册命令
        this.registerCommands();
        
        // 注册事件
        this.registerEvents();

        // 注册阅读模式（Markdown）后处理器，实现阅读模式高亮
        registerReadingModeHighlighter(this);
        
        // 注册 PDF 高亮功能
        registerPDFHighlighter(this);
        this.webHighlighter = new WebHighlighter(this);
        
        // 添加设置页面
        this.addSettingTab(new HiWordsSettingTab(this.app, this));
        
        // 初始化侧边栏
        this.initializeSidebar();
        
        // 延迟加载生词本（在布局准备好后）
        // 这样可以加快插件启动速度，避免阻塞 Obsidian 启动
        this.app.workspace.onLayoutReady(() => {
            void (async () => {
                const needsMasteredMigration = (this.settings.masteredMigrationVersion ?? 0) < 1;
                const migratedCount = await this.vocabularyManager.migrateLegacyMasteredStatusIfNeeded();
                if (needsMasteredMigration || migratedCount > 0) {
                    await this.saveSettings();
                }
                await this.vocabularyManager.loadAllVocabularyBooks();
                await this.favoritesService.initialize();
                this.refreshHighlighter();
            })().catch(error => {
                console.error('HiWords failed to load vocabulary books:', error);
            });
        });
    }

    /**
     * 设置编辑器扩展
     * 注意: 扩展始终注册,但会在 WordHighlighter 内部检查 enableAutoHighlight 设置
     */
    private setupEditorExtensions() {
        // 始终注册扩展,让 WordHighlighter 内部根据设置决定是否高亮
        const extension = createWordHighlighterExtension(
            this.vocabularyManager,
            (filePath) => shouldHighlightFile(filePath, this.settings)
        );
        this.editorExtensions = [extension];
        this.registerEditorExtension(this.editorExtensions);
    }

    /**
     * 注册命令（委托给命令管理器）
     */
    private registerCommands() {
        registerCommands(this);
    }

    /**
     * 注册事件（委托给事件管理器）
     */
    private registerEvents() {
        registerEvents(this);
    }

    /**
     * 检查文件是否应该被高亮（包装方法）
     */
    shouldHighlightFile(filePath: string): boolean {
        return shouldHighlightFile(filePath, this.settings);
    }

    /**
     * 刷新高亮器
     */
    refreshHighlighter() {
        // 始终刷新高亮器,让 WordHighlighter 内部根据设置决定是否高亮
        highlighterManager.refreshAll();
        this.webHighlighter?.refresh();
        
        // 刷新阅读模式（只更新可见区域）
        const hooks = this as HiWordsPlugin & HiWordsRefreshHooks;
        if (hooks._refreshReadingModeHighlighter) {
            hooks._refreshReadingModeHighlighter();
        }
        
        // 刷新 PDF 模式（只更新可见区域）
        if (hooks._refreshPDFHighlighter) {
            hooks._refreshPDFHighlighter();
        }
        
        // 刷新侧边栏视图（通过 API 获取）
        const leaves = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
        leaves.forEach(leaf => {
            if (leaf.view instanceof HiWordsSidebarView) {
                leaf.view.refresh();
            }
        });

        const libraryLeaves = this.app.workspace.getLeavesOfType(LIBRARY_VIEW_TYPE);
        libraryLeaves.forEach(leaf => {
            if (leaf.view instanceof HiWordsLibraryView) {
                void leaf.view.refresh().catch(error => {
                    console.error('HiWords failed to refresh library view:', error);
                });
            }
        });
    }

    /**
     * 初始化侧边栏
     */
    private initializeSidebar() {
        if (this.isSidebarInitialized) return;
        
        // 只注册视图，不自动打开
        this.app.workspace.onLayoutReady(() => {
            this.isSidebarInitialized = true;
        });
    }

    /**
     * 激活侧边栏视图
     */
    async activateSidebarView() {
        const { workspace } = this.app;
        
        let leaf: WorkspaceLeaf | null = null;
        const leaves = workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
        
        if (leaves.length > 0) {
            // 如果已经存在，就激活它
            leaf = leaves[0];
        } else {
            // 否则创建新的侧边栏视图
            leaf = workspace.getRightLeaf(false);
            if (leaf) {
                await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
            }
        }
        
        if (leaf) {
            await workspace.revealLeaf(leaf);
        }
    }

    async showWordInSidebar(wordDef: WordDefinition, origin: SidebarWordOrigin = 'document', isCurrent: () => boolean = () => true) {
        if (!isCurrent()) return;
        await this.activateSidebarView();
        if (!isCurrent()) return;
        const leaves = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
        const view = leaves[0]?.view;
        if (view instanceof HiWordsSidebarView) {
            await view.focusWord(wordDef, origin);
        }
    }

    getWebPageWords(leaf?: WorkspaceLeaf) {
        return this.webHighlighter?.getPageWords(leaf) ?? null;
    }

    refreshWebSidebar(): void {
        for (const leaf of this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)) {
            if (leaf.view instanceof HiWordsSidebarView) leaf.view.refreshWebWords();
        }
    }

    clearWebWordInSidebar(leaf: WorkspaceLeaf) {
        for (const item of this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)) {
            if (item.view instanceof HiWordsSidebarView) item.view.clearWebSource(leaf);
        }
    }

    async openHiWordsDefinition(wordDef: WordDefinition): Promise<void> {
        if (!wordDef.source.endsWith('.hiwords') || !wordDef.card) return;
        const file = this.app.vault.getAbstractFileByPath(wordDef.source);
        if (!(file instanceof TFile)) return;
        const leaf = this.app.workspace.getLeaf('tab');
        await leaf.openFile(file);
        if (leaf.view instanceof HiWordsFileView) {
            leaf.view.focusCard(wordDef.card.id);
        }
        await this.app.workspace.revealLeaf(leaf);
    }

    getVocabularyBookDisplaySettings(sourcePath: string): VocabularyBookDisplaySettings | undefined {
        return this.settings.vocabularyBooks.find(book => book.path === sourcePath)?.display;
    }

    async activateLibraryView() {
        const { workspace } = this.app;

        let leaf: WorkspaceLeaf | null = null;
        const leaves = workspace.getLeavesOfType(LIBRARY_VIEW_TYPE);

        if (leaves.length > 0) {
            leaf = leaves[0];
        } else {
            leaf = workspace.getLeaf(false);
            if (leaf) {
                await leaf.setViewState({ type: LIBRARY_VIEW_TYPE, active: true });
            }
        }

        if (leaf) {
            await workspace.revealLeaf(leaf);
        }
    }

    /**
     * 加载设置
     */
    async loadSettings() {
        const normalized = normalizeStoredSettings(await this.loadData());
        this.settings = normalized.settings;
        this.discardedLegacyAPIKey = normalized.discardedLegacyAPIKey;

        if (normalized.hadLegacyAPIKeyField) {
            await this.saveData(this.settings);
        }
    }

    getAIAPIKey(): string {
        const secretId = this.settings.aiService.apiKeySecretId.trim();
        if (!secretId) return '';
        return this.app.secretStorage.getSecret(secretId)?.trim() ?? '';
    }

    /**
     * 保存设置
     */
    async saveSettings(refreshLookup = true) {
        await this.saveData(this.settings);
        this.vocabularyManager.updateSettings(this.settings);
        this.masteredService.updateSettings();
        if (refreshLookup) this.selectionTranslatePopover.updateSettings();
    }

    /**
     * 添加或编辑单词
     * 检查单词是否已存在，如果存在则打开编辑模式，否则打开添加模式
     * @param word 要添加或编辑的单词
     * @param sentence 单词所在的句子（可选）
     * @param prefilledDefinition 预填充的释义（可选，来自划词翻译）
     */
    addOrEditWord(word: string, sentence = '', prefilledDefinition = '', lexical?: LexicalEntry) {
        // 检查单词是否已存在
        const foundDefinition = this.vocabularyManager.getDefinition(word);
        const existingDefinition = foundDefinition?.bookmarkOnly ? null : foundDefinition;
        if (!lexical && foundDefinition?.bookmarkOnly && foundDefinition.cardKind === 'language.word' && foundDefinition.card) lexical = { ...foundDefinition.card.data as LexicalEntry, id: foundDefinition.card.id, text: word, aliases: foundDefinition.aliases };
        
        if (existingDefinition?.source.endsWith('.hiwords') && existingDefinition.card) {
            void this.openHiWordsDefinition(existingDefinition).catch(error => {
                console.error('HiWords failed to open the vocabulary editor:', error);
            });
        } else if (existingDefinition && !existingDefinition.source.endsWith('.hiwords')) {
            // 用户 Canvas 单词本中的词条可以直接编辑
            new AddWordModal(this.app, this, word, sentence, true).open();
        } else {
            // 官方 .hiwords 词典保持只读；右键添加时预填官方释义到 Canvas 添加表单
            const definition = prefilledDefinition || this.getPrefilledDefinition(existingDefinition);
            new AddWordModal(this.app, this, word, sentence, false, definition, undefined, lexical).open();
        }
    }

    private getPrefilledDefinition(wordDef: WordDefinition | null): string {
        if (!wordDef?.source.endsWith('.hiwords')) return '';
        if (wordDef.sections?.length) {
            return wordDef.sections
                .map(section => `**${section.title}**\n${section.content}`)
                .join('\n\n---\n\n');
        }
        return wordDef.rawDefinition || wordDef.definition || '';
    }

    /**
     * 卸载插件
     */
    onunload() {
        // definitionPopover 作为子组件会自动卸载
        this.vocabularyManager.clear();
        // 清理增量更新相关资源
        if (this.vocabularyManager.destroy) {
            this.vocabularyManager.destroy();
        }
        // 清理全局高亮器管理器
        highlighterManager.clear();
        // 清理 PDF 高亮器资源
        cleanupPDFHighlighter(this);
    }
}

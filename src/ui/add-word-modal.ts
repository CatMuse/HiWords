import { HiWordsGenerationService } from '../services/hiwords-generation-service';
import { lexicalId } from '../lexical/ai-content';
import { lexicalDefinition, LexicalEntry } from '../lexical/types';
import { addVocabularyWord, getAddableVocabularyBooks } from '../services/add-vocabulary-word';
import { DEFAULT_AI_DEFINITION_PROMPT, resolvePrompt } from '../settings';
import { App, Modal, Notice, setIcon } from 'obsidian';
import type { WordDefinition } from '../utils';
import HiWordsPlugin from '../../main';
import { t } from '../i18n';
import { DictionaryService } from '../services/dictionary-service';

/**
 * 添加或编辑词汇的模态框
 */
export class AddWordModal extends Modal {
    private plugin: HiWordsPlugin;
    private word: string;
    private sentence: string;
    private isEditMode: boolean;
    private definition: WordDefinition | null;
    private prefilledDefinition: string;

    // 静态变量，记住用户上次选择的生词本（重启后丢失）
    private static lastSelectedBookPath: string | null = null;
    // 静态变量，记住用户上次选择的颜色（重启后丢失）
    private static lastSelectedColorValue: string | null = null;

    /**
     * 构造函数
     * @param app Obsidian 应用实例
     * @param plugin 插件实例
     * @param word 要添加或编辑的单词
     * @param sentence 单词所在的句子（可选）
     * @param isEditMode 是否为编辑模式
     */
    constructor(app: App, plugin: HiWordsPlugin, word: string, sentence = '', isEditMode = false, prefilledDefinition = '', definition?: WordDefinition, private lexical?: LexicalEntry) {
        super(app);
        this.plugin = plugin;
        this.word = word;
        this.sentence = sentence;
        this.isEditMode = isEditMode;

        this.prefilledDefinition = prefilledDefinition;

        // 如果是编辑模式，获取单词的定义
        if (isEditMode) {
            this.definition = definition || this.plugin.vocabularyManager.getDefinition(word);
        } else {
            this.definition = null;
        }
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();

        if (this.isEditMode && this.definition?.source.endsWith('.hiwords')) {
            contentEl.createEl('p', {
                text: t('notices.readonly_hiwords_book'),
                cls: 'setting-item-description'
            });

            const buttonContainer = contentEl.createDiv({ cls: 'hiwords-button-container' });
            const closeButton = buttonContainer.createEl('button', { text: t('modals.cancel_button') });
            closeButton.onclick = () => this.close();
            return;
        }

        // 单词输入（仅在添加模式下显示）
        let wordInput: HTMLInputElement | null = null;
        if (!this.isEditMode) {
            const wordContainer = contentEl.createDiv({ cls: 'hiwords-form-item' });
            wordContainer.createEl('label', { text: t('modals.word_label'), cls: 'hiwords-form-item-label' });

            wordInput = wordContainer.createEl('input', {
                type: 'text',
                placeholder: t('modals.word_placeholder'),
                cls: 'setting-item-input'
            });
            wordInput.value = this.word;

            // 如果没有预填充单词，自动聚焦到单词输入框
            if (!this.word) {
                window.setTimeout(() => wordInput?.focus(), 50);
            }
        }

        // 生词本选择
        const bookSelectContainer = contentEl.createDiv({ cls: 'hiwords-form-item' });
        bookSelectContainer.createEl('label', { text: t('modals.book_label'), cls: 'hiwords-form-item-label' });

        const bookSelect = bookSelectContainer.createEl('select', { cls: 'dropdown' });
        const placeholder = bookSelect.createEl('option', { text: t('modals.select_book'), value: '' });
        placeholder.disabled = true;
        placeholder.hidden = true;
        placeholder.selected = true;

        bookSelect.disabled = true;
        void getAddableVocabularyBooks(this.plugin).then(books => {
            if (!bookSelect.isConnected) return;
            const available = this.isEditMode ? books.filter(book => book.path.endsWith('.canvas')) : books;
            for (const book of available) bookSelect.createEl('option', { text: book.name, value: book.path });
            const preferred = this.isEditMode ? this.definition?.source : AddWordModal.lastSelectedBookPath;
            bookSelect.value = available.some(book => book.path === preferred) ? preferred! : available[0]?.path || '';
            bookSelect.disabled = this.isEditMode || available.length === 0;
            colorSelectContainer.hidden = bookSelect.value.endsWith('.hiwords');
        }).catch(error => console.error('HiWords failed to load destination books:', error));

        // 如果是编辑模式，禁用生词本选择（不允许更改词汇所在的生词本）
        if (this.isEditMode && this.definition) {
            bookSelect.disabled = true;
        }

        // 颜色选择
        const colorSelectContainer = contentEl.createDiv({ cls: 'hiwords-form-item' });
        bookSelect.addEventListener('change', () => { colorSelectContainer.hidden = bookSelect.value.endsWith('.hiwords'); });
        colorSelectContainer.createEl('label', { text: t('modals.color_label'), cls: 'hiwords-form-item-label' });

        const colorSelect = colorSelectContainer.createEl('select', { cls: 'dropdown setting-item-select' });
        const grayOption = colorSelect.createEl('option', { text: t('modals.color_gray'), value: '' });
        if (!this.isEditMode && AddWordModal.lastSelectedColorValue === '') {
            grayOption.selected = true;
        }

        // Canvas 支持的颜色
        const colors = [
            { name: t('modals.color_red'), value: '1' },
            { name: t('modals.color_orange'), value: '2' },
            { name: t('modals.color_yellow'), value: '3' },
            { name: t('modals.color_green'), value: '4' },
            { name: t('modals.color_blue'), value: '5' },
            { name: t('modals.color_purple'), value: '6' }
        ];

        colors.forEach(color => {
            const option = colorSelect.createEl('option', { text: color.name, value: color.value });

            // 如果是编辑模式且当前词汇使用此颜色，则选中该选项
            if (this.isEditMode && this.definition && this.definition.color === color.value) {
                option.selected = true;
            }
            // 如果是添加模式，优先选择上次使用的颜色
            else if (!this.isEditMode && AddWordModal.lastSelectedColorValue === color.value) {
                option.selected = true;
            }
        });

        // 别名输入
        const aliasesContainer = contentEl.createDiv({ cls: 'hiwords-form-item' });
        aliasesContainer.createEl('label', { text: t('modals.aliases_label'), cls: 'hiwords-form-item-label' });

        const aliasesInput = aliasesContainer.createEl('input', {
            type: 'text',
            placeholder: t('modals.aliases_placeholder'),
            cls: 'setting-item-input word-aliases-input'
        });

        // 如果是编辑模式且当前词汇有别名，则预填充别名
        if (this.isEditMode && this.definition && this.definition.aliases && this.definition.aliases.length > 0) {
            aliasesInput.value = this.definition.aliases.join(', ');
        }

        // 定义输入
        const definitionContainer = contentEl.createDiv({ cls: 'hiwords-form-item' });
        const definitionLabelContainer = definitionContainer.createDiv({ cls: 'hiwords-definition-label-container' });
        definitionLabelContainer.createEl('label', { text: t('modals.definition_label'), cls: 'hiwords-form-item-label' });

        if (this.plugin.settings.aiDefinition.enabled) {
            // 添加自动填充按钮
            const autoFillBtn = definitionLabelContainer.createDiv({ cls: 'hiwords-auto-fill-btn' });
            const iconContainer = autoFillBtn.createDiv({ cls: 'hiwords-auto-fill-icon' });
            setIcon(iconContainer, 'sparkles');
            autoFillBtn.setAttribute('aria-label', t('modals.auto_fill_definition'));

            autoFillBtn.addEventListener('click', () => {
                void (async () => {
                    // 获取要查询的单词
                    const queryWord = this.isEditMode ? this.word : (wordInput?.value.trim() || '');

                    if (!queryWord) {
                        new Notice(t('notices.enter_word_first'));
                        return;
                    }

                    // 检查 AI 配置是否完整
                    if (!this.plugin.settings.aiService?.apiUrl ||
                        !this.plugin.getAIAPIKey() ||
                        !this.plugin.settings.aiService?.model) {
                        new Notice(t('ai_errors.api_key_not_configured'));
                        return;
                    }

                    // 显示加载状态
                    autoFillBtn.addClass('hiwords-loading');
                    iconContainer.empty();
                    setIcon(iconContainer, 'loader');

                    try {
                        if (bookSelect.value.endsWith('.hiwords') && !this.isEditMode) {
                            const generated = await new HiWordsGenerationService(this.plugin).generate(queryWord);
                            this.lexical = { ...generated, id: lexicalId('entry'), text: queryWord };
                            this.prefilledDefinition = lexicalDefinition(this.lexical);
                            definitionInput.value = this.prefilledDefinition;
                        } else {
                            const dictionaryService = new DictionaryService({
                                service: this.plugin.settings.aiService,
                                apiKey: this.plugin.getAIAPIKey(),
                                prompt: resolvePrompt(this.plugin.settings.aiDefinition.prompt, DEFAULT_AI_DEFINITION_PROMPT)
                            });
                            definitionInput.value = await dictionaryService.fetchDefinition(queryWord, this.sentence);
                            this.lexical = undefined;
                        }
                        new Notice(t('notices.definition_fetched'));
                    } catch (error) {
                        console.error('Failed to fetch definition:', error);
                        const errorMessage = error instanceof Error ? error.message : t('notices.definition_fetch_failed');
                        new Notice(errorMessage);
                    } finally {
                        // 恢复按钮状态
                        autoFillBtn.removeClass('hiwords-loading');
                        iconContainer.empty();
                        setIcon(iconContainer, 'sparkles');
                    }
                })();
            });
        }

        const definitionInput = definitionContainer.createEl('textarea', {
            placeholder: t('modals.definition_placeholder'),
            cls: 'setting-item-input hiwords-word-definition-input'
        });
        definitionInput.rows = 5;

        // 如果是编辑模式且当前词汇有定义，则预填充定义
        if (this.isEditMode && this.definition) {
            definitionInput.value = this.definition.rawDefinition || this.definition.definition;
        }
        // 如果有预填充释义（来自划词翻译），则填入
        else if (this.prefilledDefinition) {
            definitionInput.value = this.prefilledDefinition;
        }

        // 智能聚焦逻辑
        window.setTimeout(() => {
            if (!this.isEditMode && this.word) {
                // 添加模式且有预填充单词时，聚焦到定义输入框
                definitionInput.focus();
            } else if (this.isEditMode && this.definition) {
                // 编辑模式时，聚焦到定义输入框（方便修改定义）
                definitionInput.focus();
            }
            // 注意：如果是添加模式且没有预填充单词，已经在第 64 行聚焦到单词输入框了
        }, 50);

        // 按钮
        const buttonContainer = contentEl.createDiv({ cls: 'hiwords-modal-button-container' });

        // 创建左侧容器（用于删除按钮或占位）
        const leftButtonGroup = buttonContainer.createDiv({ cls: 'hiwords-button-group-left' });

        // 在编辑模式下添加删除按钮（左侧）
        if (this.isEditMode && this.definition) {
            const deleteButton = leftButtonGroup.createEl('button', {
                cls: 'delete-word-button',
            });
            // 使用 Obsidian 的 setIcon 方法
            setIcon(deleteButton, 'trash');
            deleteButton.onclick = () => {
                void (async () => {
                    // 确认删除
                    const confirmed = await this.showDeleteConfirmation();
                    if (!confirmed) return;

                    // 显示删除中提示
                    const loadingNotice = new Notice(t('notices.deleting_word'), 0);
                    const definition = this.definition;
                    if (!definition) return;

                    try {
                        const success = await this.plugin.vocabularyManager.deleteWordFromCanvas(
                            definition.source,
                            definition.nodeId
                        );

                        loadingNotice.hide();

                        if (success) {
                            new Notice(t('notices.word_deleted'));
                            // 刷新高亮
                            this.plugin.refreshHighlighter();
                            this.close();
                        } else {
                            new Notice(t('notices.delete_word_failed'));
                        }
                    } catch (error) {
                        loadingNotice.hide();
                        console.error('删除词汇时发生错误:', error);
                        new Notice(t('notices.error_deleting_word'));
                    }
                })();
            };
        }

        // 创建右侧按钮组
        const rightButtonGroup = buttonContainer.createDiv({ cls: 'hiwords-button-group-right' });

        const cancelButton = rightButtonGroup.createEl('button', { text: t('modals.cancel_button') });
        cancelButton.onclick = () => this.close();

        // 根据模式显示不同的按钮文本
        const buttonTextKey = this.isEditMode ? 'modals.save_button' : 'modals.add_button';
        const actionButton = rightButtonGroup.createEl('button', { text: t(buttonTextKey), cls: 'mod-cta' });
        actionButton.onclick = () => {
            if (actionButton.disabled) return;
            void (async () => {
                // 在添加模式下，从输入框获取单词
                let finalWord = this.word;
                if (!this.isEditMode && wordInput) {
                    finalWord = wordInput.value.trim();
                    if (!finalWord) {
                        new Notice(t('notices.word_required'));
                        wordInput.focus();
                        return;
                    }
                }

                const selectedBook = bookSelect.value;
                const definition = definitionInput.value;
                const colorValue = colorSelect.value ? parseInt(colorSelect.value) : undefined;
                const aliasesText = aliasesInput.value.trim();

                // 处理别名
                let aliases: string[] | undefined = undefined;
                if (aliasesText) {
                    aliases = aliasesText.split(',').map(alias => alias.trim().toLowerCase());
                    // 去除空别名
                    aliases = aliases.filter(alias => alias.length > 0);
                    if (aliases.length === 0) {
                        aliases = undefined;
                    }
                }

                if (!selectedBook) {
                    new Notice(t('notices.select_book_required'));
                    return;
                }

                actionButton.disabled = true;
                // 显示加载中提示
                const loadingNotice = this.isEditMode ?
                    new Notice(t('notices.updating_word'), 0) :
                    new Notice(t('notices.adding_word'), 0);

                try {
                    let success = false;

                    if (this.isEditMode && this.definition) {
                        // 编辑模式：调用更新词汇的方法

                        success = await this.plugin.vocabularyManager.updateWordInCanvas(
                            this.definition.source,
                            this.definition.nodeId,
                            finalWord,
                            definition,
                            colorValue,
                            aliases
                        );

                        // 关闭加载提示
                        loadingNotice.hide();

                        if (success) {
                            // 使用格式化字符串替换
                            const successMessage = t('notices.word_updated_success').replace('{0}', finalWord);
                            new Notice(successMessage);
                            // 刷新高亮器
                            this.plugin.refreshHighlighter();
                            this.close();
                        } else {
                            new Notice(t('notices.update_word_failed'));
                        }
                    } else {
                        // 添加模式：调用添加词汇到 Canvas 的方法
                        success = await addVocabularyWord(this.plugin, selectedBook, {
                            word: finalWord, definition, aliases,
                            lexical: finalWord === this.lexical?.text ? this.lexical : undefined,
                            originalDefinition: this.prefilledDefinition,
                        }, colorValue);

                        // 关闭加载提示
                        loadingNotice.hide();

                        if (success) {
                            // 保存用户选择的生词本到缓存
                            AddWordModal.lastSelectedBookPath = selectedBook;
                            // 保存用户选择的颜色到缓存（空值表示默认灰色）
                            AddWordModal.lastSelectedColorValue = colorSelect.value || '';
                            // 使用格式化字符串替换
                            const successMessage = t('notices.word_added_success').replace('{0}', finalWord);
                            new Notice(successMessage);
                            // 刷新高亮器
                            this.plugin.refreshHighlighter();
                            this.close();
                        } else {
                            new Notice(t('notices.add_word_failed'));
                        }
                    }
                } catch (error) {
                    loadingNotice.hide();
                    console.error('Failed to add/update word:', error);
                    new Notice(error instanceof Error ? error.message : t('notices.error_processing_word'));
                } finally {
                    actionButton.disabled = false;
                }
            })();
        };
    }

    /**
     * 显示删除确认对话框
     * @returns Promise<boolean> 用户是否确认删除
     */
    private async showDeleteConfirmation(): Promise<boolean> {
        return new Promise((resolve) => {
            const modal = new Modal(this.app);
            const message = t('modals.delete_confirmation').replace('{0}', this.definition?.word || this.word);
            const deleteLabel = t('modals.delete_button');
            modal.titleEl.setText(message.split('\n')[0]);
            modal.contentEl.createEl('p', {
                text: message
            });

            const buttonContainer = modal.contentEl.createDiv({ cls: 'hiwords-button-container' });
            const cancelButton = buttonContainer.createEl('button', { text: t('modals.cancel_button') });
            cancelButton.onclick = () => {
                modal.close();
                resolve(false);
            };

            const confirmButton = buttonContainer.createEl('button', {
                text: deleteLabel === 'modals.delete_button' ? 'Delete' : deleteLabel,
                cls: 'mod-warning'
            });
            confirmButton.onclick = () => {
                modal.close();
                resolve(true);
            };

            modal.onClose = () => resolve(false);
            modal.open();
        });
    }

    onClose() {
        const { contentEl } = this;
        contentEl.empty();
    }
}

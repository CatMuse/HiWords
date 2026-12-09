import type { FavoriteBookmark } from '../lexical/bookmarks';
import type { LexicalFieldPolicy } from '../lexical/field-catalog';
// 使用 Obsidian 官方 Canvas 类型
import type { AllCanvasNodeData, CanvasData as ObsidianCanvasData } from 'obsidian/canvas';
import type { HiWordsCard, HiWordsCardKind, HiWordsFieldDefinition, HiWordsSentence } from '../schema/hiwords';

// 导出官方类型的别名以保持向后兼容
export type CanvasNode = AllCanvasNodeData;
export type CanvasData = ObsidianCanvasData;

export interface WordSection {
    title: string;
    content: string;
}

export type BuiltInCardDisplaySection =
    'definitions' |
    'sources' |
    'frequency' |
    'examples' |
    'memory' |
    'forms' |
    'morphology' |
    'phrases' |
    'usage' |
    'relations' |
    'derivedWords' |
    'images' |
    'custom' |
    'note' |
    'identity' |
    'biography' |
    'timeline' |
    'achievements' |
    'works' |
    'personRelations' |
    'definition' |
    'principles' |
    'misconceptions' |
    'prerequisites' |
    'relatedConcepts';

export type CardDisplaySection = BuiltInCardDisplaySection | `field:${string}`;

export type WordCardDetailSection = CardDisplaySection;

export type WordCardPreviewDensity = 'simple' | 'standard' | 'rich';

export interface VocabularyBookDisplaySettings {
    previewDensity?: WordCardPreviewDensity;
    previewSections?: CardDisplaySection[];
    detailSections?: CardDisplaySection[];
    hiddenSections?: CardDisplaySection[];
}

// 词汇定义
export interface WordDefinition {
    word: string;
    type?: LearningItemType;
    language?: string;
    studyKey?: string;
    aliases?: string[]; // 单词的别名列表
    definition: string; // 兼容旧版：有分区时保存首个分区内容
    rawDefinition?: string; // 原始完整定义（包含所有分区）
    sections?: WordSection[]; // 使用 --- 分隔的多分区内容
    source: string; // Canvas 文件路径
    nodeId: string; // Canvas 节点 ID
    color?: string;
    mastered?: boolean; // 是否已掌握
    isPattern?: boolean; // 是否为模式短语（包含 ... 占位符）
    patternParts?: string[]; // 模式短语的各个部分（不包含 ...）
    card?: HiWordsCard; // 正式 .hiwords 结构化词卡
    cardKind?: HiWordsCardKind; // .hiwords 文件级卡片类型
    cardModuleOrder?: string[]; // .hiwords 文件级默认区块顺序
    cardFields?: HiWordsFieldDefinition[]; // .hiwords 文件级低代码字段定义
    savedSentences?: HiWordsSentence[]; // Canvas 节点中的受控 Sentences 分区
    canvasNodeType?: 'text' | 'file';
    userNote?: string;
    favorite?: boolean;
    bookmarkOnly?: boolean;
    readingSelectedText?: string;
    lexicalFields?: LexicalFieldPolicy;
    userNoteSource?: {
        source: string;
        nodeId: string;
    };
}

export interface StudyItem {
    studyKey: string;
    word: string;
    type?: LearningItemType;
    language?: string;
    aliases: string[];
    mastered: boolean;
    sources: WordDefinition[];
    primary: WordDefinition;
}

// 生词本配置
export interface VocabularyBook {
    path: string; // Canvas 文件路径
    name: string; // 显示名称
    enabled: boolean; // 是否启用
    color?: string; // .hiwords 词库默认颜色，使用 Canvas-style color id: "1".."6"
    display?: VocabularyBookDisplaySettings; // 词库级详情显示偏好
}

// 高亮样式类型
export type HighlightStyle = 'underline' | 'background' | 'bold' | 'dotted' | 'wavy';

export type AIProvider = 'openai-compatible' | 'anthropic' | 'gemini' | 'custom';

export type AIProtocol = 'openai' | 'anthropic' | 'gemini';

export interface AIServiceSettings {
    apiProtocol?: AIProtocol;
    provider: AIProvider;
    apiUrl: string;
    apiKeySecretId: string;
    model: string;
    extraParams: string;
}

export interface AIDefinitionSettings {
    enabled: boolean;
    prompt: string;
}

export interface SelectionTranslateSettings {
    enabled: boolean;
    targetLang: string;
    prompt: string;
    explanationPrompt: string;
}

export type LearningItemType = 'word' | 'phrase' | 'concept' | 'term';

export interface StudyProgressItem {
    status: 'mastered';
    masteredAt?: string;
    updatedAt: string;
}

// 插件设置
export interface HiWordsSettings {
    vocabularyBooks: VocabularyBook[];
    favorites?: FavoriteBookmark[];
    favoritesMigrationVersion?: number;
    /** Vault-relative offline dictionary path; never a highlighting source. */
    hidictPath: string;
    mdxFolder: string;
    mdxPath: string;
    studyProgress?: Record<string, StudyProgressItem>;
    masteredMigrationVersion?: number;
    showDefinitionOnHover: boolean;
    enableAutoHighlight: boolean;
    enableWebHighlight: boolean;
    highlightStyle: HighlightStyle; // 高亮样式
    enableMasteredFeature: boolean; // 启用已掌握功能
    showMasteredInSidebar: boolean; // 在侧边栏显示已掌握单词
    blurDefinitions: boolean; // 模糊定义内容，悬停时显示
    // 发音地址模板（如：https://dict.youdao.com/dictvoice?audio={{word}}&type=2）
    ttsTemplate?: string;
    pronunciationVariant?: 'uk' | 'us';
    // AI 配置
    aiService: AIServiceSettings;
    aiProfiles?: Partial<Record<AIProvider, AIServiceSettings>>;
    aiDefinition: AIDefinitionSettings;
    // 自动布局设置（简化版）
    autoLayoutEnabled?: boolean; // 是否启用自动布局（使用固定参数的简单网格）
    // 卡片尺寸设置
    cardWidth?: number; // 卡片宽度（默认 260）
    cardHeight?: number; // 卡片高度（默认 120）
    // 高亮范围设置
    highlightMode?: 'all' | 'exclude' | 'include'; // 高亮模式：全部/排除/仅指定
    highlightPaths?: string; // 文件路径列表（逗号分隔）
    // 文件节点解析模式
    fileNodeParseMode?: 'filename' | 'content' | 'filename-with-alias'; // 文件节点解析模式
    // 启用分区 Tab 显示
    enableSectionTabs?: boolean;
    // 侧边栏默认显示模式：详情模式显示完整内容，单词模式仅显示标题行
    sidebarDefaultDisplayMode?: 'detail' | 'word';
    // Structured .hiwords editor column widths (desktop only)
    hiWordsEditorSidebarWidth?: number;
    hiWordsEditorPreviewWidth?: number;
    // 划词翻译配置
    selectionTranslate: SelectionTranslateSettings;
}

// 词汇匹配信息
export interface WordMatch {
    word: string;
    definition: WordDefinition;
    from: number;
    to: number;
    color: string;
    matchedText?: string; // 实际匹配到的文本（用于模式短语）
    segments?: Array<{from: number, to: number}>; // 分段高亮的位置（用于模式短语）
}

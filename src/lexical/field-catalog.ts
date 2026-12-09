/** Single field identity list shared by editor policies, AI and import diagnostics. */
export const LEXICAL_FIELDS = [
    { id: 'language', label: 'Entry language', zh: '词条语言', ai: false, required: true, reading: false },
    { id: 'translationLanguage', label: 'Translation language', zh: '译义语言', ai: false, required: true, reading: false },
    { id: 'itemType', label: 'Entry type', zh: '词条类型', ai: false, required: true, reading: false },
    { id: 'phonetics', label: 'Pronunciation', zh: '音标', ai: false },
    { id: 'cefr', label: 'CEFR level', zh: 'CEFR 等级', ai: true },
    { id: 'examTags', label: 'Exam tags', zh: '考试标签', ai: false },
    { id: 'topic', label: 'Topic', zh: '话题', ai: true },
    { id: 'meanings', required: true, label: 'Meanings', zh: '释义', ai: true },
    { id: 'examples', label: 'Examples', zh: '例句', ai: true },
    { id: 'forms', label: 'Word forms', zh: '词形变化', ai: false },
    { id: 'derivedWords', label: 'Word family', zh: '词族', ai: true },
    { id: 'phrases', label: 'Phrases and collocations', zh: '短语与搭配', ai: true },
    { id: 'relations', label: 'Related words', zh: '关联词', ai: true },
    { id: 'tip', label: 'Usage tip', zh: '用法提示', ai: true },
    { id: 'usageNote', label: 'Usage notes', zh: '用法说明', ai: true },
    { id: 'frequency', label: 'Frequency', zh: '词频', ai: false },
    { id: 'sources', label: 'Sources', zh: '内容来源', ai: false, editor: false },
] as const;
export type LexicalFieldId = typeof LEXICAL_FIELDS[number]['id'];
export type LexicalFieldPolicy = Partial<Record<LexicalFieldId, { editorVisible?: boolean; visible?: boolean; aiAllowed?: boolean }>>;

/** Names stay independent of UI entry points and work in offline conversion tools. */
export function getLexicalFieldLabel(id: string, language = 'en'): string {
    const field = LEXICAL_FIELDS.find(field => field.id === id);
    return field ? language.startsWith('zh') ? field.zh : field.label : id;
}
export const LEXICAL_USAGE_GUIDANCE = 'tip (Usage tip): brief practical guidance on using the entry. usageNote (Usage notes): explanatory notes, distinctions, common mistakes, regional differences, spelling or register. Keep their contents separate and do not repeat the same note in both fields.';

import { getLanguage } from 'obsidian';
import { LEXICAL_FIELDS, LexicalFieldPolicy, getLexicalFieldLabel } from '../lexical/field-catalog';

const fieldName = (id: string) => { const field = LEXICAL_FIELDS.find(field => field.id === id)!; return { label: field.label, zh: field.zh }; };

export const WORD_EDITOR_SECTIONS = [
    { id: 'word', label: 'Entry', zh: '词条', fields: ['language', 'translationLanguage', 'itemType'] },
    { id: 'pronunciation', ...fieldName('phonetics'), fields: ['phonetics'] },
    { id: 'meanings', ...fieldName('meanings'), fields: ['meanings'] },
    { id: 'examples', ...fieldName('examples'), fields: ['examples'] },
    { id: 'forms', ...fieldName('forms'), fields: ['forms'] },
    { id: 'phrases', ...fieldName('phrases'), fields: ['phrases'] },
    { id: 'usage', label: 'Usage', zh: '用法', fields: ['tip', 'usageNote'] },
    { id: 'related', label: 'Word family and relations', zh: '词族与关联', fields: ['derivedWords', 'relations'] },
    { id: 'classification', label: 'Classification and frequency', zh: '分类与词频', fields: ['cefr', 'examTags', 'topic', 'frequency'] },
    { id: 'personal', label: 'My records', zh: '个人记录', fields: [] },
    { id: 'sources', ...fieldName('sources'), settingsOnly: true, fields: ['sources'] },
    { id: 'images', label: 'Images', zh: '图片', fields: [] },
] as const;
export type WordEditorSection = typeof WORD_EDITOR_SECTIONS[number]['id'];
export const editorText = (en: string, zh: string): string => getLanguage().startsWith('zh') ? zh : en;
export const lexicalFieldLabel = (id: string): string => getLexicalFieldLabel(id, getLanguage());
export const wordEditorSectionLabel = (id: WordEditorSection): string => {
    const section = WORD_EDITOR_SECTIONS.find(section => section.id === id)!;
    return editorText(section.label, section.zh);
};

export function wordEditorModules(policy: LexicalFieldPolicy = {}) {
    return WORD_EDITOR_SECTIONS.filter(section => !('settingsOnly' in section)).filter(section => !section.fields.length || section.id === 'word' || section.id === 'meanings'
        || section.fields.some(field => policy[field as keyof LexicalFieldPolicy]?.editorVisible !== false))
        .map(section => ({ id: section.id, title: editorText(section.label, section.zh), description: '' }));
}

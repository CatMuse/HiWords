import { renderHiWordsFrequency } from '../hiwords-card-sections';
import type { HiWordsPack, HiWordsWordCard } from '../../schema/hiwords';
import type { LexicalFieldId } from '../../lexical/field-catalog';
import type { CardEditorCallbacks } from '../hiwords-card-editor';
import { editorText as tr, lexicalFieldLabel, wordEditorSectionLabel } from '../../editor/word-editor-layout';
import { createStableId } from '../../editor/hiwords-document';
import { field, grid, select, check, collection, section, splitValues } from './controls';
import { editMeanings, editExamples, editForms, editPhrases, editRelated } from './collections';

/** Direct editing of the shared lexical model. No legacy modules or imported-field fallback. */
export function renderLexicalEditor(root: HTMLElement, pack: HiWordsPack, card: HiWordsWordCard, cb: CardEditorCallbacks, module: string) {
    root.addClass('hi-words-lexical-editor');
    const data = card.data;
    const visible = (key: string) => pack.lexicalFields?.[key as LexicalFieldId]?.editorVisible !== false;
    const text = (parent: HTMLElement, key: 'topic' | 'tip' | 'usageNote', multiline = false) => {
        if (visible(key)) field(parent, lexicalFieldLabel(key), data[key] || '', value => { data[key] = value || undefined; cb.onChange(); }, { multiline });
    };
    switch (module) {
        case 'word': {
            const body = section(root, wordEditorSectionLabel('word'), tr('The word, phrase or term shared by dictionary lookup, your vocabulary and AI.', '词典查询、词库与 AI 使用同一份词条内容。'));
            const fields = grid(body);
            field(fields, tr('Headword', '词条'), card.title, value => { card.title = value; cb.onWordChange(); });
            select(fields, lexicalFieldLabel('itemType'), data.itemType, [['word', tr('Word', '单词')], ['phrase', tr('Phrase', '短语')], ['term', tr('Term', '术语')]], value => { data.itemType = value as typeof data.itemType; cb.onChange(); });
            const languages = body.createEl('details', { cls: 'hi-words-lexical-details' });
            languages.createEl('summary', { text: tr('Languages', '语言设置') });
            field(languages, lexicalFieldLabel('language'), data.language, value => { data.language = value.trim(); cb.onChange(); }, { placeholder: 'en' });
            field(languages, lexicalFieldLabel('translationLanguage'), data.translationLanguage, value => { data.translationLanguage = value.trim(); cb.onChange(); }, { placeholder: 'zh-CN' });
            field(body, tr('Spelling aliases', '拼写别名'), (card.aliases || []).join(', '), value => { card.aliases = splitValues(value); cb.onChange(); }, { placeholder: tr('Alternative spellings; word forms have their own section', '仅填写其他拼写，词形变化请在独立分区编辑') });
            field(body, tr('Personal tags', '个人标签'), (card.tags || []).join(', '), value => { card.tags = splitValues(value); cb.onChange(); });
            if (data.sources?.length) {
                const sources = body.createEl('details', { cls: 'hi-words-lexical-details' });
                sources.createEl('summary', { text: lexicalFieldLabel('sources') });
                for (const source of data.sources) sources.createDiv({ text: [source.name, source.version, source.license].filter(Boolean).join(' · '), cls: 'hi-words-lexical-help' });
            }
            break;
        }
        case 'pronunciation': {
            const body = section(root, wordEditorSectionLabel('pronunciation'));
            if (visible('phonetics')) {
                const fields = grid(body);
                for (const [accent, label] of [['us', tr('US pronunciation', '美式音标')], ['uk', tr('UK pronunciation', '英式音标')]] as const) {
                    field(fields, label, data.phonetics?.[accent] || '', value => { data.phonetics = { ...data.phonetics, [accent]: value || undefined }; delete data.phonetics.sourceIds; cb.onChange(); });
                }
                const other = body.createEl('details', { cls: 'hi-words-lexical-details' }); other.open = !!data.phonetics?.unclassified;
                other.createEl('summary', { text: tr('Other pronunciation', '其他音标') });
                field(other, tr('Unspecified accent', '未指定口音'), data.phonetics?.unclassified || '', value => { data.phonetics = { ...data.phonetics, unclassified: value || undefined }; delete data.phonetics.sourceIds; cb.onChange(); });
            }
            break;
        }
        case 'meanings': editMeanings(root, card, cb); break;
        case 'examples': editExamples(root, card, cb, data.examples, values => data.examples = values); break;
        case 'forms': editForms(root, card, cb); break;
        case 'phrases': editPhrases(root, card, cb); break;
        case 'related': editRelated(root, card, cb, visible); break;
        case 'usage': {
            const body = section(root, wordEditorSectionLabel('usage')); text(body, 'tip', true); text(body, 'usageNote', true);
            break;
        }
        case 'classification': {
            const body = section(root, wordEditorSectionLabel('classification'));
            const fields = grid(body);
            if (visible('cefr')) {
                select(fields, lexicalFieldLabel('cefr'), data.cefr || '', ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'], value => { data.cefr = value || undefined; cb.onChange(); });
                check(fields, tr('This level is an estimate', '此等级为估计值'), !!data.cefrEstimated, value => { data.cefrEstimated = value || undefined; cb.onChange(); });
            }
            text(fields, 'topic');
            if (visible('examTags')) field(fields, lexicalFieldLabel('examTags'), (data.examTags || []).join(', '), value => { data.examTags = splitValues(value); cb.onChange(); });
            if (visible('frequency')) {
                renderHiWordsFrequency(body, card);
                if (!data.frequency) body.createEl('p', { cls: 'hi-words-lexical-help', text: tr('No frequency provided by the dictionary.', '词典未提供词频。') });
            }
            break;
        }
        case 'personal': {
            const body = section(root, wordEditorSectionLabel('personal'), tr('Your notes and reading sentences stay separate from dictionary examples and AI content.', '笔记与阅读原句独立于词典例句和 AI 内容保存。'));
            field(body, tr('My note', '我的笔记'), card.note?.text || '', value => { card.note = value ? { text: value } : undefined; cb.onChange(); }, { multiline: true });
            collection<NonNullable<HiWordsWordCard["readingRecords"]>[number]>(body, tr('Reading sentences', '阅读原句'), card.readingRecords, values => card.readingRecords = values,
                () => ({ id: createStableId('reading'), text: '', selectedText: card.title, source: '', createdAt: new Date().toISOString() }),
                (row, record, commit) => {
                    field(row, tr('Original sentence', '原句'), record.text, value => { record.text = value; commit(); }, { multiline: true });
                    const fields = grid(row);
                    field(fields, tr('Selected text', '原文选词'), record.selectedText, value => { record.selectedText = value; commit(); });
                    field(fields, tr('Source path or URL', '来源路径或网址'), record.source, value => { record.source = value; commit(); });
                    field(fields, tr('Location', '位置'), record.location || '', value => { record.location = value || undefined; commit(); });
                    field(fields, tr('Saved at', '保存时间'), record.createdAt, () => {}, { readonly: true });
                }, cb, item => item.text);
            break;
        }
    }
}

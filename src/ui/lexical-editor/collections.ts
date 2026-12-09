import { FORM_TYPES, PARTS_OF_SPEECH, meaningLabel, partOfSpeechLabel } from '../../lexical/types';
import { createStableId } from '../../editor/hiwords-document';
import type { LexicalExample, LexicalMeaning, LexicalSource, LexicalPhrase, LexicalForm, LexicalDerivedWord, LexicalContent, SourcedContent } from '../../lexical/types';
import type { HiWordsWordCard } from '../../schema/hiwords';
import type { CardEditorCallbacks } from '../hiwords-card-editor';
import { editorText as tr, lexicalFieldLabel } from '../../editor/word-editor-layout';
import { dictText } from '../../dictionary/text';
import { collection, field, grid, list, multi, select, splitValues } from './controls';

const posOptions = PARTS_OF_SPEECH.map(pos => [pos, `${partOfSpeechLabel(pos) || '—'} ${pos}`] as const);
const clearSource = (item: SourcedContent) => { delete item.sourceIds; };
function provenance(root: HTMLElement, item: SourcedContent, sources?: LexicalSource[]) {
    const names = (sources || []).filter(source => item.sourceIds?.includes(source.id)).map(source => source.name);
    if (names.length) root.createDiv({ cls: 'hi-words-lexical-provenance', text: `${tr('Source', '来源')} · ${names.join(' · ')}` });
}
function senseSelect(root: HTMLElement, card: HiWordsWordCard, value: string | undefined, change: (value: string | undefined) => void) {
    return select(root, tr('Related meaning', '关联释义'), value || '', [
        ['', tr('General · no specific meaning', '通用 · 不关联具体释义')],
        ...card.data.meanings.map((meaning, i) => [meaning.id, `${i + 1}. ${meaningLabel(meaning)} ${meaning.translation || meaning.definition || ''}`] as const),
    ], value => change(value || undefined));
}
export function editMeanings(root: HTMLElement, card: HiWordsWordCard, cb: CardEditorCallbacks) {
    collection(root, lexicalFieldLabel('meanings'), card.data.meanings, values => card.data.meanings = values,
        (): LexicalMeaning => ({ id: createStableId('meaning'), partsOfSpeech: ['unknown'] }),
        (body, meaning, commit) => {
            provenance(body, meaning, card.data.sources);
            multi(body, tr('Parts of speech', '词性'), meaning.partsOfSpeech, posOptions, values => {
                meaning.partsOfSpeech = values.length ? values as LexicalMeaning['partsOfSpeech'] : ['unknown'];
                delete meaning.sourceLabels; commit();
            });
            const main = grid(body);
            field(main, tr('Translation', '译义'), meaning.translation || '', text => { meaning.translation = text || undefined; commit(); }, { multiline: true });
            field(main, tr('Original-language definition', '原语言释义'), meaning.definition || '', text => { meaning.definition = text || undefined; commit(); }, { multiline: true });
            const details = body.createEl('details', { cls: 'hi-words-lexical-details' });
            details.createEl('summary', { text: tr('Grammar, labels and pronunciation', '语法、标签与义项音标') });
            const metadata = grid(details);
            for (const [key, label] of [['sourceLabels', tr('Dictionary POS labels', '词典原始词性')], ['grammar', tr('Grammar', '语法标记')], ['patterns', tr('Patterns', '句型')], ['register', tr('Register', '语域')], ['domains', tr('Domains', '领域')]] as const) {
                field(metadata, label, (meaning[key] || []).join(', '), text => { meaning[key] = splitValues(text); commit(); });
            }
            const distinctPronunciation = meaning.phonetics && (['us', 'uk', 'unclassified'] as const).some(key => meaning.phonetics?.[key] && meaning.phonetics[key] !== card.data.phonetics?.[key]);
            const pronunciation = details.createEl('details', { cls: 'hi-words-lexical-details' });
            pronunciation.open = !!distinctPronunciation;
            pronunciation.createEl('summary', { text: tr('Different pronunciation for this meaning', '此义项的不同读音') });
            for (const [accent, label] of [['us', tr('US pronunciation', '美式音标')], ['uk', tr('UK pronunciation', '英式音标')], ['unclassified', tr('Unspecified accent', '未指定口音')]] as const) {
                field(pronunciation, label, meaning.phonetics?.[accent] || '', text => {
                    meaning.phonetics = { ...meaning.phonetics, [accent]: text || undefined }; delete meaning.phonetics.sourceIds; commit();
                });
            }
        }, { ...cb, onStructureChange: () => {
            const ids = new Set(card.data.meanings.map(m => m.id));
            for (const example of [...(card.data.examples || []), ...(card.data.phrases || []).flatMap(p => p.examples || [])]) if (example.meaningId && !ids.has(example.meaningId)) delete example.meaningId;
            for (const relation of card.data.relations || []) if (relation.meaningId && !ids.has(relation.meaningId)) delete relation.meaningId;
            cb.onStructureChange();
        } }, meaning => `${meaningLabel(meaning)} ${meaning.translation || meaning.definition || ''}`.trim(), clearSource);
}
export function editExamples(root: HTMLElement, card: HiWordsWordCard, cb: CardEditorCallbacks,
    items: LexicalExample[] | undefined, assign: (values: LexicalExample[]) => void) {
    collection(root, lexicalFieldLabel('examples'), items, assign,
        (): LexicalExample => ({ id: createStableId('example'), text: '' }),
        (body, example, commit) => {
            provenance(body, example, card.data.sources);
            const fields = grid(body);
            field(fields, tr('Example', '例句原文'), example.text, text => { example.text = text; commit(); }, { multiline: true });
            field(fields, tr('Translation', '译文'), example.translation || '', text => { example.translation = text || undefined; commit(); }, { multiline: true });
            senseSelect(body, card, example.meaningId, id => { example.meaningId = id; commit(); });
        }, cb, item => item.text, clearSource);
}
export function editForms(root: HTMLElement, card: HiWordsWordCard, cb: CardEditorCallbacks) {
    collection<LexicalForm>(root, lexicalFieldLabel('forms'), card.data.forms, values => card.data.forms = values,
        () => ({ text: '', types: [] }), (body, form, commit) => {
            provenance(body, form, card.data.sources);
            field(body, tr('Word form', '词形'), form.text, text => { form.text = text; commit(); });
            multi(body, tr('Changes', '变化类型'), form.types, FORM_TYPES.map(type => [type, dictText(type)] as const), values => { form.types = values as typeof form.types; commit(); });
        }, cb, item => item.text, clearSource);
}
export function editPhrases(root: HTMLElement, card: HiWordsWordCard, cb: CardEditorCallbacks) {
    collection<LexicalPhrase>(root, lexicalFieldLabel('phrases'), card.data.phrases, values => card.data.phrases = values,
        () => ({ id: createStableId('phrase'), text: '', type: 'collocation' }), (body, phrase, commit) => {
            provenance(body, phrase, card.data.sources);
            const fields = grid(body);
            select(fields, tr('Type', '类型'), phrase.type, [['collocation', tr('Collocation', '搭配')], ['phrase', tr('Phrase', '短语')]], value => { phrase.type = value as typeof phrase.type; commit(); });
            field(fields, tr('Phrase', '短语'), phrase.text, text => { phrase.text = text; commit(); });
            field(body, tr('Translation', '译义'), phrase.translation || '', text => { phrase.translation = text || undefined; commit(); });
            editExamples(body, card, { ...cb, onChange: commit }, phrase.examples, values => { phrase.examples = values; clearSource(phrase); });
        }, cb, item => item.text, clearSource);
}
export function editRelated(root: HTMLElement, card: HiWordsWordCard, cb: CardEditorCallbacks, visible: (key: string) => boolean) {
    if (visible('derivedWords')) collection<LexicalDerivedWord>(root, lexicalFieldLabel('derivedWords'), card.data.derivedWords, values => card.data.derivedWords = values,
        () => ({ text: '' }), (body, item, commit) => {
            provenance(body, item, card.data.sources);
            const fields = grid(body);
            field(fields, tr('Word', '单词'), item.text, value => { item.text = value; commit(); });
            field(fields, tr('Translation', '译义'), item.translation || '', value => { item.translation = value || undefined; commit(); });
            multi(body, tr('Parts of speech', '词性'), item.partsOfSpeech || [], posOptions, value => { item.partsOfSpeech = value as typeof item.partsOfSpeech; commit(); });
        }, cb, item => item.text, clearSource);
    if (visible('relations')) collection<NonNullable<LexicalContent["relations"]>[number]>(root, lexicalFieldLabel('relations'), card.data.relations, values => card.data.relations = values,
        () => ({ type: 'synonym', target: '' }), (body, item, commit) => {
            const fields = grid(body);
            const types = [...new Set(['synonym', 'antonym', 'confusable', 'related', item.type])];
            select(fields, tr('Relationship', '关系'), item.type, types, value => { item.type = value; commit(); });
            field(fields, tr('Related word', '关联词'), item.target, value => { item.target = value; commit(); });
            field(body, tr('Distinction or note', '辨析或备注'), item.note || '', value => { item.note = value || undefined; commit(); }, { multiline: true });
            senseSelect(body, card, item.meaningId, value => { item.meaningId = value; commit(); });
        }, cb, item => `${item.type} · ${item.target}`);
}

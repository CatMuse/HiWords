import { LexicalEntry, FormType, normalizePartOfSpeech } from '../lexical/types';
import { compactLexicalValue } from '../lexical/ai-content';

export const OPEN_LEARNER_ID = 'open-learner-dict';
export const FORM_KEYS: Record<string, FormType> = { past: 'past', past_participle: 'pastParticiple', present_participle: 'presentParticiple', third_person: 'thirdPersonSingular', plural: 'plural', comparative: 'comparative', superlative: 'superlative', present: 'present', archaic: 'archaic' };
/** Same contract for release JSONL and MDX extraction. IDs are assigned by the adapter. */
export function openLearnerEntry(row: Record<string, any>, version = '1.0.0'): LexicalEntry {
    const word: string = row.display || row.word || row.phrase || row.collocation;
    const id: string = row.id || `word:${word.toLocaleLowerCase()}`;
    const source = { id: OPEN_LEARNER_ID, type: 'dictionary' as const, name: OPEN_LEARNER_ID, version, license: 'CC BY-SA 4.0', url: 'https://github.com/greypapl/open-learner-dict' };
    const sourceIds = [source.id];
    const phonetics = (s: Record<string, any>) => s.ipa_us || s.ipa_uk ? { us: s.ipa_us, uk: s.ipa_uk, sourceIds } : undefined;
    const senses = row.senses || row.names?.map((n: any) => ({ zh: n.zh, register: [n.type] })) || [{ zh: row.zh }];
    const meanings = senses.map((s: any, i: number) => ({ id: s.sense_id || `${id}:sense:${i + 1}`, upstreamId: s.sense_id, patterns: s.patterns, partsOfSpeech: [normalizePartOfSpeech(s.pos || '')], sourceLabels: s.pos ? [s.pos] : undefined, translation: s.zh, definition: s.en_short, grammar: s.grammar_tag ? [s.grammar_tag] : undefined, register: (s.register || []).filter((r: string) => !r.startsWith('domain:')), domains: (s.register || []).filter((r: string) => r.startsWith('domain:')).map((r: string) => r.slice(7)), phonetics: phonetics(s), sourceIds }));
    const forms = new Map<string, FormType[]>();
    for (const [key, text] of Object.entries(row.inflections || {})) if (FORM_KEYS[key] && typeof text === 'string' && text.trim()) forms.set(text.trim(), [...(forms.get(text) || []), FORM_KEYS[key]]);
    const related = senses.flatMap((s: any, i: number) => ['synonyms', 'antonyms'].flatMap(key => (s[key] || []).map((target: string) => ({ type: key === 'synonyms' ? 'synonym' : 'antonym', target, meaningId: meanings[i].id }))));
    const entry: LexicalEntry = { id, text: word, aliases: row.spelling_variants, identity: { dictionaryId: OPEN_LEARNER_ID, entryId: id, version }, language: 'en', translationLanguage: 'zh-CN', itemType: row.layer === 'phrase' || row.layer === 'collocation' ? 'phrase' : 'word', cefr: row.level, cefrEstimated: row.level_estimated || undefined, examTags: row.exam_tags, phonetics: phonetics(row), meanings,
        examples: senses.flatMap((s: any, i: number) => (s.examples || []).map((e: any, j: number) => ({ id: `${id}:example:${i}:${j}`, text: e.en, translation: e.zh, meaningId: meanings[i].id, sourceIds }))),
        forms: [...forms].map(([text, types]) => ({ text, types, sourceIds })), derivedWords: (row.word_family || []).map((text: string) => ({ text, sourceIds })),
        relations: related, tip: row.usage_tip?.zh, usageNote: row.synonym_note?.zh || row.names?.map((n: any) => n.note).filter(Boolean).join('；') || undefined,
        phrases: (row.relatedPhrases || []).map((p: any, i: number) => ({ id: `${id}:phrase:${i}`, text: p.text, type: p.type, translation: p.translation, sourceIds })),
        frequency: row.rank || row.frequencyLevel || typeof row.zipf === 'number' ? { source: row.rank ? OPEN_LEARNER_ID + '.rank' : OPEN_LEARNER_ID + '.zipf', rank: row.rank, zipf: row.zipf, level: row.frequencyLevel } : undefined, sources: [source] };
    return compactLexicalValue(entry);
}

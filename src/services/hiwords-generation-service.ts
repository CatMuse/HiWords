import { LEXICAL_FIELDS, LexicalFieldPolicy, LEXICAL_USAGE_GUIDANCE } from '../lexical/field-catalog';
import type HiWordsPlugin from '../../main';
import type { HiWordsWordCard } from '../schema/hiwords';
import type { LexicalContent } from '../lexical/types';
import { compactLexicalValue, parseAiLexicalContent, withAiSource } from '../lexical/ai-content';
import { record } from '../lexical/validation';
import { DictionaryService } from './dictionary-service';

export type HiWordsGeneratedContent = LexicalContent & { aliases?: string[] };

const GENERATION_PROMPT = `Create a concise learner-friendly English vocabulary entry for "{{word}}".
Return ONLY valid JSON with these fields. Use readable shared lexical names:
{
 "language":"en", "translationLanguage":"zh-CN", "itemType":"word",
 "aliases":["spelling variant"],
 "phonetics":{"us":"confirmed IPA","uk":"confirmed IPA"},
 "meanings":[{"partsOfSpeech":["noun"],"translation":"中文释义","definition":"optional concise English explanation","grammar":["optional C/U/vt./vi."],"register":["optional formal/informal"],"domains":["optional domain"]}],
 "examples":[{"text":"natural example","translation":"中文译文"}],
 "phrases":[{"type":"collocation","text":"common collocation","translation":"中文含义"}],
 "derivedWords":[{"text":"word family member","partsOfSpeech":["adjective"]}],
 "relations":[{"type":"synonym|antonym","target":"related word"}],
 "tip":"one concise Chinese usage tip",
 "usageNote":"optional explanatory notes, distinctions, regional differences or usage cautions",
 "cefr":"estimated A1|A2|B1|B2|C1|C2, only when reasonably confident",
 "topic":"optional short topic label"
}
Omit missing optional fields. Each meaning needs translation or definition, not necessarily both.
Valid partsOfSpeech: noun, verb, adjective, adverb, pronoun, preposition, conjunction, determiner, interjection, numeral, auxiliary, modal, phrase, unknown.
itemType is word, phrase or term. Prefer 1–3 meanings, 2 useful examples and up to 4 collocations.
${LEXICAL_USAGE_GUIDANCE}
Keep related words relevant; synonyms are not automatically interchangeable.
Do not generate forms, morphology, memory, complex usage structures, IDs, sources, frequency, citations, user notes, study state or reading context. Never invent pronunciation. CEFR is an estimate, not a word-frequency score.`;

export class HiWordsGenerationService {
    private readonly dictionary: DictionaryService;
    constructor(private readonly plugin: HiWordsPlugin, private policy: LexicalFieldPolicy = {}) {
        this.dictionary = new DictionaryService({ service: plugin.settings.aiService, apiKey: plugin.getAIAPIKey(), prompt: GENERATION_PROMPT + '\nAllowed content fields: ' + LEXICAL_FIELDS.filter(f => f.ai && this.policy[f.id]?.aiAllowed !== false).map(f => f.id).join(', ') + '. Omit fields not on this list except language, translationLanguage and itemType.', maxTokens: 6000 });
    }
    async generate(word: string): Promise<HiWordsGeneratedContent> {
        const response = await this.dictionary.fetchDefinition(word);
        const raw = response.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        const value: unknown = JSON.parse(raw);
        const content = parseAiLexicalContent(value);
        if (!content) throw new Error('AI returned no usable vocabulary meanings.');
        for (const field of LEXICAL_FIELDS) {
            if (field.id !== 'meanings' && (!field.ai || this.policy[field.id]?.aiAllowed === false)) delete (content as unknown as Record<string, unknown>)[field.id];
        }
        if (this.policy.meanings?.aiAllowed === false) content.meanings = [];
        const aliases = record(value) && Array.isArray(value.aliases)
            ? value.aliases.filter((item: unknown): item is string => typeof item === 'string' && !!item.trim()).map((item: string) => item.trim()) : undefined;
        return compactLexicalValue({ ...withAiSource(content, this.plugin.settings.aiService.provider, this.plugin.settings.aiService.model), aliases });
    }
}

/** Generation is an editable draft. Existing meanings never match by part of speech alone. */
export function mergeGeneratedContent(card: HiWordsWordCard, generated: HiWordsGeneratedContent): HiWordsWordCard {
    const merged: HiWordsWordCard = JSON.parse(JSON.stringify(card));
    if (!merged.aliases?.length && generated.aliases?.length) merged.aliases = generated.aliases;
    if (!merged.data.meanings.some(item => item.translation?.trim() || item.definition?.trim())) {
        merged.data.meanings = generated.meanings;
        merged.data.language = generated.language || merged.data.language;
        merged.data.translationLanguage = generated.translationLanguage || merged.data.translationLanguage;
        merged.data.itemType = generated.itemType || merged.data.itemType;
    } else {
        // New meanings remain separate for review; no cross-sense translation/definition filling.
        const key = (item: LexicalContent['meanings'][number]) => JSON.stringify([item.partsOfSpeech, item.translation || '', item.definition || '']);
        const existing = new Set(merged.data.meanings.map(key));
        merged.data.meanings.push(...generated.meanings.filter(item => !existing.has(key(item))));
    }
    for (const key of ['cefr', 'topic', 'tip', 'usageNote'] as const) {
        if (!merged.data[key]?.trim() && generated[key]?.trim()) { merged.data[key] = generated[key]; if (key === 'cefr') merged.data.cefrEstimated = generated.cefrEstimated; }
    }
    if (generated.phonetics) {
        const current = merged.data.phonetics;
        merged.data.phonetics = { ...generated.phonetics, ...current, sourceIds: [...new Set([...(current?.sourceIds || []), ...(generated.phonetics.sourceIds || [])])] };
    }
    for (const key of ['examples', 'forms', 'derivedWords', 'phrases', 'relations'] as const) {
        if (!merged.data[key]?.length && generated[key]?.length) Object.assign(merged.data, { [key]: generated[key] });
    }
    if (generated.sources?.length) merged.data.sources = [...(merged.data.sources || []), ...generated.sources.filter(source => !merged.data.sources?.some(item => item.id === source.id))];
    return compactLexicalValue(merged);
}

import type { HiWordsWordCard } from '../schema/hiwords';
import { LEXICAL_FIELDS } from './field-catalog';
/** Apply approved lexical fields only. Personal content always comes from the stored card. */
export function applyLexicalDraft(stored: HiWordsWordCard, draft: HiWordsWordCard, fields: ReadonlySet<string>): HiWordsWordCard {
    const next: HiWordsWordCard = JSON.parse(JSON.stringify(stored));
    for (const field of fields) {
        if (field === 'aliases') { next.aliases = draft.aliases; continue; }
        if (!LEXICAL_FIELDS.some(item => item.id === field && item.ai)) continue;
        const value = (draft.data as unknown as Record<string, unknown>)[field];
        if (value !== undefined) (next.data as unknown as Record<string, unknown>)[field] = JSON.parse(JSON.stringify(value));
    }
    next.data.sources = [...new Map([...(stored.data.sources || []), ...(draft.data.sources || [])].map(s => [s.id, s])).values()];
    const meanings = new Set(next.data.meanings.map(m => m.id));
    for (const example of [...(next.data.examples || []), ...(next.data.phrases || []).flatMap(p => p.examples || [])]) if (example.meaningId && !meanings.has(example.meaningId)) delete example.meaningId;
    for (const relation of next.data.relations || []) if (relation.meaningId && !meanings.has(relation.meaningId)) delete relation.meaningId;
    if (fields.has('cefr')) next.data.cefrEstimated = draft.data.cefrEstimated;
    return next;
}

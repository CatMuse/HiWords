import type { CardDisplaySection } from '../utils';
import type { HiWordsWordCard } from '../schema/hiwords';
import type { LexicalContent } from '../lexical/types';

const removedReadingSections = new Set<CardDisplaySection>([
    'sources', 'field:source_phonetic', 'field:bnc_rank',
]);

/** Adapt legacy ECDICT metadata for reading, without changing vocabulary files. */
export function readingMetadataSections(sections: CardDisplaySection[], card: HiWordsWordCard): CardDisplaySection[] {
    const result = sections.filter(section => !removedReadingSections.has(section));
    const rankIndex = result.indexOf('field:frq_rank');
    if (rankIndex >= 0) {
        if (!result.includes('frequency') && readingFrequency(card)) result.splice(rankIndex, 1, 'frequency');
        else result.splice(rankIndex, 1);
    }
    return result;
}

export function readingFrequency(card: HiWordsWordCard): LexicalContent['frequency'] {
    const frequency = card.data.frequency;
    if (frequency && (frequency.rank !== undefined || frequency.level !== undefined)) return frequency;
    const rank = card.fieldValues?.frq_rank;
    if (typeof rank !== 'number' || !Number.isInteger(rank) || rank <= 0) return frequency;
    return { source: 'ecdict.frq', rank, level: frequencyLevel(rank) };
}

/** Existing HiDict ECDICT rank thresholds; this is not CEFR or an exam level. */
export function frequencyLevel(rank: number): number {
    return rank <= 1000 ? 5 : rank <= 3000 ? 4 : rank <= 5000 ? 3 : rank <= 10000 ? 2 : 1;
}

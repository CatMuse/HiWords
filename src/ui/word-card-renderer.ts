import { meaningLabel, type LexicalContent } from '../lexical/types';
import type { App } from 'obsidian';
import { dictText } from '../dictionary/text';
import { readingFrequency, readingMetadataSections } from './word-card-metadata';
import type { CardDisplaySection, VocabularyBookDisplaySettings, WordCardPreviewDensity, WordDefinition } from '../utils';
import { isConceptCard, isCustomCard, isPersonCard, isWordCard } from '../schema/hiwords';
import { getOrderedCardDisplaySections } from '../knowledge';
import { renderConceptCardSection, renderCustomCardSection, renderDynamicFieldSection, renderPersonCardSection } from './knowledge-card-sections';
import {
    renderHiWordsCustom,
    renderHiWordsDerivedWords,
    renderHiWordsForms,
    renderHiWordsImages,
    renderHiWordsMeanings,
    renderHiWordsPhrases,
    renderHiWordsRelations,
    renderHiWordsSentences,
    renderHiWordsUsage,
    renderHiWordsSources,
    renderHiWordsFrequency,
} from './hiwords-card-sections';

export type WordCardRenderMode = 'popover' | 'sidebar' | 'editor';

interface RenderOptions {
    mode: WordCardRenderMode;
    app?: App;
    pronunciationVariant?: 'uk' | 'us';
    pronunciationTarget?: HTMLElement;
    onPronunciationClick?: (variant: 'uk' | 'us') => void | Promise<void>;
    display?: VocabularyBookDisplaySettings;
    onNavigate?: (word: string) => void;
    linkedSections?: CardDisplaySection[];
}

export const DEFAULT_WORD_CARD_DETAIL_SECTIONS: CardDisplaySection[] = [
    'definitions', 'derivedWords', 'morphology', 'phrases', 'examples', 'memory',
    'relations', 'usage', 'forms', 'frequency', 'sources', 'images', 'custom', 'note',
];

export const DEFAULT_WORD_CARD_PREVIEW_SECTIONS: CardDisplaySection[] = ['definitions'];
export const DEFAULT_WORD_CARD_PREVIEW_DENSITY: WordCardPreviewDensity = 'standard';

export function renderWordCard(container: HTMLElement, wordDef: WordDefinition, options: RenderOptions): boolean {
    const original = wordDef.card;
    const kind = wordDef.cardKind;
    if (original && kind === 'language.word' && wordDef.lexicalFields && options.mode !== 'editor') {
        const card = { ...original, data: { ...original.data } };
        for (const [key, rule] of Object.entries(wordDef.lexicalFields)) if (rule.visible === false) {
            delete (card.data as unknown as Record<string, unknown>)[key];
            if (key === 'phonetics' && isWordCard(card, kind)) card.data.meanings = card.data.meanings.map(({ phonetics, ...meaning }) => meaning);
        }
        // Core arrays stay structurally valid; hiding is a view projection only.
        if (!(card.data as { meanings?: unknown }).meanings) (card.data as { meanings: unknown[] }).meanings = [];
        wordDef = { ...wordDef, card };
    }
    const card = wordDef.card;
    if (!card || !kind) return false;
    container.empty();
    const root = container.createDiv({ cls: `hi-words-structured-card hi-words-structured-card-${options.mode}` });
    const isPreview = options.mode === 'popover';
    const density = options.display?.previewDensity || DEFAULT_WORD_CARD_PREVIEW_DENSITY;
    const hidden = new Set(options.display?.hiddenSections || []);
    const sectionDefinitions = getOrderedCardDisplaySections(kind, wordDef.cardModuleOrder, wordDef.cardFields);
    const supported = sectionDefinitions.filter(section => section.isAvailable(card)).map(section => section.id);
    // Imported field metadata must not turn a word preview into a full data sheet.
    const languageCard = isWordCard(card, kind);
    const defaultPreview = languageCard ? DEFAULT_WORD_CARD_PREVIEW_SECTIONS
        : sectionDefinitions.filter(section => section.previewByDefault).map(section => section.id);
    const previewMembership = new Set(unique(options.display?.previewSections || defaultPreview));
    const preview = supported.filter(section => previewMembership.has(section) && !hidden.has(section));
    const configuredDetails = new Set(unique(options.display?.detailSections || supported.filter(section => !previewMembership.has(section))));
    const details = supported.filter(section =>
        !previewMembership.has(section) && !hidden.has(section) &&
        (configuredDetails.has(section) || !options.display?.detailSections)
    );
    for (const section of supported) {
        if (!previewMembership.has(section) && !hidden.has(section) && !details.includes(section)) details.push(section);
    }
    const hasLayoutOverride = options.display?.previewSections !== undefined || options.display?.detailSections !== undefined;
    const selectedSections = isPreview
        ? preview
        : hasLayoutOverride
            ? [...preview, ...details]
            : supported.filter(section => !hidden.has(section));

    const sectionsToRender = languageCard && options.mode !== 'editor'
        ? readingMetadataSections(selectedSections, card).filter(section => !hidden.has(section)) : selectedSections;

    options = { ...options, linkedSections: !isPreview && sectionsToRender.includes('definitions') ? sectionsToRender : [] };
    if (isWordCard(card, kind)) renderMeta(root, wordDef, options);
    const frequencyInHeader = languageCard && !isPreview && sectionsToRender.includes('frequency');
    if (frequencyInHeader) renderSection(root, wordDef, 'frequency', undefined, options);
    const secondary = new Set<CardDisplaySection>(['sources', 'custom']);
    const deferred = languageCard && options.mode === 'sidebar'
        ? sectionsToRender.filter(section => secondary.has(section) || section.startsWith('field:')) : [];
    for (const section of sectionsToRender.filter(section => !deferred.includes(section) && !(frequencyInHeader && section === 'frequency'))) {
        renderSection(root, wordDef, section, isPreview ? density : undefined, options);
    }
    if (deferred.length) {
        const disclosure = root.createEl('details', { cls: 'hi-words-card-secondary' });
        disclosure.createEl('summary', { text: dictText('moreInformation') });
        // Render on first expansion: remote images in custom fields stay unloaded until requested.
        disclosure.addEventListener('toggle', () => {
            if (!disclosure.open || disclosure.dataset.rendered) return;
            disclosure.dataset.rendered = 'true';
            const body = disclosure.createDiv({ cls: 'hi-words-card-secondary-body' });
            for (const section of deferred) renderSection(body, wordDef, section, undefined, options);
        });
    }
    return true;
}

function renderMeta(root: HTMLElement, wordDef: WordDefinition, options: RenderOptions): void {
    const card = wordDef.card;
    if (!card || !wordDef.cardKind || !isWordCard(card, wordDef.cardKind)) return;
    const pronunciations = wordPronunciations(card.data, options.pronunciationVariant || 'us');
    if (pronunciations.length) renderWordPronunciations(options.pronunciationTarget || root.createDiv({ cls: 'hi-words-structured-meta' }), card.data,
        options.pronunciationVariant || 'us', options.onPronunciationClick);
    const labels = [card.data.cefr ? card.data.cefr : undefined, ...(card.data.examTags || []).map(tag => ['zk', 'gk', 'cet4', 'cet6', 'ky'].includes(tag) ? dictText(tag as 'zk' | 'gk' | 'cet4' | 'cet6' | 'ky') : tag), card.data.topic].filter((value): value is string => !!value?.trim());
    if (labels.length && options.mode !== 'popover') {
        const tags = root.createDiv({ cls: 'hi-words-structured-tags' });
        for (const label of labels) tags.createSpan({ text: label, cls: 'hi-words-structured-tag', attr: label === card.data.cefr && card.data.cefrEstimated ? { title: dictText('estimatedCefr') } : {} });
    }
}

function renderSection(
    root: HTMLElement,
    wordDef: WordDefinition,
    section: CardDisplaySection,
    density: WordCardPreviewDensity | undefined,
    options: RenderOptions
): void {
    const card = wordDef.card;
    if (!card || !wordDef.cardKind) return;
    if (section.startsWith('field:')) {
        const fieldId = section.slice('field:'.length);
        const field = wordDef.cardFields?.find(item => item.id === fieldId);
        if (field && field.id === 'exam_tags' && isWordCard(card, wordDef.cardKind) && options.mode !== 'editor') {
            const values = card.fieldValues?.[field.id];
            if (Array.isArray(values)) {
                const tags = [...new Set((values as unknown[]).filter((value): value is string => typeof value === 'string' && !!value.trim()).map(value => value.trim()))];
                if (tags.length) {
                    const group = root.createDiv({ cls: 'hi-words-exam-tags', attr: { role: 'group', 'aria-label': field.label } });
                    for (const tag of tags) group.createSpan({ text: tag, cls: 'hi-words-exam-tag' });
                }
            }
        } else if (field) renderDynamicFieldSection(root, card, field, options.app);
        return;
    }
    if (isPersonCard(card, wordDef.cardKind)) {
        renderPersonCardSection(root, card, section, options.app);
        return;
    }
    if (isConceptCard(card, wordDef.cardKind)) {
        renderConceptCardSection(root, card, section, options.app);
        return;
    }
    if (isCustomCard(card, wordDef.cardKind)) {
        renderCustomCardSection(root, card, section, options.app);
        return;
    }
    if (!isWordCard(card, wordDef.cardKind)) return;
    switch (section) {
        case 'sources': renderHiWordsSources(root, card); break;
        case 'frequency': renderHiWordsFrequency(root, options.mode === 'editor' ? card : { data: { ...card.data, frequency: readingFrequency(card) } }); break;
        case 'definitions': renderHiWordsMeanings(root, card, density === 'simple' ? 2 : density ? 3 : undefined, { examples: !!options.linkedSections?.includes('examples'), relations: !!options.linkedSections?.includes('relations'), navigate: options.onNavigate }); break;
        case 'examples': renderHiWordsSentences(root, options.linkedSections?.includes('examples') ? { data: { ...card.data, examples: card.data.examples?.filter(e => !card.data.meanings.some(m => m.id === e.meaningId && (m.translation?.trim() || m.definition?.trim()))) } } : card, density === 'rich' ? 2 : density ? 1 : undefined); break;
        case 'derivedWords': renderHiWordsDerivedWords(root, card); break;
        case 'phrases': renderHiWordsPhrases(root, card); break;
        case 'usage': renderHiWordsUsage(root, card); break;
        case 'relations': renderHiWordsRelations(root, options.linkedSections?.includes('relations') ? { data: { ...card.data, relations: card.data.relations?.filter(e => !card.data.meanings.some(m => m.id === e.meaningId && (m.translation?.trim() || m.definition?.trim()))) } } : card, options.onNavigate); break;
        case 'forms': renderHiWordsForms(root, card); break;
        case 'images': renderHiWordsImages(root, card, options.app); break;
        case 'custom': renderHiWordsCustom(root, card); break;
        case 'note': renderUserNote(root, wordDef); break;
    }
}

function renderUserNote(root: HTMLElement, wordDef: WordDefinition): void {
    if (!wordDef.userNote?.trim()) return;
    const section = root.createDiv({ cls: 'hi-words-structured-section' });
    section.createDiv({ cls: 'hi-words-structured-section-header' })
        .createDiv({ text: 'My note', cls: 'hi-words-structured-section-title' });
    section.createDiv({ text: wordDef.userNote, cls: 'hi-words-structured-memory-text' });
}

function unique<T>(values: T[]): T[] {
    return [...new Set(values)];
}

/** Collapse repeated sense pronunciations while retaining genuinely different readings. */
export function wordPronunciations(data: LexicalContent, preferred: 'us' | 'uk' = 'us') {
    const fallback = preferred === 'us' ? 'uk' : 'us';
    const groups = new Map<string, { value: string; variant: 'us' | 'uk'; labels: Set<string>; root: boolean }>();
    const add = (phonetics: LexicalContent['phonetics'], label = '', root = false) => {
        const variant = phonetics?.[preferred] ? preferred : phonetics?.[fallback] ? fallback : preferred;
        const value = (phonetics?.[variant] || phonetics?.unclassified || '').replace(/^\/|\/$/g, '').trim();
        if (!value) return;
        const key = `${variant}:${value}`, group = groups.get(key) || { value, variant, labels: new Set<string>(), root };
        if (label) group.labels.add(label);
        group.root ||= root;
        groups.set(key, group);
    };
    add(data.phonetics, '', true);
    for (const meaning of data.meanings) add(meaning.phonetics, meaningLabel(meaning));
    return [...groups.values()].map(group => ({ value: group.value, variant: group.variant,
        label: [groups.size > 1 && !group.root ? [...group.labels].join('/') : '', group.variant.toUpperCase()].filter(Boolean).join(' ') }));
}
export function renderWordPronunciations(target: HTMLElement, data: LexicalContent, preferred: 'us' | 'uk' = 'us', onClick?: (variant: 'us' | 'uk') => void | Promise<void>) {
    target.empty();
    for (const reading of wordPronunciations(data, preferred)) {
        const phonetic = target.createEl(onClick ? 'button' : 'span', { cls: 'hi-words-structured-phonetic',
            attr: onClick ? { type: 'button', 'aria-label': `${dictText('pronounce')} ${reading.label} /${reading.value}/` } : {} });
        phonetic.createSpan({ text: reading.label, cls: 'hi-words-structured-phonetic-label' });
        phonetic.createSpan({ text: `/${reading.value}/` });
        if (onClick) phonetic.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); void onClick(reading.variant); });
    }
}

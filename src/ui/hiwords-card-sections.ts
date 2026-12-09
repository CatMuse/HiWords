import { frequencyLevel } from './word-card-metadata';
import { dictText } from '../dictionary/text';
import { meaningLabel } from '../lexical/types';
import type { App } from 'obsidian';
import { normalizePath } from 'obsidian';
import type { HiWordsCard, HiWordsImage, HiWordsImageFieldOptions, HiWordsWordCard } from '../schema/hiwords';

export function renderHiWordsMeanings(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>, limit?: number, linked?: { examples: boolean; relations: boolean; navigate?: (word: string) => void }): void {
    const meanings = card.data.meanings.filter(item => item.translation?.trim() || item.definition?.trim());
    if (!meanings.length) return;
    const section = createSection(root, dictText('definition'), 'hi-words-card-definitions');
    if (limit !== undefined) {
        const groups = new Map<string, string[]>();
        for (const meaning of meanings.slice(0, limit)) {
            const pos = meaningLabel(meaning); const texts = groups.get(pos) || [];
            const text = meaning.translation?.trim() || meaning.definition?.trim() || '';
            if (!texts.includes(text)) texts.push(text); groups.set(pos, texts);
        }
        for (const [pos, texts] of groups) {
            const row = section.createDiv({ cls: 'hi-words-mdx-preview-meaning' });
            if (pos) row.createSpan({ text: pos, cls: 'hi-words-mdx-preview-pos' });
            row.createSpan({ text: texts.join('；') });
        }
        if (meanings.length > limit) section.createDiv({ text: dictText('moreMeanings'), cls: 'hi-words-card-more-hint' });
        return;
    }
    for (const meaning of meanings.slice(0, limit)) {
        const item = section.createDiv({ cls: 'hi-words-card-sense', attr: { 'data-meaning-id': meaning.id } });
        const header = item.createDiv({ cls: 'hi-words-card-sense-header' });
        header.createSpan({ text: meaningLabel(meaning), cls: 'hi-words-structured-pos' });
        if (meaning.translation?.trim()) header.createSpan({ text: meaning.translation?.trim(), cls: 'hi-words-structured-zh hi-words-card-sense-translation' });
        const metadata = [...(meaning.grammar || []), ...(meaning.register || []), ...(meaning.domains || [])];
        if (metadata.length) header.createSpan({ text: metadata.join(' · '), cls: 'hi-words-card-meta' });
        if (meaning.patterns?.length) item.createDiv({ text: meaning.patterns.join(' · '), cls: 'hi-words-card-meta' });
        if (meaning.definition?.trim()) item.createDiv({ text: meaning.definition?.trim(), cls: 'hi-words-structured-en' });
        if (linked?.examples) renderHiWordsSentences(item, { data: { ...card.data, examples: card.data.examples?.filter(example => example.meaningId === meaning.id) } }, undefined, true);
        if (linked?.relations) renderHiWordsRelations(item, { data: { ...card.data, relations: card.data.relations?.filter(relation => relation.meaningId === meaning.id) } }, linked.navigate, true);
    }
    if (limit !== undefined && meanings.length > limit) {
        section.createDiv({ text: dictText('moreMeanings'), cls: 'hi-words-card-more-hint' });
    }
}

export function renderHiWordsSentences(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>, limit?: number, inline = false): void {
    const sentences = (card.data.examples || []).filter(sentence => sentence.text.trim());
    if (!sentences.length) return;
    const section = inline ? root.createDiv({ cls: 'hi-words-card-sense-examples' }) : createSection(root, dictText('example'));
    for (const sentence of sentences.slice(0, limit)) {
        const item = section.createDiv({ cls: 'hi-words-structured-example hi-words-card-example' });
        item.createDiv({ text: sentence.text, cls: 'hi-words-structured-example-text' });
        if (sentence.translation) item.createDiv({ text: sentence.translation, cls: 'hi-words-structured-example-translation' });
        if (!inline && sentence.sourceIds?.length) item.createDiv({ text: (card.data.sources || []).filter(source => sentence.sourceIds?.includes(source.id)).map(source => source.name).join(' · '), cls: 'hi-words-structured-example-source' });
    }
}

export function renderHiWordsForms(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>): void {
    const forms = (card.data.forms || []).filter(item => item.text.trim());
    if (!forms.length) return;
    const section = createSection(root, dictText('forms'));
    const list = section.createDiv({ cls: 'hi-words-structured-form-list' });
    for (const item of forms) {
        const chip = list.createSpan({ cls: 'hi-words-structured-form-chip hi-words-card-form-chip' });
        chip.createSpan({ text: item.text, cls: 'hi-words-card-form-value' });
        chip.createSpan({ text: item.types.map(type => dictText(type)).join(" / "), cls: 'hi-words-card-form-type' });
    }
}

export function renderHiWordsDerivedWords(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>): void {
    const words = (card.data.derivedWords || []).filter(item => item.text.trim());
    if (!words.length) return;
    const section = createSection(root, dictText('wordFamily'));
    const list = section.createDiv({ cls: 'hi-words-card-derived-list' });
    for (const item of words) {
        const row = list.createDiv({ cls: 'hi-words-card-derived-item' });
        const header = row.createDiv({ cls: 'hi-words-card-derived-header' });
        header.createSpan({ text: item.text, cls: 'hi-words-structured-confusable-word' });
        if (item.partsOfSpeech) header.createSpan({ text: item.partsOfSpeech.map(formatPartOfSpeech).filter(Boolean).join("/"), cls: 'hi-words-card-derived-pos' });
        if (item.translation) row.createDiv({ text: item.translation, cls: 'hi-words-structured-memory-text' });
    }
}

export function renderHiWordsPhrases(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>): void {
    const phrases = (card.data.phrases || []).filter(item => item.text.trim());
    if (!phrases.length) return;
    const section = createSection(root, dictText('collocations'));
    for (const item of phrases) {
        const row = section.createDiv({ cls: 'hi-words-structured-phrase' });
        const head = row.createDiv({ cls: 'hi-words-card-derived-header' });
        head.createSpan({ text: item.text, cls: 'hi-words-structured-confusable-word' });
        if (item.translation) head.createSpan({
            text: item.translation,
            cls: 'hi-words-card-phrase-translation',
        });
        for (const example of item.examples || []) {
            row.createDiv({ text: example.text, cls: 'hi-words-structured-example-text' });
            if (example.translation) row.createDiv({ text: example.translation, cls: 'hi-words-structured-example-translation' });
        }
    }
}

export function renderHiWordsUsage(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>): void {
    for (const [key, label, cls] of [
        ['tip', 'usageTips', 'hi-words-card-usage-note hi-words-structured-memory-text'],
        ['usageNote', 'caution', 'hi-words-card-usage-notes hi-words-structured-memory-text'],
    ] as const) {
        const text = card.data[key]?.trim();
        if (!text) continue;
        const section = createSection(root, dictText(label), `hi-words-card-${key}`);
        section.createDiv({ text, cls });
    }
}

export function renderHiWordsRelations(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>, navigate?: (word: string) => void, inline = false): void {
    const relations = (card.data.relations || []).filter(item => item.target.trim());
    if (!relations.length) return;
    const section = inline ? root.createDiv({ cls: 'hi-words-card-sense-relations' }) : createSection(root, dictText('relatedWords'));
    const list = section.createDiv({ cls: 'hi-words-structured-relation-list' });
    const groups = new Map<string, HTMLElement>();
    for (const item of relations) {
        const existing = inline ? groups.get(item.type) : undefined;
        const row = existing || list.createDiv({ cls: 'hi-words-structured-relation' });
        groups.set(item.type, row);
        if (!existing) row.createSpan({ text: (['synonym', 'antonym', 'confusable', 'related'].includes(item.type) ? dictText(item.type as 'synonym' | 'antonym' | 'confusable' | 'related') : humanizeKey(item.type)), cls: 'hi-words-structured-relation-type' });
        if (navigate) {
            const link = row.createEl('button', { text: item.target, cls: 'hi-words-structured-relation-target hi-words-card-word-link', attr: { type: 'button' } });
            link.addEventListener('click', () => navigate(item.target));
        } else row.createSpan({ text: item.target, cls: 'hi-words-structured-relation-target' });
        if (item.note) row.createDiv({ text: item.note, cls: 'hi-words-structured-memory-text' });
    }
}

export function renderHiWordsImages(root: HTMLElement, card: HiWordsCard, app?: App): void {
    renderHiWordsImageItems(root, 'Images', card.images || [], app);
}

export function renderHiWordsImageItems(
    root: HTMLElement,
    title: string,
    values: HiWordsImage[],
    app?: App,
    options?: HiWordsImageFieldOptions,
): void {
    const images = values.filter(item => item.path.trim());
    if (!images.length) return;
    const visibleImages = options && !options.multiple ? images.slice(0, 1) : images;
    const section = createSection(root, title);
    const gallery = section.createDiv({ cls: 'hi-words-structured-image-gallery' });
    gallery.toggleClass('is-cover', options?.displayMode === 'cover');
    gallery.style.setProperty('--hi-words-image-aspect-ratio', formatAspectRatio(options?.aspectRatio));
    gallery.style.setProperty('--hi-words-image-fit', options?.fit || 'cover');
    for (const image of visibleImages) {
        const figure = gallery.createEl('figure', { cls: 'hi-words-structured-image' });
        const src = /^(?:https?:|data:|app:)/i.test(image.path)
            ? image.path
            : app?.vault.adapter.getResourcePath(normalizePath(image.path)) || image.path;
        const img = figure.createEl('img', { attr: { src, alt: image.alt || title, loading: 'lazy' } });
        img.addEventListener('error', () => {
            figure.remove();
            if (!gallery.querySelector('.hi-words-structured-image')) section.remove();
        });
        if (image.caption || image.source) figure.createEl('figcaption', { text: [image.caption, image.source].filter(Boolean).join(' · ') });
    }
}

function formatAspectRatio(value?: HiWordsImageFieldOptions['aspectRatio']): string {
    if (value === '1:1') return '1 / 1';
    if (value === '3:4') return '3 / 4';
    if (value === 'original') return 'auto';
    return '16 / 9';
}

export function renderHiWordsCustom(root: HTMLElement, card: HiWordsCard): void {
    const entries = (card.customSections || []).filter(item => item.title.trim() || item.content.trim());
    if (!entries.length) return;
    const section = createSection(root, 'Custom content');
    for (const item of entries) {
        const group = section.createDiv({ cls: 'hi-words-structured-subsection hi-words-card-custom-group' });
        if (item.title.trim()) group.createDiv({ text: item.title.trim(), cls: 'hi-words-structured-subtitle' });
        if (item.content.trim()) group.createDiv({ text: item.content.trim(), cls: 'hi-words-card-custom-value' });
    }
}

function createSection(root: HTMLElement, title: string, extraClass = ''): HTMLElement {
    const section = root.createDiv({ cls: `hi-words-structured-section hi-words-card-section ${extraClass}` });
    section.createDiv({ cls: 'hi-words-structured-section-header' })
        .createDiv({ text: title, cls: 'hi-words-structured-section-title' });
    return section;
}


function renderChips(container: HTMLElement, values: string[], code = false): void {
    const list = container.createDiv({ cls: 'hi-words-structured-chip-list' });
    for (const value of values) list.createSpan({ text: value, cls: `hi-words-structured-chip${code ? ' hi-words-structured-chip-code' : ''}` });
}

function nonEmpty(values?: string[]): string[] {
    return (values || []).map(value => value.trim()).filter(Boolean);
}

function humanizeKey(value: string): string {
    return value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').replace(/\b\w/g, character => character.toUpperCase());
}

function formatPartOfSpeech(value: string): string {
    const map: Record<string, string> = {
        noun: 'n.', verb: 'v.', adjective: 'adj.', adverb: 'adv.', pronoun: 'pron.',
        preposition: 'prep.', conjunction: 'conj.', determiner: 'det.', interjection: 'interj.', auxiliary: 'aux.',
        modal: 'modal v.', phrase: 'phr.',
    };
    return map[value.trim().toLowerCase()] || value;
}

export function renderHiWordsSources(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>): void {
    if (!card.data.sources?.length) return;
    const section = createSection(root, dictText('sources'));
    for (const source of card.data.sources || []) section.createDiv({ cls: 'hi-words-card-source', text: [source.type === 'ai' ? 'AI' : dictText('dictionarySource'), source.name, source.version, source.license].filter(Boolean).join(' · ') });
}

export function renderHiWordsFrequency(root: HTMLElement, card: Pick<HiWordsWordCard, 'data'>): void {
    const frequency = card.data.frequency;
    if (!frequency) return;
    const section = createSection(root, dictText('frequency'), 'hi-words-card-frequency');
    const level = frequency.level ?? (frequency.source === 'ecdict.frq' && frequency.rank !== undefined ? frequencyLevel(frequency.rank) : undefined);
    const label = level === undefined ? (frequency.rank !== undefined || frequency.zipf !== undefined ? dictText('frequency') : dictText('unknown')) : `${dictText('frequency')} ${level}/5`;
    const description = [label, frequency.rank === undefined ? '' : `#${frequency.rank}`, frequency.source].filter(Boolean).join(' · ');
    const row = section.createDiv({ cls: 'hi-words-frequency-row', attr: { title: description } });
    if (level === undefined && (frequency.rank !== undefined || frequency.zipf !== undefined)) {
        if (frequency.rank !== undefined) row.createSpan({ text: `#${frequency.rank}`, cls: 'hi-words-frequency-rank' });
        if (frequency.zipf !== undefined) row.createSpan({ text: `Zipf ${frequency.zipf}`, cls: 'hi-words-frequency-rank' });
        return;
    }
    const meter = row.createSpan({ cls: 'hi-words-frequency-meter', attr: { role: 'img', 'aria-label': description } });
    for (let index = 1; index <= 5; index++) meter.createSpan({
        cls: `hi-words-frequency-segment${level !== undefined && index <= level ? ' is-filled' : ''}`,
        attr: { 'aria-hidden': 'true' },
    });
    row.createSpan({ text: level === undefined ? dictText('unknown') : `${level}/5`, cls: 'hi-words-frequency-value' });
    if (frequency.rank !== undefined) row.createSpan({ text: `#${frequency.rank}`, cls: 'hi-words-frequency-rank' });
    if (frequency.zipf !== undefined) row.createSpan({ text: `Zipf ${frequency.zipf}`, cls: 'hi-words-frequency-rank' });
}

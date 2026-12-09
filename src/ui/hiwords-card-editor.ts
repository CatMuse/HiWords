import { renderLexicalEditor } from "./lexical-editor";
import type { LexicalFieldPolicy } from "../lexical/field-catalog";
import { wordEditorModules } from '../editor/word-editor-layout';
import { frequencyLevel, readingFrequency } from './word-card-metadata';
import { dictText } from '../dictionary/text';
import { renderHiWordsSources, renderHiWordsFrequency } from './hiwords-card-sections';
import { FORM_TYPES, PartOfSpeech } from '../lexical/types';
import { setIcon } from 'obsidian';
import { createEmptyMeaning, createStableId, normalizeLearningItemType } from '../editor/hiwords-document';
import type {
    HiWordsCard, HiWordsCardKind, HiWordsFieldDefinition, HiWordsFieldValue,
    HiWordsConceptCard,
    HiWordsCustomCard,
    HiWordsConceptExample,
    HiWordsCardReference,
    HiWordsWordCard,
    HiWordsCustomSection,
    HiWordsDerivedWord,
    HiWordsForm,
    HiWordsImage,
    HiWordsPack,
    HiWordsPersonCard,
    HiWordsPersonRelation,
    HiWordsPersonWork,
    HiWordsTimelineEntry,
    HiWordsAchievement,
    HiWordsPhrase,
    HiWordsRelation,
    HiWordsExample,
} from '../schema/hiwords';
import {
    HIWORDS_PARTS_OF_SPEECH,
    isConceptCard,
    isCustomCard,
    isPersonCard,
    isWordCard,
} from '../schema/hiwords';
import { cardTypeRegistry } from '../knowledge';

export type HiWordsEditorModule =
    | 'pronunciation' | 'related' | 'personal' | 'classification' | 'frequency' | 'sources' | 'word' | 'meanings' | 'examples' | 'forms' | 'derivedWords' | 'morphology'
    | 'phrases' | 'usage' | 'relations' | 'memory' | 'identity' | 'biography'
    | 'timeline' | 'achievements' | 'works' | 'personRelations' | 'definition'
    | 'principles' | 'examples' | 'misconceptions' | 'prerequisites'
    | 'relatedConcepts' | 'note' | 'images' | 'custom' | `field:${string}`;

export interface HiWordsEditorModuleMeta { id: HiWordsEditorModule; title: string; description: string; }

export interface CardEditorCallbacks {
    onChange: () => void;
    onWordChange: () => void;
    onStructureChange: () => void;
    onDelete: () => void;
}

export function getHiWordsEditorModules(kind: HiWordsCardKind, fields: HiWordsFieldDefinition[] = [], policy: LexicalFieldPolicy = {}): HiWordsEditorModuleMeta[] {
    if (kind === 'language.word') return [...wordEditorModules(policy), ...fields.map(field => ({ id: `field:${field.id}` as HiWordsEditorModule, title: field.label, description: field.description || '' }))];
    const builtIn = cardTypeRegistry.get(kind).editorModules
        .map(module => ({ id: module.id as HiWordsEditorModule, title: module.label, description: module.description }));
    const dynamic = fields.map(field => ({
        id: `field:${field.id}` as HiWordsEditorModule,
        title: field.label,
        description: field.description || `Custom ${field.type} field`,
    }));
    const commonIndex = builtIn.findIndex(module => module.id === 'note' || module.id === 'images' || module.id === 'custom');
    builtIn.splice(commonIndex < 0 ? builtIn.length : commonIndex, 0, ...dynamic);
    return builtIn;
}

export function renderHiWordsCardEditor(
    container: HTMLElement,
    pack: HiWordsPack,
    card: HiWordsCard,
    callbacks: CardEditorCallbacks,
    module: HiWordsEditorModule = 'meanings'
): void {
    container.empty();
    container.addClass('hi-words-file-card-editor');

    if (module.startsWith('field:')) {
        const field = pack.fields?.find(item => `field:${item.id}` === module);
        if (field) renderDynamicFieldEditor(container, card, field, callbacks);
        return;
    }

    if (isCustomCard(card, pack.cardKind)) {
        renderCustomCardEditor(container, card, callbacks, module);
        return;
    }

    if (isPersonCard(card, pack.cardKind)) {
        renderPersonCardEditor(container, card, callbacks, module);
        return;
    }
    if (isConceptCard(card, pack.cardKind)) {
        renderConceptCardEditor(container, card, callbacks, module);
        return;
    }
    if (!isWordCard(card, pack.cardKind)) return;

    if (module === 'images') renderImages(container, card, callbacks);
    else renderLexicalEditor(container, pack, card, callbacks, module);
}

function renderCustomCardEditor(container: HTMLElement, card: HiWordsCustomCard, callbacks: CardEditorCallbacks, module: HiWordsEditorModule): void {
    if (module === 'identity') {
        const section = createSection(container, 'Basic');
        const grid = section.createDiv({ cls: 'hi-words-file-form-grid' });
        textField(grid, 'Title', card.title, value => { card.title = value; callbacks.onWordChange(); }, '', 'Enter a title.');
        textField(grid, 'Aliases', (card.aliases || []).join(', '), value => { card.aliases = splitCommaValues(value); callbacks.onChange(); });
        textField(grid, 'Tags', (card.tags || []).join(', '), value => { card.tags = splitCommaValues(value); callbacks.onChange(); });
        return;
    }
    if (module === 'note') renderNote(container, card, callbacks);
    if (module === 'images') renderImages(container, card, callbacks);
    if (module === 'custom') renderCustomContent(container, card, callbacks);
}

function renderDynamicFieldEditor(
    container: HTMLElement,
    card: HiWordsCard,
    field: HiWordsFieldDefinition,
    callbacks: CardEditorCallbacks
): void {
    const value = card.fieldValues?.[field.id];
    const requiredMessage = field.required ? `Add a value for ${field.label}.` : '';
    const setValue = (next: HiWordsFieldValue | undefined) => {
        card.fieldValues ||= {};
        if (next === undefined || next === '' || (Array.isArray(next) && next.length === 0)) delete card.fieldValues[field.id];
        else card.fieldValues[field.id] = next;
        callbacks.onChange();
    };

    if (field.type === 'image') {
        const images = Array.isArray(value) ? value as HiWordsImage[] : [];
        renderImageCollection(
            container,
            field.label,
            images,
            callbacks,
            () => {
                card.fieldValues ||= {};
                card.fieldValues[field.id] = images;
            },
            field.image?.multiple ? Number.POSITIVE_INFINITY : 1,
        );
        return;
    }

    const section = createSection(container, field.label);
    if (field.description?.trim()) section.createDiv({ cls: 'setting-item-description', text: field.description.trim() });

    if (field.type === 'longText') {
        textareaField(section, 'Value', typeof value === 'string' ? value : '', next => setValue(next), field.placeholder || '', requiredMessage);
        return;
    }
    if (field.type === 'list') {
        stringListField(section, 'Items', Array.isArray(value) ? value as string[] : [], 'Add item', field.placeholder || '', values => setValue(values));
        return;
    }
    if (field.type === 'boolean') {
        const row = section.createEl('label', { cls: 'hi-words-file-field hi-words-file-checkbox-field' });
        const input = row.createEl('input', { type: 'checkbox' });
        input.checked = value === true;
        row.createSpan({ text: 'Enabled' });
        input.onchange = () => setValue(input.checked);
        return;
    }

    const input = textField(
        section,
        'Value',
        typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '',
        next => {
            if (field.type !== 'number') {
                setValue(next);
                return;
            }
            const numberValue = Number(next);
            setValue(next.trim() && Number.isFinite(numberValue) ? numberValue : undefined);
        },
        field.placeholder || '',
        requiredMessage
    );
    if (field.type === 'number') input.type = 'number';
    if (field.type === 'date') input.type = 'date';
    if (field.type === 'url') input.type = 'url';
}

function renderPersonCardEditor(container: HTMLElement, card: HiWordsPersonCard, callbacks: CardEditorCallbacks, module: HiWordsEditorModule): void {
    const data = card.data;
    switch (module) {
        case 'identity': {
            const section = createSection(container, 'Basic');
            const grid = section.createDiv({ cls: 'hi-words-file-form-grid' });
            textField(grid, 'Name', card.title, value => { card.title = value; callbacks.onWordChange(); }, '', 'Enter a name.');
            textField(grid, 'Aliases', (card.aliases || []).join(', '), value => { card.aliases = splitCommaValues(value); callbacks.onChange(); });
            textField(grid, 'Tags', (card.tags || []).join(', '), value => { card.tags = splitCommaValues(value); callbacks.onChange(); });
            textField(grid, 'Nationalities', (data.nationalities || []).join(', '), value => { data.nationalities = splitCommaValues(value); callbacks.onChange(); });
            textField(grid, 'Occupations', (data.occupations || []).join(', '), value => { data.occupations = splitCommaValues(value); callbacks.onChange(); });
            textField(grid, 'Born', data.birthDate || '', value => { data.birthDate = value || undefined; callbacks.onChange(); }, 'YYYY-MM-DD or descriptive date');
            textField(grid, 'Died', data.deathDate || '', value => { data.deathDate = value || undefined; callbacks.onChange(); }, 'YYYY-MM-DD or descriptive date');
            break;
        }
        case 'biography': {
            const section = createSection(container, 'Biography');
            const grid = section.createDiv({ cls: 'hi-words-file-form-grid' });
            textareaField(grid, 'Summary', data.summary, value => { data.summary = value; callbacks.onChange(); }, '', 'Add a short summary.');
            break;
        }
        case 'timeline': {
            const items = data.timeline || [];
            renderCollection(container, 'Timeline', 'Add event', items, callbacks,
            (): HiWordsTimelineEntry => ({ id: createStableId('event'), date: '', title: '' }),
            (row, item) => { textField(row, 'Date', item.date, value => item.date = value); textField(row, 'Title', item.title, value => item.title = value); textareaField(row, 'Description', item.description || '', value => item.description = value); },
            item => joinSummary(item.date, item.title), () => data.timeline = items); break;
        }
        case 'achievements': {
            const items = data.achievements || [];
            renderCollection(container, 'Achievements', 'Add achievement', items, callbacks,
            (): HiWordsAchievement => ({ id: createStableId('achievement'), title: '' }),
            (row, item) => { textField(row, 'Title', item.title, value => item.title = value); textareaField(row, 'Description', item.description || '', value => item.description = value); },
            item => item.title, () => data.achievements = items); break;
        }
        case 'works': {
            const items = data.works || [];
            renderCollection(container, 'Works', 'Add work', items, callbacks,
            (): HiWordsPersonWork => ({ id: createStableId('work'), title: '' }),
            (row, item) => { textField(row, 'Title', item.title, value => item.title = value); textField(row, 'Date', item.date || '', value => item.date = value); textareaField(row, 'Description', item.description || '', value => item.description = value); },
            item => joinSummary(item.title, item.date), () => data.works = items); break;
        }
        case 'personRelations': {
            const items = data.relations || [];
            renderCollection(container, 'Related people', 'Add relation', items, callbacks,
            (): HiWordsPersonRelation => ({ id: createStableId('relation'), type: 'related', target: '' }),
            (row, item) => { textField(row, 'Relationship', item.type, value => item.type = value); textField(row, 'Person', item.target, value => item.target = value); textField(row, 'Note', item.note || '', value => item.note = value); },
            item => joinSummary(item.type, item.target), () => data.relations = items); break;
        }
        case 'note': renderNote(container, card, callbacks); break;
        case 'images': renderImages(container, card, callbacks); break;
        case 'custom': renderCustomContent(container, card, callbacks); break;
    }
}

function renderConceptCardEditor(container: HTMLElement, card: HiWordsConceptCard, callbacks: CardEditorCallbacks, module: HiWordsEditorModule): void {
    const data = card.data;
    switch (module) {
        case 'identity': {
            const section = createSection(container, 'Basic');
            const grid = section.createDiv({ cls: 'hi-words-file-form-grid' });
            textField(grid, 'Concept', card.title, value => { card.title = value; callbacks.onWordChange(); }, '', 'Enter a concept name.');
            textField(grid, 'Domain', data.domain || '', value => { data.domain = value || undefined; callbacks.onChange(); });
            textField(grid, 'Aliases', (card.aliases || []).join(', '), value => { card.aliases = splitCommaValues(value); callbacks.onChange(); });
            textField(grid, 'Tags', (card.tags || []).join(', '), value => { card.tags = splitCommaValues(value); callbacks.onChange(); });
            break;
        }
        case 'definition': {
            const section = createSection(container, 'Definition');
            const grid = section.createDiv({ cls: 'hi-words-file-form-grid' });
            textareaField(grid, 'Definition', data.definition, value => { data.definition = value; callbacks.onChange(); }, '', 'Add a concise definition.');
            textareaField(grid, 'Explanation', data.explanation || '', value => { data.explanation = value || undefined; callbacks.onChange(); });
            break;
        }
        case 'principles': stringListField(container, 'Principles', data.principles || [], 'Add principle', 'Core idea', values => { data.principles = values; callbacks.onChange(); }); break;
        case 'misconceptions': stringListField(container, 'Misconceptions', data.misconceptions || [], 'Add misconception', 'Common misunderstanding', values => { data.misconceptions = values; callbacks.onChange(); }); break;
        case 'examples': {
            const items = data.examples || [];
            renderCollection(container, 'Examples', 'Add example', items, callbacks,
            (): HiWordsConceptExample => ({ id: createStableId('example'), content: '' }),
            (row, item) => { textField(row, 'Title', item.title || '', value => item.title = value); textareaField(row, 'Content', item.content, value => item.content = value); },
            item => joinSummary(item.title, item.content), () => data.examples = items); break;
        }
        case 'prerequisites': renderConceptReferences(container, 'Prerequisites', data.prerequisites || [], callbacks, values => data.prerequisites = values); break;
        case 'relatedConcepts': renderConceptReferences(container, 'Related concepts', data.relatedConcepts || [], callbacks, values => data.relatedConcepts = values); break;
        case 'note': renderNote(container, card, callbacks); break;
        case 'images': renderImages(container, card, callbacks); break;
        case 'custom': renderCustomContent(container, card, callbacks); break;
    }
}

function renderConceptReferences(container: HTMLElement, title: string, items: HiWordsCardReference[], callbacks: CardEditorCallbacks, assign: (items: HiWordsCardReference[]) => void): void {
    renderCollection(container, title, `Add ${title.toLowerCase().replace(/s$/, '')}`, items, callbacks,
        (): HiWordsCardReference => ({ id: createStableId('reference'), target: '' }),
        (row, item) => { textField(row, 'Concept', item.target, value => item.target = value); textField(row, 'Note', item.note || '', value => item.note = value); },
        item => joinSummary(item.target, item.note), () => assign(items));
}

function renderNote(container: HTMLElement, card: HiWordsCard, callbacks: CardEditorCallbacks): void {
    const section = createSection(container, dictText('personalNote'));
    textareaField(
        section,
        'Note',
        card.note?.text || '',
        value => {
            card.note = value
                ? { text: value }
                : undefined;
            callbacks.onChange();
        },
        'Write your own understanding, memory cue, or mistake note…'
    );
}

function renderImages(container: HTMLElement, card: HiWordsCard, callbacks: CardEditorCallbacks): void {
    const items = card.images || [];
    renderImageCollection(container, 'Images', items, callbacks, () => card.images = items);
}

function renderImageCollection(
    container: HTMLElement,
    title: string,
    items: HiWordsImage[],
    callbacks: CardEditorCallbacks,
    ensureItems: () => void,
    maxItems = Number.POSITIVE_INFINITY,
): void {
    renderCollection(container, title, 'Add image', items, callbacks, (): HiWordsImage => ({ path: '' }), (row, item) => {
        textField(row, 'Vault path', item.path, value => item.path = value);
        textField(row, 'Alternative text', item.alt || '', value => item.alt = value);
        textField(row, 'Caption', item.caption || '', value => item.caption = value);
        textField(row, 'Source', item.source || '', value => item.source = value, 'Optional source or attribution');
    }, item => joinSummary(item.caption || item.alt, item.path), ensureItems, maxItems);
}

function renderCustomContent(container: HTMLElement, card: HiWordsCard, callbacks: CardEditorCallbacks): void {
    const items = card.customSections || [];
    const section = renderCollection(container, 'Custom content', 'Add custom section', items, callbacks,
        (): HiWordsCustomSection => ({ id: createStableId('custom'), title: '', content: '' }),
        (fields, item) => {
            fields.addClass('hi-words-file-custom-section-fields');
            textField(fields, 'Title', item.title, value => item.title = value, 'Section title');
            textareaField(fields, 'Content', item.content, value => item.content = value, 'Write custom content…');
        },
        item => joinSummary(item.title, item.content),
        () => card.customSections = items,
    );
    section.querySelectorAll<HTMLElement>('.hi-words-file-collection-item').forEach((row, index) => {
        const item = items[index];
        const header = row.querySelector<HTMLElement>('.hi-words-file-collection-header');
        if (!item || !header) return;
        row.dataset.customSectionId = item.id;
        const grip = header.createSpan({ cls: 'hi-words-file-custom-drag-handle', attr: { draggable: 'true', 'aria-label': 'Reorder custom section' } });
        setIcon(grip, 'grip-vertical');
        header.prepend(grip);
        grip.ondragstart = event => {
            event.dataTransfer?.setData('text/hiwords-custom-section', item.id);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
            row.addClass('is-dragging');
        };
        grip.ondragend = () => row.removeClass('is-dragging');
        row.ondragover = event => {
            event.preventDefault();
            row.addClass('is-drop-target');
        };
        row.ondragleave = () => row.removeClass('is-drop-target');
        row.ondrop = event => {
            event.preventDefault();
            row.removeClass('is-drop-target');
            const sourceId = event.dataTransfer?.getData('text/hiwords-custom-section');
            const sourceIndex = items.findIndex(candidate => candidate.id === sourceId);
            const targetIndex = items.findIndex(candidate => candidate.id === item.id);
            if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
            const [moved] = items.splice(sourceIndex, 1);
            const insertionIndex = items.findIndex(candidate => candidate.id === item.id);
            if (moved) items.splice(Math.max(0, insertionIndex), 0, moved);
            callbacks.onStructureChange();
        };
    });
}

export function renderAddCustomContentControl(
    container: HTMLElement,
    card: HiWordsCard,
    callbacks: CardEditorCallbacks,
): void {
    const trigger = container.createEl('button', {
        cls: 'hi-words-file-add-custom-trigger',
        attr: { type: 'button' },
    });
    setIcon(trigger.createSpan({ cls: 'hi-words-file-add-custom-icon' }), 'plus');
    trigger.createSpan({ text: 'Add custom section' });

    trigger.onclick = () => {
        if (!card.customSections) card.customSections = [];
        card.customSections.push({ id: createStableId('custom'), title: '', content: '' });
        callbacks.onStructureChange();
    };
}

function renderCollection<T>(container: HTMLElement, title: string, addLabel: string, items: T[], callbacks: CardEditorCallbacks, createItem: () => T, renderFields: (container: HTMLElement, item: T) => void, getSummary: (item: T) => string, ensureItems?: () => void, maxItems = Number.POSITIVE_INFINITY): HTMLElement {
    const addItem = () => {
        if (items.length >= maxItems) return;
        ensureItems?.();
        items.push(createItem());
        callbacks.onStructureChange();
    };
    const section = createSection(container, title, items.length < maxItems ? addLabel : undefined, items.length < maxItems ? addItem : undefined);
    if (items.length === 0) {
        section.querySelector('.hi-words-file-editor-section-header .hi-words-file-text-button')?.remove();
        const emptyAction = section.createEl('button', {
            cls: 'hi-words-file-empty-state',
            attr: { type: 'button' },
        });
        setIcon(emptyAction.createSpan(), 'plus');
        emptyAction.createSpan({ text: addLabel });
        emptyAction.onclick = addItem;
    }
    items.forEach((item, index) => {
        const row = section.createDiv({ cls: 'hi-words-file-edit-item hi-words-file-collection-item' });
        const header = row.createDiv({ cls: 'hi-words-file-edit-item-header hi-words-file-collection-header' });
        const toggle = header.createDiv({
            cls: 'hi-words-file-collection-toggle',
            attr: { role: 'button', tabindex: '0', 'aria-expanded': String(!getSummary(item)), 'aria-label': `Edit ${title.toLowerCase()} item ${index + 1}` },
        });
        setIcon(toggle.createSpan({ cls: 'hi-words-file-sense-chevron' }), 'chevron-down');
        const summary = toggle.createSpan({ cls: 'hi-words-file-collection-summary' });
        const updateSummary = () => summary.setText(getSummary(item) || `New ${title.toLowerCase()} item`);
        updateSummary();
        const remove = iconButton(header, 'x', `Delete ${title.toLowerCase()} item`);
        const fields = row.createDiv({ cls: 'hi-words-file-form-grid hi-words-file-collection-fields' });
        renderFields(fields, item);
        const startsCollapsed = Boolean(getSummary(item));
        row.toggleClass('is-collapsed', startsCollapsed);
        fields.hidden = startsCollapsed;
        const toggleItem = () => {
            const collapsed = row.hasClass('is-collapsed');
            row.toggleClass('is-collapsed', !collapsed);
            fields.hidden = !collapsed;
            toggle.setAttribute('aria-expanded', String(collapsed));
            if (collapsed) fields.querySelector<HTMLElement>('input, textarea, select')?.focus();
        };
        toggle.onclick = toggleItem;
        toggle.onkeydown = event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            toggleItem();
        };
        fields.querySelectorAll('input, textarea, select').forEach(control => {
            control.addEventListener('input', () => { updateSummary(); callbacks.onChange(); });
            control.addEventListener('change', () => { updateSummary(); callbacks.onChange(); });
        });
        remove.onclick = () => { items.splice(index, 1); callbacks.onStructureChange(); };
    });
    return section;
}

function stringListField(container: HTMLElement, label: string, initialValues: string[], addLabel: string, placeholder: string, onChange: (values: string[]) => void): void {
    const field = container.createDiv({ cls: 'hi-words-file-list-field' });
    const header = field.createDiv({ cls: 'hi-words-file-nested-header' });
    header.createEl('strong', { text: label });
    const add = textButton(header, addLabel);
    const values = [...initialValues];
    const rows = field.createDiv({ cls: 'hi-words-file-list-field-rows' });
    const renderRows = () => {
        rows.empty();
        if (!values.length) rows.createDiv({ cls: 'hi-words-file-list-field-empty', text: `No ${label.toLowerCase()} yet.` });
        values.forEach((value, index) => {
            const row = rows.createDiv({ cls: 'hi-words-file-list-field-row' });
            const input = row.createEl('input', { type: 'text', value, placeholder, attr: { 'aria-label': `${label} ${index + 1}` } });
            input.oninput = () => { values[index] = input.value; onChange(values.filter(item => item.trim())); };
            const remove = iconButton(row, 'x', `Delete ${label.toLowerCase()} ${index + 1}`);
            remove.onclick = () => { values.splice(index, 1); onChange(values.filter(item => item.trim())); renderRows(); };
        });
    };
    add.onclick = () => {
        values.push('');
        renderRows();
        rows.querySelectorAll<HTMLInputElement>('input')[values.length - 1]?.focus();
    };
    renderRows();
}

function createSection(container: HTMLElement, title: string, actionLabel?: string, onAction?: () => void): HTMLElement {
    const section = container.createDiv({ cls: 'hi-words-file-editor-section' });
    const header = section.createDiv({ cls: 'hi-words-file-editor-section-header' });
    header.createEl('h3', { text: title });
    if (actionLabel && onAction) {
        const action = textButton(header, actionLabel);
        action.onclick = onAction;
    }
    return section;
}

function textField(container: HTMLElement, label: string, value: string, onInput: (value: string) => void, placeholder = '', requiredMessage = ''): HTMLInputElement {
    const field = container.createEl('label', { cls: 'hi-words-file-field' });
    field.createSpan({ text: label });
    const input = field.createEl('input', { type: 'text', value, placeholder });
    input.oninput = () => onInput(input.value);
    if (requiredMessage) attachRequiredValidation(field, input, requiredMessage);
    return input;
}

function translationField(container: HTMLElement, value: string, onInput: (value: string) => void, requiredMessage = ''): HTMLInputElement {
    const input = textField(container, 'Translation', value, onInput, '', requiredMessage);
    input.addClass('hi-words-file-translation-input');
    return input;
}

function textareaField(container: HTMLElement, label: string, value: string, onInput: (value: string) => void, placeholder = '', requiredMessage = ''): HTMLTextAreaElement {
    const field = container.createEl('label', { cls: 'hi-words-file-field hi-words-file-field-wide' });
    field.createSpan({ text: label });
    const textarea = field.createEl('textarea', { placeholder });
    textarea.value = value;
    textarea.oninput = () => onInput(textarea.value);
    if (requiredMessage) attachRequiredValidation(field, textarea, requiredMessage);
    return textarea;
}

function attachRequiredValidation(field: HTMLElement, control: HTMLInputElement | HTMLTextAreaElement, message: string): void {
    const hint = field.createDiv({ cls: 'hi-words-file-field-message', text: message });
    const update = () => {
        const invalid = !control.value.trim();
        field.toggleClass('has-error', invalid);
        hint.toggleClass('is-visible', invalid);
        control.setAttribute('aria-invalid', String(invalid));
    };
    control.addEventListener('blur', update);
    control.addEventListener('input', () => {
        if (field.hasClass('has-error')) update();
    });
}

function selectField(container: HTMLElement, label: string, value: string, options: string[], onChange: (value: string) => void): HTMLSelectElement {
    const field = container.createEl('label', { cls: 'hi-words-file-field' });
    field.createSpan({ text: label });
    const select = field.createEl('select');
    for (const optionValue of options) {
        const option = select.createEl('option', { text: optionValue, value: optionValue });
        option.selected = optionValue === value;
    }
    select.onchange = () => onChange(select.value);
    return select;
}

function iconButton(container: HTMLElement, icon: string, label: string): HTMLButtonElement {
    const button = container.createEl('button', { cls: 'hi-words-file-icon-button clickable-icon', attr: { type: 'button', 'aria-label': label } });
    setIcon(button, icon);
    return button;
}

function textButton(container: HTMLElement, text: string): HTMLButtonElement {
    return container.createEl('button', { text, cls: 'hi-words-file-text-button', attr: { type: 'button' } });
}

function splitCommaValues(value: string): string[] { return value.split(',').map(item => item.trim()).filter(Boolean); }
function joinSummary(...parts: Array<string | undefined>): string {
    return parts.map(part => part?.trim()).filter(Boolean).join('  ·  ');
}
function humanize(value: string): string { return value.replace(/[-_]+/g, ' ').replace(/\b\w/g, character => character.toUpperCase()); }

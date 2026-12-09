import { setIcon } from 'obsidian';
import { editorText as tr } from '../../editor/word-editor-layout';
import type { CardEditorCallbacks } from '../hiwords-card-editor';

export const splitValues = (value: string): string[] => value.split(/[,，\n]/).map(x => x.trim()).filter(Boolean);
export function section(root: HTMLElement, title: string, help?: string): HTMLElement {
    const body = root.createDiv({ cls: 'hi-words-lexical-section' });
    body.createEl('h3', { text: title });
    if (help) body.createEl('p', { cls: 'hi-words-lexical-help', text: help });
    return body;
}
export const grid = (root: HTMLElement) => root.createDiv({ cls: 'hi-words-file-form-grid hi-words-lexical-grid' });
export function field(root: HTMLElement, label: string, value: string, change: (value: string) => void,
    options: { multiline?: boolean; placeholder?: string; readonly?: boolean; validate?: (value: string) => string | undefined } = {}) {
    const labelEl = root.createEl('label', { cls: 'hi-words-file-field hi-words-lexical-field' });
    labelEl.createSpan({ text: label });
    const input = options.multiline ? labelEl.createEl('textarea') : labelEl.createEl('input', { type: 'text' });
    input.value = value;
    input.placeholder = options.placeholder || '';
    input.readOnly = !!options.readonly;
    if (options.multiline) (input as HTMLTextAreaElement).rows = 3;
    const error = options.validate ? labelEl.createSpan({ cls: 'hi-words-lexical-error', attr: { role: 'status' } }) : undefined;
    input.oninput = () => {
        const message = options.validate?.(input.value);
        if (error) { error.textContent = message || ''; input.setAttribute('aria-invalid', String(!!message)); }
        if (!message && !options.readonly) change(input.value);
    };
    return input;
}
export function select(root: HTMLElement, label: string, value: string, items: readonly (string | readonly [string, string])[], change: (value: string) => void) {
    const labelEl = root.createEl('label', { cls: 'hi-words-file-field hi-words-lexical-field' });
    labelEl.createSpan({ text: label });
    const input = labelEl.createEl('select');
    for (const item of items) {
        const [id, text] = typeof item === 'string' ? [item, item || '—'] : item;
        input.createEl('option', { value: id, text });
    }
    input.value = value;
    input.onchange = () => change(input.value);
    return input;
}
export function check(root: HTMLElement, label: string, value: boolean, change: (value: boolean) => void) {
    const row = root.createEl('label', { cls: 'hi-words-lexical-check' });
    const input = row.createEl('input', { type: 'checkbox' }); input.checked = value;
    row.createSpan({ text: label }); input.onchange = () => change(input.checked);
    return input;
}
export function multi(root: HTMLElement, label: string, values: string[], options: readonly (string | readonly [string, string])[], change: (value: string[]) => void) {
    const disclosure = root.createEl('details', { cls: 'hi-words-lexical-details hi-words-lexical-multi' });
    const heading = disclosure.createEl('summary');
    const group = disclosure.createEl('fieldset', { cls: 'hi-words-lexical-options' });
    group.createEl('legend', { text: label });
    const selected = new Set(values);
    const describe = () => {
        const labels = options.filter(option => selected.has(typeof option === 'string' ? option : option[0]))
            .map(option => typeof option === 'string' ? option : option[1]);
        heading.textContent = `${label} · ${labels.join(' / ') || tr('Select', '选择')}`;
    };
    describe();
    for (const option of options) {
        const [id, text] = typeof option === 'string' ? [option, option] : option;
        check(group, text, selected.has(id), enabled => {
            if (enabled) selected.add(id); else selected.delete(id);
            describe();
            change([...selected]);
        });
    }
}
export function list(root: HTMLElement, label: string, values: string[] | undefined, change: (values: string[] | undefined) => void) {
    field(root, label, (values || []).join('\n'), text => {
        const items = text.split('\n').map(s => s.trim()).filter(Boolean);
        change(items.length ? items : undefined);
    }, { multiline: true, placeholder: tr('One item per line', '每行一项') });
}
export function numberField(root: HTMLElement, label: string, value: number | undefined, change: (value: number | undefined) => void,
    min = 0, max = Number.POSITIVE_INFINITY, integer = false) {
    const input = field(root, label, value?.toString() || '', text => change(text.trim() ? Number(text) : undefined), {
        validate: text => !text.trim() || (Number.isFinite(Number(text)) && Number(text) >= min && Number(text) <= max && (!integer || Number.isInteger(Number(text))))
            ? undefined : tr('Enter a valid number in the allowed range.', '请输入范围内的有效数字。'),
    }) as HTMLInputElement;
    input.type = 'number'; input.min = String(min); if (Number.isFinite(max)) input.max = String(max); input.step = integer ? '1' : 'any';
}
export function collection<T>(root: HTMLElement, title: string, items: T[] | undefined, assign: (items: T[]) => void,
    create: () => T, render: (root: HTMLElement, item: T, commit: () => void) => void,
    callbacks: CardEditorCallbacks, summary: (item: T) => string, onEdit?: (item: T) => void) {
    const values = items || [];
    const body = section(root, title);
    const add = body.createEl('button', { text: tr('Add', '添加'), cls: 'hi-words-file-text-button' });
    add.onclick = () => { const item = create(); values.push(item); assign(values); callbacks.onStructureChange(); };
    if (!values.length) body.createEl('p', { text: tr('No entries yet.', '暂无内容。'), cls: 'hi-words-lexical-help' });
    values.forEach((item, index) => {
        const card = body.createEl('details', { cls: 'hi-words-lexical-item' });
        card.open = index === 0 || !summary(item).trim();
        const heading = card.createEl('summary', { text: `${index + 1}. ${summary(item) || tr('New entry', '新内容')}` });
        const content = card.createDiv({ cls: 'hi-words-lexical-item-body' });
        const commit = () => { onEdit?.(item); heading.textContent = `${index + 1}. ${summary(item) || tr('New entry', '新内容')}`; callbacks.onChange(); };
        render(content, item, commit);
        const remove = content.createEl('button', { text: tr('Remove entry', '删除此项'), cls: 'hi-words-lexical-remove' });
        setIcon(remove.createSpan(), 'trash-2');
        remove.onclick = () => { values.splice(index, 1); assign(values); callbacks.onStructureChange(); };
    });
    return body;
}

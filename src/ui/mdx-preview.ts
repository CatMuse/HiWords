import { mdxLexical } from '../dictionary/mdx-lexical';
import { meaningLabel } from '../lexical/types';
import type { MdxArticle } from '../dictionary/mdx-reader';
import type { MdxResult } from '../dictionary/mdx-service';
import { dictText } from '../dictionary/text';

export interface MdxPreview {
    word: string; phonetic: string; accent: string; meanings: { pos: string; text: string }[];
    definition: string; formItems: { word: string; label: string }[]; frequency?: number;
    baseForms: { word: string; label: string }[];
}
const compact = (text: string | null | undefined) => (text || '').replace(/\s+/g, ' ').trim();

/** Extract a passive local summary; never ask AI to summarize dictionary content. */
export function mdxPreview(doc: Document, article: MdxArticle, accent: 'uk' | 'us' = 'us'): MdxPreview {
    const template = doc.createElement('template'); template.innerHTML = article.html;
    const root = template.content;
    root.querySelectorAll('script,style,iframe,object,embed,link,meta,.zt,.od-tc,.od-tbtn').forEach(el => el.remove());
    const meanings: MdxPreview['meanings'] = [];
    root.querySelectorAll('.od-pg').forEach(group => {
        const pos = compact(group.querySelector('.od-pos')?.textContent);
        group.querySelectorAll('.od-zh').forEach(element => {
            const copy = element.cloneNode(true) as HTMLElement;
            copy.querySelectorAll('.od-gram,.od-reg').forEach(el => el.remove());
            const text = compact(copy.textContent);
            if (text) meanings.push({ pos, text });
        });
    });
    const baseForms: MdxPreview['baseForms'] = [];
    root.querySelectorAll('.od-infl li').forEach(item => {
        const href = item.querySelector('a[href^="entry://"]')?.getAttribute('href');
        if (!href) return;
        try {
            const word = decodeURIComponent(href.slice(8)).replace(/#.*$/, '').trim();
            if (word && word !== article.word) baseForms.push({ word, label: compact(item.querySelector('.od-it')?.textContent) });
        } catch { /* Ignore malformed dictionary links. */ }
    });
    if (!meanings.length && !baseForms.length) {
        // Generic MDX fallback uses text paragraphs, not untrusted markup or CSS.
        const candidates = Array.from(root.querySelectorAll('p,dd,li')).map(el => compact(el.textContent)).filter(Boolean);
        const text = candidates.slice(0, 2).join('；') || compact(root.textContent);
        if (text) meanings.push({ pos: '', text: text.slice(0, 240) });
    }
    const phonetics = Array.from(root.querySelectorAll('.od-ipa .od-ip,.od-pipa .od-ip,.od-sipa .od-ip'));
    const phonetic = phonetics.find(el => compact(el.querySelector('.od-ac')?.textContent).toLowerCase() === accent) || phonetics[0];
    const dots = root.querySelector('.od-dots');
    const bar = root.querySelector('.od-bar');
    const forms = new Map<string, Set<string>>();
    let formLabel = '';
    for (const node of Array.from(bar?.children || [])) {
        if (node.tagName === 'B') {
            const word = compact(node.textContent);
            if (!word) continue;
            const labels = forms.get(word) || new Set<string>();
            if (formLabel) labels.add(formLabel);
            forms.set(word, labels);
        } else if (!node.classList.contains('sep')) formLabel = compact(node.textContent);
    }
    const lexical = mdxLexical(doc, article);
    if (lexical) {
        meanings.splice(0, meanings.length, ...lexical.meanings.map(m => ({ pos: meaningLabel(m), text: m.translation || m.definition || '' })));
    }
    return {
        word: article.word, baseForms,
        phonetic: compact(phonetic?.querySelector('.od-ph')?.textContent),
        accent: compact(phonetic?.querySelector('.od-ac')?.textContent),
        meanings: meanings.slice(0, 3), definition: meanings.length ? meanings.map(item => [item.pos, item.text].filter(Boolean).join(' ')).join('\n')
            : baseForms.map(item => `${item.word} (${item.label})`).join('\n'),
        formItems: Array.from(forms, ([word, labels]) => ({ word, label: [...labels].join(' · ') })),
        frequency: dots ? dots.querySelectorAll('.on').length || undefined : undefined,
    };
}

export function renderMdxPreview(container: HTMLElement, result: MdxResult,
    onSelect: (preview: MdxPreview, result: MdxResult) => void, accent: 'uk' | 'us' = 'us', navigate?: (word: string) => void,
    options: { phoneticsContainer?: HTMLElement; onPhonetic?: (element: HTMLElement) => void } = {}): void {
    container.empty();
    let body: HTMLElement;
    const show = (index: number) => {
        body.empty();
        const article = result.articles[index], preview = mdxPreview(container.ownerDocument, article, accent);
        for (const item of preview.baseForms) {
            const row = body.createDiv({ cls: 'hi-words-mdx-preview-base' });
            row.createSpan({ cls: 'hi-words-mdx-preview-pos', text: dictText('baseWord') });
            const link = row.createEl('button', { cls: 'hi-words-mdx-base-link', text: item.word, attr: { type: 'button' } });
            link.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); navigate?.(item.word); });
            if (item.label) row.createSpan({ cls: 'hi-words-mdx-preview-pos', text: item.label });
        }
        const phonetics = options.phoneticsContainer || (preview.phonetic ? body.createDiv({ cls: 'hi-words-mdx-preview-phonetic' }) : undefined);
        if (phonetics) {
            phonetics.textContent = [preview.accent.toUpperCase(), preview.phonetic].filter(Boolean).join(' ');
            phonetics.hidden = !preview.phonetic;
            if (preview.phonetic) options.onPhonetic?.(phonetics);
        }
        const meanings = body.createDiv({ cls: 'hi-words-mdx-preview-meanings' });
        const groups = new Map<string, string[]>();
        for (const item of preview.meanings) {
            const texts = groups.get(item.pos) || [];
            texts.push(item.text);
            groups.set(item.pos, texts);
        }
        for (const [pos, texts] of groups) {
            const row = meanings.createDiv({ cls: 'hi-words-mdx-preview-meaning' });
            if (pos) row.createSpan({ cls: 'hi-words-mdx-preview-pos', text: pos });
            row.createSpan({ text: texts.join('；') });
        }
        if (preview.formItems.length) {
            const forms = body.createDiv({ cls: 'hi-words-mdx-preview-forms' });
            preview.formItems.forEach((item, index) => {
                if (index) forms.createSpan({ text: '·', attr: { 'aria-hidden': 'true' } });
                forms.createSpan({ cls: 'hi-words-mdx-preview-form', text: item.word,
                    attr: item.label ? { 'aria-label': item.label } : {} });
            });
        }
        if (preview.frequency) {
            const marks = body.createDiv({ cls: 'hi-words-mdx-preview-frequency', attr: { role: 'img', 'aria-label': `${dictText('frequency')} ${preview.frequency}/5` } });
            for (let i = 1; i <= 5; i++) marks.createSpan({ cls: i <= preview.frequency ? 'is-filled' : '', attr: { 'aria-hidden': 'true' } });
        }
        onSelect(preview, { ...result, articles: [article] });
    };
    if (result.articles.length > 1) {
        const select = container.createEl('select', { attr: { 'aria-label': dictText('candidates') } });
        result.articles.forEach((article, index) => select.createEl('option', { value: String(index), text: article.label || article.word }));
        select.addEventListener('change', () => show(Number(select.value)));
    }
    body = container.createDiv({ cls: 'hi-words-mdx-preview-body' }); show(0);
}

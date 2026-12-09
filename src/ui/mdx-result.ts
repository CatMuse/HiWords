import { Component } from 'obsidian';
import type { MdxResult } from '../dictionary/mdx-service';
import { dictText } from '../dictionary/text';
import { applyMdxTheme, MDX_THEME_STYLES } from './mdx-theme';
import { prepareMdxLayout } from './mdx-layout';
import type { MdxArticle } from '../dictionary/mdx-reader';

/** Passive HTML only. CSP also prevents CSS and media from making network requests. */
export function mdxDocument(doc: Document, html: string, css: string, dark: boolean): { source: string; text: string } {
    // A template is inert even for resource loading; sanitize before mounting any markup.
    const parsed = doc.implementation.createHTMLDocument('');
    const template = parsed.createElement('template');
    template.innerHTML = html;
    template.content.querySelectorAll('script,iframe,frame,frameset,object,embed,applet,svg,math,base,meta,link,form,template,input:not([type="checkbox"]),button,textarea,select').forEach(el => el.remove());
    template.content.querySelectorAll('*').forEach(el => {
        for (const attr of Array.from(el.attributes)) {
            if (/^on/i.test(attr.name) || ['srcdoc', 'src', 'srcset', 'action', 'formaction', 'target', 'download', 'autofocus', 'contenteditable', 'is', 'ping'].includes(attr.name.toLowerCase())) el.removeAttribute(attr.name);
        }
        if (el.tagName === 'A') {
            const href = el.getAttribute('href') || '';
            el.removeAttribute('href');
            if (/^entry:\/\//i.test(href)) el.setAttribute('data-mdx-entry', href.slice(8));
            else if (href.startsWith('#')) el.setAttribute('data-mdx-anchor', href.slice(1));
            else el.setAttribute('aria-disabled', 'true');
            if (el.hasAttribute('data-mdx-entry') || el.hasAttribute('data-mdx-anchor')) {
                el.setAttribute('tabindex', '0'); el.setAttribute('role', 'link');
            }
        }
    });
    prepareMdxLayout(template.content);
    parsed.body.appendChild(template.content);
    const textRoot = parsed.body.cloneNode(true) as HTMLElement;
    textRoot.querySelectorAll('style,.zt').forEach(el => el.remove());
    textRoot.querySelectorAll('p,div,li,section,aside,blockquote,summary,br').forEach(el => el.appendChild(parsed.createTextNode('\n')));
    const text = (textRoot.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 12000);
    const root = parsed.documentElement;
    root.className = dark ? 'dark theme-dark' : 'theme-light';
    parsed.body.className = `hi-words-mdx-document ${dark ? 'dark theme-dark' : 'theme-light'}`;
    const policy = parsed.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; font-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'";
    parsed.head.prepend(policy);
    const style = parsed.createElement('style');
    style.textContent = `${css}\n${MDX_THEME_STYLES}`;
    parsed.head.appendChild(style);
    applyMdxTheme(doc, parsed);
    return { source: '<!doctype html>' + root.outerHTML, text };
}

export function renderMdxResult(container: HTMLElement, result: MdxResult, owner: Component,
    options: { current: () => boolean; ready: (word: string, definition: string, article?: MdxArticle) => void; navigate: (word: string) => void; reposition: () => void; fill?: boolean; scrollTop?: number }): void {
    const doc = container.ownerDocument;
    // Keep open dictionaries in sync with theme/snippet/font changes, without losing scroll or selection.
    let scheduled: number | undefined;
    const synchronize = () => {
        if (scheduled !== undefined) return;
        scheduled = doc.defaultView!.requestAnimationFrame(() => {
            scheduled = undefined;
            if (!options.current()) return;
            const target = body.querySelector<HTMLIFrameElement>('iframe')?.contentDocument;
            if (target?.body) applyMdxTheme(doc, target);
        });
    };
    const themeObserver = new MutationObserver(synchronize);
    themeObserver.observe(doc.body, { attributes: true, attributeFilter: ['class', 'style'] });
    themeObserver.observe(doc.head, { childList: true, subtree: true, characterData: true, attributes: true });
    owner.register(() => { themeObserver.disconnect(); if (scheduled !== undefined) doc.defaultView!.cancelAnimationFrame(scheduled); });
    const show = (index: number) => {
        body.empty();
        const article = result.articles[index];
        const rendered = mdxDocument(doc, article.html, result.css, doc.body.classList.contains('theme-dark'));
        options.ready(article.word, rendered.text, article);
        const frame = body.createEl('iframe', { cls: options.fill ? 'hi-words-mdx-frame is-detail' : 'hi-words-mdx-frame', attr: { title: result.dictionary || dictText('mdxDictionary'), sandbox: 'allow-same-origin', referrerpolicy: 'no-referrer' } });
        owner.registerDomEvent(frame, 'load', () => {
            if (!options.current() || !frame.isConnected) return;
            const content = frame.contentDocument;
            if (!content) return;
            applyMdxTheme(doc, content);
            const resize = () => {
                if (!options.fill) frame.style.height = `${Math.max(120, Math.min(520, content.documentElement.scrollHeight))}px`;
                options.reposition();
            };
            owner.registerDomEvent(content, 'click', event => {
                const anchor = (event.target as Element)?.closest?.('a');
                if (!anchor) return;
                event.preventDefault();
                if (!options.current()) return;
                const entry = anchor.getAttribute('data-mdx-entry'), id = anchor.getAttribute('data-mdx-anchor');
                if (entry) {
                    try { options.navigate(decodeURIComponent(entry).replace(/#.*$/, '')); } catch { /* malformed dictionary link */ }
                } else if (id) content.getElementById(id)?.scrollIntoView();
            });
            owner.registerDomEvent(content, 'keydown', event => {
                if (event.key === 'Escape') doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
                if (event.key === 'Enter' || event.key === ' ') {
                    const anchor = (event.target as Element)?.closest?.('a[data-mdx-entry],a[data-mdx-anchor]') as HTMLElement | null;
                    if (anchor) { event.preventDefault(); anchor.click(); }
                }
            });
            owner.registerDomEvent(content, 'toggle', resize, true);
            const sizeObserver = new ResizeObserver(resize);
            sizeObserver.observe(content.body);
            owner.register(() => sizeObserver.disconnect());
            resize();
            frame.contentWindow?.scrollTo(0, options.scrollTop || 0);
            container.scrollTop = 0;
        });
        frame.srcdoc = rendered.source;
    };
    if (result.articles.length > 1) {
        const select = container.createEl('select', { attr: { 'aria-label': dictText('candidates') } });
        result.articles.forEach((article, index) => select.createEl('option', { value: String(index), text: article.label || article.word }));
        owner.registerDomEvent(select, 'change', () => show(Number(select.value)));
    }
    const body = container.createDiv({ cls: 'hi-words-mdx-result' });
    show(0);
}

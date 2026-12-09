/** A sandboxed dictionary cannot inherit host CSS. Forward only resolved theme tokens. */
const themeTokens = [
    '--font-text', '--font-interface', '--font-monospace', '--font-text-size',
    '--font-ui-small', '--font-ui-smaller', '--line-height-normal', '--font-semibold',
    '--text-normal', '--text-muted', '--text-faint', '--text-accent', '--text-accent-hover',
    '--text-on-accent', '--text-warning', '--background-primary', '--background-secondary',
    '--background-modifier-border', '--background-modifier-hover', '--background-modifier-form-field',
    '--interactive-normal', '--interactive-hover', '--interactive-accent', '--background-modifier-active-hover',
    '--radius-s', '--radius-m', '--size-2-1', '--size-4-1', '--size-4-2', '--size-4-3', '--size-4-4',
    '--scrollbar-thumb-bg', '--scrollbar-active-thumb-bg',
] as const;

export function applyMdxTheme(host: Document, target: Document): void {
    const computed = host.defaultView!.getComputedStyle(host.body);
    for (const token of themeTokens) {
        const value = computed.getPropertyValue(token).trim();
        if (value) target.documentElement.style.setProperty(token, value);
        else target.documentElement.style.removeProperty(token);
    }
    const dark = host.body.classList.contains('theme-dark');
    target.documentElement.className = dark ? 'dark theme-dark' : 'theme-light';
    target.body.className = `hi-words-mdx-document ${dark ? 'dark theme-dark' : 'theme-light'}`;
    target.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

// Appended after dictionary CSS. Namespaced overrides preserve layout and CSS-only interactions.
// These rules live inside the sandbox document, never in the host Obsidian document.
export const MDX_THEME_STYLES = `
html { background: var(--background-primary); scrollbar-color: var(--scrollbar-thumb-bg) transparent; }
body.hi-words-mdx-document {
    --mdx-reading-size: calc(var(--font-text-size) * .9375);
    margin: 0; padding: 0; background: var(--background-primary); color: var(--text-normal);
    font: var(--mdx-reading-size)/1.6 var(--font-text); overflow-wrap: anywhere;
}
body.hi-words-mdx-document *, body.hi-words-mdx-document *::before, body.hi-words-mdx-document *::after { box-sizing: border-box; }
body.hi-words-mdx-document a { color: var(--text-accent); text-decoration: none; }
body.hi-words-mdx-document a[data-mdx-entry], body.hi-words-mdx-document a[data-mdx-anchor] { cursor: pointer; }
body.hi-words-mdx-document a:hover { color: var(--text-accent-hover); text-decoration: underline; }
body.hi-words-mdx-document a[aria-disabled="true"] { color: var(--text-muted); cursor: default; }
body.hi-words-mdx-document :is(a,summary,input):focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: 3px; border-radius: var(--radius-s); }
body.hi-words-mdx-document :is(p,blockquote,ul,ol) { margin-block: var(--size-4-2); }
body.hi-words-mdx-document summary { cursor: pointer; color: var(--text-muted); font-family: var(--font-interface); }
body.hi-words-mdx-document :is(img,audio,video) { display: none; }
body.hi-words-mdx-document ::selection { background: var(--background-modifier-active-hover); }
body.hi-words-mdx-document .od {
    --fg: var(--text-normal); --fg2: var(--text-muted); --fg3: var(--text-faint);
    --bd: var(--background-modifier-border); --bg2: var(--background-secondary); --bg3: var(--background-modifier-hover);
    --ac: var(--text-accent); --ac-bg: var(--background-modifier-hover);
    --pn: var(--text-muted); --pv: var(--text-muted); --pa: var(--text-muted); --pd: var(--text-muted); --po: var(--text-muted);
    --ca: var(--text-muted); --cb: var(--text-muted); --cc: var(--text-muted);
    --warn: var(--text-warning); --warn-bg: var(--background-secondary);
    max-width: none; margin: 0; padding: 0; font: inherit; color: var(--text-normal);
}
body.hi-words-mdx-document .od .od-sec { padding: 0; }
body.hi-words-mdx-document .od .od-hw { font-size: var(--font-text-size); }
body.hi-words-mdx-document .od .hi-words-mdx-primary .od-hw { display: none; }
body.hi-words-mdx-document .od .hi-words-mdx-overview { display: grid; gap: var(--size-4-2); margin-bottom: var(--size-4-4); }
body.hi-words-mdx-document .od .hi-words-mdx-pronunciation { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--size-4-2) var(--size-4-3); }
body.hi-words-mdx-document .od .od-syl { order: 1; color: var(--text-faint); font-size: var(--font-ui-small); }
body.hi-words-mdx-document .od .od-ipa { order: 0; display: flex; flex-wrap: wrap; gap: var(--size-4-3); margin: 0; }
body.hi-words-mdx-document .od :is(.od-ipa,.od-pipa,.od-sipa,.od-ph) { font-family: var(--font-text); font-size: var(--font-ui-small); color: var(--text-muted); }
body.hi-words-mdx-document .od .od-ac { padding: 0; border: 0; background: none; color: var(--text-faint); font: var(--font-ui-smaller)/1.5 var(--font-interface); }
body.hi-words-mdx-document .od .od-meta { margin: 0; gap: var(--size-4-1); }
body.hi-words-mdx-document .od :is(.od-b,.od-b.c-a,.od-b.c-b,.od-b.c-c,.od-b.l-tag,.od-b.warn) {
    font: var(--font-ui-smaller)/1.5 var(--font-interface); font-weight: normal;
    color: var(--text-muted); border: 0; background: var(--background-secondary);
    border-radius: var(--radius-s); padding: 1px 6px;
}
body.hi-words-mdx-document .od .od-d { width: 4px; height: 4px; }
body.hi-words-mdx-document .od .od-d.on { background: var(--interactive-accent); }
body.hi-words-mdx-document .od .od-bar {
    padding: var(--size-4-2) 0; margin-block: var(--size-4-2); border: 0; border-radius: 0;
    background: transparent; color: var(--text-muted); font-size: var(--font-ui-small);
}
body.hi-words-mdx-document .od .od-pg { margin-top: var(--size-4-4); }
body.hi-words-mdx-document .od .hi-words-mdx-overview + .od-pg { margin-top: 0; }
body.hi-words-mdx-document .od .od-phdr { gap: var(--size-4-2); margin: 0 0 var(--size-4-1); }
body.hi-words-mdx-document .od :is(.od-pos,.od-pos.p-n,.od-pos.p-v,.od-pos.p-a,.od-pos.p-d,.od-pos.p-o) {
    padding: 0; border-radius: 0; background: transparent; color: var(--text-muted);
    font: var(--font-ui-small)/1.5 var(--font-interface); font-style: italic; letter-spacing: normal;
}
body.hi-words-mdx-document .od .od-pline { display: none; }
body.hi-words-mdx-document .od .od-sl { list-style: none; padding: 0; margin: 0; }
body.hi-words-mdx-document .od .od-s { gap: var(--size-4-2); }
body.hi-words-mdx-document .od .od-s + .od-s { margin-top: var(--size-4-4); padding-top: var(--size-4-3); border-top: 1px solid var(--background-modifier-border); }
body.hi-words-mdx-document .od .od-sn { width: 14px; background: transparent; color: var(--text-faint); font: var(--font-ui-small)/1.6 var(--font-interface); }
body.hi-words-mdx-document .od .hi-words-mdx-single-sense .od-sn { display: none; }
body.hi-words-mdx-document .od .od-zh { font-size: var(--font-text-size); font-weight: var(--font-semibold); line-height: 1.5; }
body.hi-words-mdx-document .od .od-en { margin-top: var(--size-2-1); font-size: var(--font-ui-small); color: var(--text-muted); line-height: 1.6; }
body.hi-words-mdx-document .od :is(.od-gram,.od-reg,.od-reg.rg-w,.od-pat) {
    font: var(--font-ui-smaller)/1.5 var(--font-interface); font-weight: normal;
    color: var(--text-muted); background: transparent; border-radius: 0; padding: 0; margin-inline-end: var(--size-4-2);
}
body.hi-words-mdx-document .od .od-exs { display: grid; gap: var(--size-4-3); margin-top: var(--size-4-2); padding-left: var(--size-4-3); border-left: 2px solid var(--background-modifier-border); }
body.hi-words-mdx-document .od .od-ex { margin: 0; padding: 0; border: 0; background: transparent; border-radius: 0; }
body.hi-words-mdx-document .od .od-exe { color: var(--text-normal); font-size: var(--mdx-reading-size); line-height: 1.6; }
body.hi-words-mdx-document .od :is(.od-exz,.od-note,.od-fz) { margin-top: var(--size-2-1); font-size: var(--font-ui-small); color: var(--text-muted); line-height: 1.6; }
body.hi-words-mdx-document .od .od-rel { gap: var(--size-4-2); margin-top: var(--size-4-3); }
body.hi-words-mdx-document .od .od-rk { padding: 0; background: transparent; color: var(--text-faint); font: var(--font-ui-small)/1.5 var(--font-interface); }
body.hi-words-mdx-document .od :is(.od-chip,a.od-chip) {
    display: inline-block; padding: 0; min-height: 24px; border: 0; border-radius: var(--radius-s);
    background: transparent; color: var(--text-accent); font: var(--font-ui-small)/1.8 var(--font-interface);
}
body.hi-words-mdx-document .od a.od-chip:hover { background: transparent; filter: none; text-decoration: underline; }
body.hi-words-mdx-document .od :is(.od-usage-note,.od-usage-note.tip) {
    padding: var(--size-4-3); margin-block: var(--size-4-4); border: 0; border-radius: var(--radius-s);
    background: var(--background-secondary); color: var(--text-normal); font-size: var(--font-ui-small); line-height: 1.65;
}
body.hi-words-mdx-document .od :is(.od-usage-title,.od-usage-note.tip .od-usage-title) { margin-bottom: var(--size-4-1); color: var(--text-muted); font-size: var(--font-ui-smaller); font-weight: var(--font-semibold); }
body.hi-words-mdx-document .od .od-ext { margin: var(--size-4-3) 0; padding: 0; border: 0; }
body.hi-words-mdx-document .od .od-et { margin-bottom: var(--size-4-1); color: var(--text-faint); font-size: var(--font-ui-small); font-weight: normal; letter-spacing: normal; }
body.hi-words-mdx-document .od .od-chips { gap: var(--size-4-3); }
body.hi-words-mdx-document .od .od-fold { margin-top: var(--size-4-2); border: 0; border-top: 1px solid var(--background-modifier-border); border-radius: 0; background: transparent; }
body.hi-words-mdx-document .od .od-fold summary { padding: var(--size-4-2) 0; font-size: var(--font-ui-small); color: var(--text-muted); font-weight: normal; }
body.hi-words-mdx-document .od .od-fold[open] summary { border: 0; }
body.hi-words-mdx-document .od .od-flist { margin: 0; padding: 0 0 var(--size-4-2); }
body.hi-words-mdx-document .od .od-infl li { border: 0; padding: var(--size-4-2) 0; background: transparent; }

body.hi-words-mdx-document .od .od-s { padding-block: 2px; }
body.hi-words-mdx-document .od .od-exs { padding-left: 12px; border-left: 2px solid var(--background-modifier-border); }
body.hi-words-mdx-document .od .od-exe { line-height: 1.7; }
body.hi-words-mdx-document .od .od-exz { line-height: 1.65; }
body.hi-words-mdx-document .od .od-fold summary { min-height: 38px; }
body.hi-words-mdx-document .od .od-chip { margin-right: 8px; }
body.hi-words-mdx-document .od .od-en { max-width: 70ch; }
@media (prefers-reduced-motion: reduce) { body.hi-words-mdx-document * { scroll-behavior: auto !important; transition: none !important; } }
`;

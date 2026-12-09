import type { App } from 'obsidian';
/** Open only known local or HTTP(S) sources. Position is restored when the host exposes it. */
export async function openReadingSource(app: App, source: string, sentence?: string): Promise<void> {
    if (/^https?:\/\//i.test(source)) { window.open(source, '_blank', 'noopener'); return; }
    if (!source || /^[a-z][a-z\d+.-]*:/i.test(source)) throw Error('This source cannot be opened.');
    await app.workspace.openLinkText(source, '', false);
    if (sentence && !/\.pdf(?:#|$)/i.test(source)) {
        const leaf = app.workspace.getMostRecentLeaf();
        const view = leaf?.view as unknown as { editor?: { getValue(): string; offsetToPos(offset: number): { line: number; ch: number }; setSelection(from: { line: number; ch: number }, to: { line: number; ch: number }): void; scrollIntoView(range: { from: { line: number; ch: number }; to: { line: number; ch: number } }, center?: boolean): void } };
        const editor = view?.editor; const offset = editor?.getValue().indexOf(sentence) ?? -1;
        if (editor && offset >= 0) { const from = editor.offsetToPos(offset), to = editor.offsetToPos(offset + sentence.length); editor.setSelection(from, to); editor.scrollIntoView({ from, to }, true); }
    }
}

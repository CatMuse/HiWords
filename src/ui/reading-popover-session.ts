/** One reading preview per document, including previews still rendering asynchronously. */
const sessions = new WeakMap<Document, { owner: object; kind: 'hover' | 'lookup'; close: () => void }>();
export function claimReadingPopover(doc: Document, owner: object, kind: 'hover' | 'lookup', close: () => void): boolean {
    const previous = sessions.get(doc);
    // An intentional lookup must remain stable while the pointer crosses highlighted text.
    if (kind === 'hover' && previous?.kind === 'lookup' && previous.owner !== owner) return false;
    if (previous && previous.owner !== owner) previous.close();
    // Also clear abandoned DOM from an interrupted/hot-reloaded plugin instance.
    doc.querySelectorAll?.('.hi-words-word-popover').forEach(root => root.remove());
    sessions.set(doc, { owner, kind, close });
    return true;
}
export function releaseReadingPopover(doc: Document | undefined, owner: object): void {
    if (doc && sessions.get(doc)?.owner === owner) sessions.delete(doc);
}
export function closeReadingPopover(doc: Document): void {
    const previous = sessions.get(doc);
    sessions.delete(doc);
    previous?.close();
}

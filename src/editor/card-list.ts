interface ListCard { id: string; title: string; aliases?: string[] }

/** Page a sorted copy so navigating the editor never changes the file's card order. */
export function editorCardPage<T extends ListCard>(
    source: T[], query: string, selectedId: string | null, requestedPage: number,
    revealSelected = false, pageSize = 400,
) {
    const search = query.trim().toLowerCase();
    const matches = source.filter(card => !search || [card.title, ...(card.aliases || [])]
        .some(value => value.toLowerCase().includes(search)))
        .sort((a, b) => a.title.localeCompare(b.title));
    const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
    const selectedIndex = revealSelected ? matches.findIndex(card => card.id === selectedId) : -1;
    const page = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize)
        : Math.max(0, Math.min(requestedPage, pageCount - 1));
    const start = page * pageSize;
    return { cards: matches.slice(start, start + pageSize), total: matches.length, page, pageCount, start };
}

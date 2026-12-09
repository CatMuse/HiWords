/** Shared per-file queue for collector, note and sentence mutations. */
const pending = new Map<string, Promise<unknown>>();
export async function withVocabularyWrite<T>(path: string, action: () => Promise<T>): Promise<T> {
    const previous = pending.get(path) || Promise.resolve();
    const next = previous.catch(() => {}).then(action); pending.set(path, next);
    try { return await next; } finally { if (pending.get(path) === next) pending.delete(path); }
}

/** Paths are vault-relative and cannot reach hidden plugin/configuration directories. */
export function dictionaryPath(value: string): string {
    const path = value.trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (!path || path.startsWith('/') || path.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.')) || /[:\0]/.test(path))
        throw Error('Choose a folder inside this vault, such as Dictionaries');
    return path;
}
export function inDictionaryFolder(path: string, folder: string): boolean {
    try { return dictionaryPath(path).startsWith(dictionaryPath(folder) + '/'); } catch { return false; }
}

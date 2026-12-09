import { Notice, setIcon } from 'obsidian';
import type HiWordsPlugin from '../../main';
import type { LexicalEntry } from '../lexical/types';
import { dictText } from '../dictionary/text';

export function createFavoriteButton(plugin: HiWordsPlugin, entry: LexicalEntry, parent: HTMLElement, current: () => boolean = () => true) {
    if (!plugin.favoritesService) return;
    const button = parent.createEl('button', { cls: 'hi-words-card-action hi-words-favorite-button', attr: { type: 'button', 'aria-label': dictText('favorite') } });
    button.disabled = true; let revision = 0;
    const refresh = async () => {
        const requested = ++revision;
        const saved = await plugin.favoritesService.find(entry);
        if (requested !== revision || !current()) return;
        button.disabled = false; setIcon(button, 'star');
        button.toggleClass('is-saved', !!saved); button.setAttribute('aria-pressed', String(!!saved));
        button.setAttribute('aria-label', dictText(saved ? 'unfavorite' : 'favorite'));
    };
    button.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation(); if (!current()) return;
        button.disabled = true;
        void (async () => {
            if (await plugin.favoritesService.find(entry)) await plugin.favoritesService.remove(entry);
            else await plugin.favoritesService.save(entry);
            await refresh();
        })().catch(error => { button.disabled = false; new Notice(error instanceof Error ? error.message : String(error)); });
    });
    void refresh().catch(error => { button.disabled = false; button.title = String(error); });
    return { button, refresh };
}

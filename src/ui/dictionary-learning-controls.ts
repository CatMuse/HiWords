import { Component } from 'obsidian';
import type HiWordsPlugin from '../../main';
import type { LexicalEntry } from '../lexical/types';
import type { ReadingRecordInput } from '../services/favorites-service';
import { createFavoriteButton } from './favorite-button';

/** Dictionary stars only change bookmarks; saving a word remains an explicit separate action. */
export class DictionaryLearningControls extends Component {
    private control: ReturnType<typeof createFavoriteButton>;
    constructor(private plugin: HiWordsPlugin, entry: LexicalEntry, header: HTMLElement, private options: { current: () => boolean; reading?: ReadingRecordInput }) {
        super(); this.control = createFavoriteButton(plugin, entry, header, options.current);
    }
    onload(): void {
        this.register(() => this.control?.button.remove());
        if (this.plugin.favoritesService.subscribe) this.register(this.plugin.favoritesService.subscribe(() => { void this.control?.refresh(); }));
    }
}

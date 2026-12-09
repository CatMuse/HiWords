import { setIcon } from 'obsidian';
import { dictText } from '../dictionary/text';
import { isWordCard } from '../schema/hiwords';
import type { WordDefinition } from '../utils';
import type { AiDetailContext } from './ai-detail-panel';

interface LearningAIAction {
    definition: WordDefinition;
    text: string;
    context: AiDetailContext;
    open: (text: string, context: AiDetailContext) => void;
    closePreview: () => void;
}

/** Rendering a learned word never sends a request. Only an explicit, current click does. */
export function renderLearningAIAction(actions: HTMLElement, options: LearningAIAction): void {
    const { definition } = options;
    if (definition.card && (!definition.cardKind || !isWordCard(definition.card, definition.cardKind))) return;
    const button = actions.createEl('button', {
        cls: 'hi-words-card-action hi-words-ai-detail-button',
        attr: { type: 'button', 'aria-label': dictText('aiDetailAction'), 'aria-description': dictText('aiContext') },
    });
    setIcon(button, 'sparkles');
    button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (!options.context.isCurrent()) return;
        options.open(options.text, options.context);
        options.closePreview();
    });
}

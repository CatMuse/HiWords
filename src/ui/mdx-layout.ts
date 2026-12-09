/** Presentation adaptation for open-learner-dict. Other MDX layouts remain untouched. */
export function prepareMdxLayout(fragment: DocumentFragment): void {
    for (const dictionary of Array.from(fragment.querySelectorAll<HTMLElement>('.od'))) {
        // Remove the controls and alternate text, rather than leaving a hidden interactive mode.
        dictionary.querySelectorAll('.zt,.od-tbtn,.od-tc').forEach(el => el.remove());
        dictionary.querySelectorAll<HTMLElement>('.zs').forEach(el => el.classList.remove('zs'));
        const sections = Array.from(dictionary.querySelectorAll<HTMLElement>('.od-sec'));
        sections.forEach((section, index) => {
            if (index === 0) section.classList.add('hi-words-mdx-primary');
            const overview = section.ownerDocument.createElement('div');
            overview.className = 'hi-words-mdx-overview';
            const pronunciation = section.ownerDocument.createElement('div');
            pronunciation.className = 'hi-words-mdx-pronunciation';
            const syllables = section.querySelector('.od-syl');
            const ipa = section.querySelector('.od-ipa');
            if (syllables) pronunciation.appendChild(syllables);
            if (ipa) pronunciation.appendChild(ipa);
            if (pronunciation.childNodes.length) overview.appendChild(pronunciation);
            const metadata = section.querySelector('.od-meta');
            if (metadata) overview.appendChild(metadata);
            const header = section.querySelector('.od-hd');
            if (index === 0) header?.remove();
            if (overview.childNodes.length) {
                if (index === 0) section.prepend(overview);
                else header?.after(overview);
            }
            section.querySelectorAll('.od-phdr').forEach(group => {
                const pos = group.querySelector('.od-pos'), label = group.querySelector('.od-pzh');
                if (pos && label) { pos.setAttribute('aria-label', `${pos.textContent} ${label.textContent}`); label.remove(); }
            });
            section.querySelectorAll('.od-sl').forEach(list => {
                if (list.children.length === 1) list.classList.add('hi-words-mdx-single-sense');
            });
            section.querySelectorAll('.od-fold').forEach(fold => fold.removeAttribute('open'));
        });
    }
}

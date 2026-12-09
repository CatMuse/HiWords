import type { MdxArticle } from './mdx-reader';
import type { LexicalEntry } from '../lexical/types';
import { openLearnerEntry } from './open-learner-entry';
const text = (el: Element | null | undefined) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const registerNames: Record<string, string> = { '口语': 'informal', '正式': 'formal', '英': 'uk', '美': 'us', '旧': 'dated', '书面': 'literary', '俚语': 'slang', '冒犯': 'offensive-mild', '忌讳': 'offensive-strong' };
const ipa = (el: Element | null) => {
    const value: Record<string, string> = {};
    el?.querySelectorAll('.od-ip').forEach(chip => { const accent = text(chip.querySelector('.od-ac')).toLowerCase(); if (accent === 'us' || accent === 'uk') value[`ipa_${accent}`] = text(chip.querySelector('.od-ph')).replace(/^\/|\/$/g, ''); });
    return value;
};
/** Passive extraction only; unrecognized MDX remains available through its original detail view. */
export function mdxLexical(doc: Document, article: MdxArticle): LexicalEntry | null {
    const t = doc.createElement('template'); t.innerHTML = article.html;
    const root = t.content; root.querySelectorAll('script,style,.zt,.od-tc,.od-tbtn').forEach(el => el.remove());
    if (root.querySelectorAll('.od-sec[data-id]').length !== 1) return null;
    const section = root.querySelector('.od-sec[data-id]');
    if (!section || section.querySelector('.od-infl')) return null;
    const row: Record<string, any> = { id: section.getAttribute('data-id'), layer: section.getAttribute('data-layer'), word: text(section.querySelector('.od-hw')) || article.word, syllables: text(section.querySelector('.od-syl')) || undefined, ...ipa(section.querySelector('.od-ipa')), senses: [], inflections: {}, relatedPhrases: [] };
    section.querySelectorAll('.od-pg').forEach(group => {
        const pos = text(group.querySelector('.od-pos')), groupIpa = ipa(group.querySelector('.od-pipa'));
        const senses = [...Array.from(group.querySelectorAll('.od-s'))];
        if (!senses.length && group.querySelector('.od-zh')) senses.push(group);
        for (const sense of senses) {
            const zh = sense.querySelector('.od-zh')?.cloneNode(true) as Element | undefined;
            zh?.querySelectorAll('.od-gram,.od-reg').forEach(el => el.remove());
            row.senses.push({ pos, zh: text(zh), en_short: text(sense.querySelector('.od-en')) || undefined, grammar_tag: text(sense.querySelector('.od-gram')).replace(/^\[|\]$/g, '') || undefined,
                register: Array.from(sense.querySelectorAll('.od-reg')).map(el => { const label = text(el); return registerNames[label] || `domain:${label}`; }), ...groupIpa, ...ipa(sense.querySelector('.od-sipa')),
                patterns: Array.from(sense.querySelectorAll('.od-pat')).map(text),
                examples: Array.from(sense.querySelectorAll('.od-ex')).map(e => ({ en: text(e.querySelector('.od-exe')), zh: text(e.querySelector('.od-exz')) })),
                synonyms: [], antonyms: [] });
            sense.querySelectorAll('.od-rel').forEach(rel => { const key = text(rel.querySelector('.od-rk')).includes('反') ? 'antonyms' : 'synonyms'; row.senses[row.senses.length - 1][key] = Array.from(rel.querySelectorAll('.od-chip')).map(text); });
        }
    });
    if (!row.senses.length) {
        row.names = Array.from(section.querySelectorAll('.od-nm li')).map(item => ({ zh: text(item.querySelector('.od-zh')), type: text(item.querySelector('.od-b')) || undefined, note: text(item.querySelector('.od-note')) || undefined }));
        row.senses = row.names.map((name: any) => ({ zh: name.zh, register: name.type ? [name.type] : undefined }));
    }
    if (!row.senses.length) return null;
    const labels: Record<string, string> = { '复数': 'plural', '三单': 'third_person', '过去式': 'past', '过去分词': 'past_participle', '现在分词': 'present_participle', '比较级': 'comparative', '最高级': 'superlative', '现在时': 'present', '古语': 'archaic' };
    const aliases: string[] = [];
    section.querySelectorAll('.od-bar').forEach(bar => { let label = ''; for (const node of Array.from(bar.childNodes)) { if (node.nodeType !== 1) continue; const el = node as Element; if (el.tagName === 'B') { if (labels[label]) row.inflections[labels[label]] = text(el); else if (label === '亦作') aliases.push(text(el)); else if (label === '标准写法') row.standard_form = text(el); } else if (!el.classList.contains('sep')) label = text(el); } });
    row.spelling_variants = aliases;
    const badges = Array.from(section.querySelectorAll('.od-meta .od-b')).map(text);
    const phraseTypes: Record<string, string> = { '动词短语': 'phrv', '习语': 'idiom', '复合词': 'compound', '短语': 'phrase' };
    row.type = phraseTypes[text(section.querySelector('.od-b.l-tag'))];
    row.level = badges.find(s => /^[ABC][12]$/.test(s));
    const exams: Record<string, string> = { '中考': 'zk', '高考': 'gk', '四级': 'cet4', '六级': 'cet6', '考研': 'ky' };
    row.exam_tags = badges.flatMap(s => exams[s] ? [exams[s]] : []);
    row.frequencyLevel = section.querySelectorAll('.od-dots .on').length || undefined;
    section.querySelectorAll('.od-ext').forEach(ext => { row.word_family = Array.from(ext.querySelectorAll('a.od-chip')).map(text); row.affixes = Array.from(ext.querySelectorAll('span.od-chip')).map(text); });
    section.querySelectorAll('.od-fold').forEach(fold => { const type = text(fold.querySelector('summary')).includes('搭配') ? 'collocation' : 'phrase'; fold.querySelectorAll('.od-flist li').forEach(item => row.relatedPhrases.push({ type, text: text(item.querySelector('.od-fw')), translation: text(item.querySelector('.od-fz')) })); });
    section.querySelectorAll('.od-usage-note').forEach(aside => {
        const title = text(aside.querySelector('h2,h3,.od-et,.od-unt,.od-usage-title'));
        const body = aside.cloneNode(true) as Element;
        body.querySelectorAll('h2,h3,.od-et,.od-unt,.od-usage-title').forEach(el => el.remove());
        const value = text(body);
        if (!value) return;
        // The source's explicit tip marker wins; other notes include distinctions and cautions.
        const key = aside.classList.contains('tip') || /用法提示|usage tips?/i.test(title) ? 'usage_tip' : 'synonym_note';
        const existing = row[key]?.zh;
        row[key] = { zh: existing && existing !== value ? `${existing}\n${value}` : value };
    });
    return openLearnerEntry(row);
}

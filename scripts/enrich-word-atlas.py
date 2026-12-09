#!/usr/bin/env python3
"""Fill empty learning fields from a local Word Atlas JSON into a NEW v3 vocabulary copy."""
import argparse
import copy
import hashlib
import json
import re
from pathlib import Path

ATLAS_COMMIT = '0f1bae41fe5428f0f44781e60282525407b5ae46'
ATLAS_SHA256 = 'e4e3410809047711cd2a25fccafcebb46124ce1eeb98829dc12de0335de71234'
SOURCE_ID = 'word-atlas-' + ATLAS_COMMIT[:8]
SOURCE = {
    'id': SOURCE_ID, 'type': 'dictionary',
    'name': 'Word Atlas contributors — AI-generated dataset',
    'url': 'https://github.com/designfuchen/word-atlas',
    'version': ATLAS_COMMIT, 'license': 'CC BY 4.0',
}
POS = {'n.': 'noun', 'v.': 'verb', 'adj.': 'adjective', 'adv.': 'adverb'}


def enrich(pack, entries):
    if pack.get('schema') != 'hiwords' or pack.get('schemaVersion') != 3 or pack.get('cardKind') != 'language.word':
        raise ValueError('Requires a schema v3 language vocabulary.')
    index = {}
    for entry in entries:
        key = entry['w'].strip().casefold()
        if key in index:
            raise ValueError('Ambiguous source headword: ' + key)
        index[key] = entry
    result = copy.deepcopy(pack)
    counts = {}
    unmatched = []
    matched = 0
    for card in result['cards']:
        entry = index.get(card['title'].strip().casefold())
        if entry is None:
            unmatched.append(card['title'])
            continue
        matched += 1
        data = card['data']
        additions = {}
        additions['examples'] = [
            {'id': f"{card['id']}-atlas-example-{i}", 'text': ex['en'], 'translation': ex['zh'], 'sourceIds': [SOURCE_ID]}
            for i, ex in enumerate(entry.get('ex', [])) if ex.get('en', '').strip()
        ]
        additions['phrases'] = []
        for i, text in enumerate(entry.get('col', [])):
            head, _, translation = text.partition('｜')
            if head.strip():
                item = {'id': f"{card['id']}-atlas-collocation-{i}", 'type': 'collocation', 'text': head.strip(), 'sourceIds': [SOURCE_ID]}
                if translation.strip():
                    item['translation'] = translation.strip()
                additions['phrases'].append(item)
        additions['derivedWords'] = []
        for text in entry.get('fam', []):
            match = re.fullmatch(r'(.+?)\s*\(([^()]+)\)', text)
            item = {'text': match[1].strip() if match else text.strip(), 'sourceIds': [SOURCE_ID]}
            if match and match[2].strip() in POS:
                item['partsOfSpeech'] = [POS[match[2].strip()]]
            if item['text']:
                additions['derivedWords'].append(item)
        additions['relations'] = [
            {'type': kind, 'target': word.strip()}
            for field, kind in [('syn', 'synonym'), ('ant', 'antonym')]
            for word in entry.get(field, []) if word.strip()
        ]
        additions.update(tip=entry.get('tip'), usageNote=entry.get('note'), topic=entry.get('topic'))
        if entry.get('cefr') in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2'):
            additions['cefr'] = entry['cefr']
        changed = False
        for field, value in additions.items():
            if not data.get(field) and value:
                data[field] = value
                counts[field] = counts.get(field, 0) + 1
                changed = True
        if changed:
            sources = data.setdefault('sources', [])
            if not any(source['id'] == SOURCE_ID for source in sources):
                sources.append(copy.deepcopy(SOURCE))
    result['id'] += '-atlas-preview'
    result['title'] += ' · 词光内容补充预览'
    return result, {'total': len(result['cards']), 'matched': matched, 'unmatched': unmatched, 'filled_cards_by_field': counts, 'source': SOURCE}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('atlas', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    report_path = args.output.with_suffix('.report.json')
    if args.input.resolve() == args.output.resolve() or args.output.exists() or report_path.exists():
        raise ValueError('Output must be a new path. Original files are never overwritten.')
    atlas_bytes = args.atlas.read_bytes()
    if hashlib.sha256(atlas_bytes).hexdigest() != ATLAS_SHA256:
        raise ValueError('Source dataset differs from the attributed Word Atlas revision.')
    result, report = enrich(json.loads(args.input.read_text()), json.loads(atlas_bytes))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open('x', encoding='utf-8') as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2)
        stream.write('\n')
    with report_path.open('x', encoding='utf-8') as stream:
        json.dump(report, stream, ensure_ascii=False, indent=2)
    print(json.dumps({**report, 'unmatched': len(report['unmatched']), 'output': str(args.output)}, ensure_ascii=False))


if __name__ == '__main__':
    main()

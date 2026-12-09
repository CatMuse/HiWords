#!/usr/bin/env python3
"""Extract release deck membership without importing any Anki study progress.
Usage: python3 scripts/extract-anki-members.py /unpacked-release-directory
"""
import html
import json
import pathlib
import sqlite3
import sys
import tempfile
import zipfile
root = pathlib.Path(sys.argv[1]).resolve()
result = {}
for source in sorted(root.glob('*.apkg')):
    with tempfile.TemporaryDirectory() as scratch:
        with zipfile.ZipFile(source) as archive:
            target = pathlib.Path(scratch) / 'collection.anki2'
            target.write_bytes(archive.read('collection.anki2'))
        with sqlite3.connect(f'file:{target}?mode=ro', uri=True) as db:
            result[source.stem] = [html.unescape(row[0].split('\x1f')[0]) for row in db.execute('SELECT flds FROM notes ORDER BY id')]
if not result:
    raise SystemExit('No release .apkg decks found')
output = root / 'anki-members.json'
if output.exists():
    raise SystemExit('anki-members.json already exists; choose a clean release directory')
output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({name: len(words) for name, words in result.items()}, ensure_ascii=False))

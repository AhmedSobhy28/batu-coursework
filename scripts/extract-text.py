#!/usr/bin/env python3
"""Extract the text of every PDF in data.json into text/<file-id>.txt.

The AI panel on the site reads these files. The site itself cannot read the
PDFs: they are served from batechu.com without a CORS header, so a browser on
another origin is not allowed to open them. Extraction therefore happens here,
at build time, and the repo only ever receives plain text.

Usage:
    ./scripts/extract-text.py              # extract into text/ and rewrite text/index.json
    ./scripts/extract-text.py --check      # report coverage, write nothing

The PDFs are cached in .cache/pdfs so a second run is offline and fast.
"""
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, '.cache', 'pdfs')
OUT = os.path.join(ROOT, 'text')

# A page carrying less than this much text is treated as an image (scan,
# screenshot or handwriting) rather than a page we can explain from.
IMAGE_PAGE = 120
# Hard cap per file, so one runaway file cannot dominate the repo.
MAX_CHARS = 60000


def pdf_files(data):
    for course in data['courses']:
        for week in course['weeks']:
            for f in week['files']:
                if f.get('ext') == 'pdf':
                    yield course, week, f


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return
    subprocess.run(['curl', '-s', '-L', '--max-time', '120', '-o', path, url], check=False)


def clean_page(text, drop):
    lines = [ln.rstrip() for ln in text.split('\n')]
    out = []
    for ln in lines:
        stripped = ln.strip()
        if not stripped:
            out.append('')
            continue
        if re.fullmatch(r'[\divxlcIVXLC]{1,5}', stripped):  # bare page number
            continue
        if drop and stripped.lower() in drop:  # running header or footer
            continue
        out.append(ln)
    return out


def tidy(pages):
    text = '\n'.join('\n'.join(p) for p in pages)
    text = re.sub(r'[ \t]+$', '', text, flags=re.M)
    text = re.sub(r'\n{3,}', '\n\n', text)
    text = re.sub(r'[ \t]{3,}', '  ', text)
    return text.strip()


def extract(pdf):
    """Return (text, pages, no_text)."""
    raw = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True)
    if raw.returncode != 0:
        return '', 0, True
    pages = raw.stdout.split('\f')
    if pages and not pages[-1].strip():
        pages.pop()
    if not pages:
        return '', 0, True

    # Running headers/footers: the same short line on most pages of the file.
    counts = {}
    for page in pages:
        seen = set()
        for ln in page.split('\n'):
            s = ln.strip()
            if 3 < len(s) < 90 and s not in seen:
                counts[s] = counts.get(s, 0) + 1
                seen.add(s)
    drop = set()
    if len(pages) >= 3:
        for line, n in counts.items():
            if n >= max(3, int(len(pages) * 0.6)) and not re.match(r'^[A-Z][a-z]+ \d', line):
                drop.add(line.lower())

    cleaned = [clean_page(p, drop) for p in pages]
    text = tidy(cleaned)
    no_text = len(text) / len(pages) < IMAGE_PAGE
    if len(text) > MAX_CHARS:
        head = text[: int(MAX_CHARS * 0.8)]
        tail = text[-int(MAX_CHARS * 0.2):]
        text = head + '\n\n[...]\n\n' + tail
    return text, len(pages), no_text


def main():
    check = '--check' in sys.argv
    data = json.load(open(os.path.join(ROOT, 'data.json'), encoding='utf-8'))
    os.makedirs(CACHE, exist_ok=True)
    if not check:
        os.makedirs(OUT, exist_ok=True)

    items = list(pdf_files(data))
    index = {}
    thin, image_only, failed = [], [], []

    def work(item):
        course, week, f = item
        pdf = os.path.join(CACHE, f['id'] + '.pdf')
        fetch(f['url'], pdf)
        text, pages, no_text = extract(pdf)
        return course, week, f, text, pages, no_text

    with ThreadPoolExecutor(8) as pool:
        for course, week, f, text, pages, no_text in pool.map(work, items):
            index[f['id']] = {
                'chars': len(text),
                'pages': pages,
                'noText': bool(no_text),
                'course': course['slug'],
                'title': f['title'],
            }
            if not check:
                with open(os.path.join(OUT, f['id'] + '.txt'), 'w', encoding='utf-8') as fh:
                    fh.write(text)
            if pages and not text:
                failed.append((course['slug'], f['title']))
            elif no_text:
                image_only.append((course['slug'], f['title'], pages, len(text)))
            elif len(text) < 1500:
                thin.append((course['slug'], f['title'], len(text)))

    total = sum(v['chars'] for v in index.values())
    print(f'{len(index)} pdfs, {total} chars of text, {total // max(len(index), 1)} average')
    print(f'usable: {len(index) - len(image_only) - len(failed)}')
    print(f'image-only (no text layer): {len(image_only)}')
    for row in image_only:
        print('   ', row)
    print(f'thin but readable (<1500 chars): {len(thin)}')
    for row in thin:
        print('   ', row)
    if failed:
        print(f'failed: {len(failed)}')
        for row in failed:
            print('   ', row)

    if not check:
        doc = {
            'generated': __import__('datetime').datetime.now(
                __import__('datetime').timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'files': index,
        }
        with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as fh:
            json.dump(doc, fh, ensure_ascii=False, separators=(',', ':'))
        print(f'wrote {len(index)} text files + text/index.json')


if __name__ == '__main__':
    main()

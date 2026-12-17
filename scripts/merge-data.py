#!/usr/bin/env python3
"""
merge-data.py — turn a raw LMS scrape into the site's data.json.

    python3 scripts/merge-data.py raw.json data.json

Rules that matter:
  * files only — lectures, sheets, tutorials, assignments. Link-type items and
    anything exam-shaped are left out; no dates are stored anywhere.
  * order is the only structure — the LMS week order and the LMS file order are
    kept exactly as the lecturer published them.
  * ids are derived from the file URL, so a file keeps its id (and therefore its
    "done" mark and its "already seen" status) when it moves week or is re-listed.
  * a brief that the lecturer uploaded twice (once as a material, once as an
    assignment) is kept once.
"""
import hashlib
import json
import re
import sys
from datetime import datetime, timezone

CODES = {
    'ccna-rs-ii': 'CCNA',
    'computer-architecture-1': 'CA',
    'data-communication-1': 'DC',
    'java-programming-ii-1': 'JAVA',
    'microprocessor-network': 'MICRO',
    'network-administration': 'NETADM',
    'hkok-alansan-o-kanon-alaaml-almsry-1': 'HR',
}

# Titles in the LMS are a mix of English and Arabic; keep them as published.
NAME_OVERRIDES = {}

EXAM = re.compile(r'\bexam|midterm|final\b|امتحان', re.I)


def kind_of(name, mtype):
    n = (name or '').lower()
    if mtype in ('assignment', 'project'):
        return 'assignment'
    if re.search(r'\bassignment\b|assin|\bass\s?\d|\bass\d', n):
        return 'assignment'
    if 'sheet' in n:
        return 'sheet'
    if re.search(r'tutorial|\btut\b|\btut\d|\blab|exercise|exersice|mini-?project', n):
        return 'tutorial'
    if re.search(r'bank|question', n):
        return 'sheet'
    return 'lecture'


def week_label(name, index):
    """Week 1..n by position; the lecturer's own title becomes the topic line."""
    n = (name or '').strip()
    plain = re.fullmatch(r'week\s*[-_ ]?\s*(\d+)', n, re.I)
    if not n:
        return f'Week {index}', None
    if plain and int(plain.group(1)) == index:
        return f'Week {index}', None
    return f'Week {index}', n


def file_id(url):
    return 'f' + hashlib.sha1(url.encode()).hexdigest()[:11]


def extension(url, mtype):
    if mtype == 'url':
        return 'link'
    m = re.search(r'\.([a-z0-9]{2,5})(?:\?|$)', url, re.I)
    return m.group(1).lower() if m else ''


def main(raw_path, out_path):
    raw = json.load(open(raw_path, encoding='utf-8'))
    seen_urls = set()
    courses = []

    for course in raw.get('courses', []):
        weeks = []
        for index, week in enumerate(course.get('weeks', []), start=1):
            title, topic = week_label(week.get('name'), index)
            files = []
            for m in week.get('materials', []):
                url = (m.get('file') or '').strip()
                if not url or url in seen_urls:
                    continue
                if m.get('type') == 'url':
                    continue                      # a link, not a file
                if EXAM.search(m.get('name') or ''):
                    continue                      # no exams anywhere
                seen_urls.add(url)
                files.append({
                    'id': file_id(url),
                    'title': (m.get('name') or '').strip(),
                    'kind': kind_of(m.get('name'), m.get('type')),
                    'url': url,
                    'ext': extension(url, m.get('type')),
                    '_src': m.get('type'),
                })

            # the same brief uploaded twice: keep the assignment copy, drop the plain file
            norm = lambda t: re.sub(r'[^a-z0-9]', '', t.lower())
            kept = []
            for f in files:
                twin = next((k for k in kept if norm(k['title']) == norm(f['title'])), None)
                if twin is None:
                    kept.append(f)
                    continue
                if twin['_src'] == 'file' and f['_src'] == 'assignment':
                    kept.remove(twin)
                    kept.append(f)
                elif twin['_src'] == 'assignment' and f['_src'] == 'file':
                    continue
                else:
                    f['title'] += ' (2)'
                    kept.append(f)
            files = [{k: v for k, v in f.items() if k != '_src'} for f in kept]

            weeks.append({'slug': week['slug'], 'n': index, 'title': title, 'topic': topic, 'files': files})

        courses.append({
            'slug': course['slug'],
            'code': CODES.get(course['slug'], course['name'][:5].upper()),
            'name': NAME_OVERRIDES.get(course['slug'], course['name']),
            'weeks': weeks,
        })

    # assignment briefs the materials list missed, placed by their own week
    for a in raw.get('assignments', []):
        url = (a.get('file') or '').strip()
        if not url or url in seen_urls or EXAM.search(a.get('name') or ''):
            continue
        for course in courses:
            if course['name'] != a.get('course'):
                continue
            for week in course['weeks']:
                if week['slug'] == a.get('week'):
                    week['files'].append({
                        'id': file_id(url),
                        'title': (a.get('name') or '').strip() or 'Assignment',
                        'kind': 'assignment',
                        'url': url,
                        'ext': extension(url, 'assignment'),
                    })
                    seen_urls.add(url)
                    break

    total_files = sum(len(w['files']) for c in courses for w in c['weeks'])
    data = {
        'schema': 2,
        'generated': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'term': '2026/2027',
        'source': 'batechu.com/lms',
        'counts': {
            'courses': len(courses),
            'weeks': sum(len(c['weeks']) for c in courses),
            'files': total_files,
        },
        'courses': courses,
    }
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write('\n')

    print(f'{out_path}: {len(courses)} courses, {data["counts"]["weeks"]} weeks, {total_files} files')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage: merge-data.py <raw.json> <data.json>')
    main(sys.argv[1], sys.argv[2])

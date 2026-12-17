import hashlib, json, re, sys
from datetime import datetime, timezone

CODES = {'ccna-rs-ii':'CCNA','computer-architecture-1':'CA','data-communication-1':'DC',
         'java-programming-ii-1':'JAVA','microprocessor-network':'MICRO',
         'network-administration':'NETADM','hkok-alansan-o-kanon-alaaml-almsry-1':'HR'}
EXAM = re.compile(r'\bexam|midterm|final\b|امتحان', re.I)

def kind_of(name, mtype):
    n = (name or '').lower()
    if mtype in ('assignment', 'project'): return 'assignment'
    if re.search(r'\bassignment\b|assin|\bass\s?\d|\bass\d', n): return 'assignment'
    if 'sheet' in n: return 'sheet'
    if re.search(r'tutorial|\btut\b|\btut\d|\blab|exercise|exersice|mini-?project', n): return 'tutorial'
    if re.search(r'bank|question', n): return 'sheet'
    return 'lecture'

def week_label(name, index):
    n = (name or '').strip()
    plain = re.fullmatch(r'week\s*[-_ ]?\s*(\d+)', n, re.I)
    if not n: return 'Week %d' % index, None
    if plain and int(plain.group(1)) == index: return 'Week %d' % index, None
    return 'Week %d' % index, n

def file_id(url): return 'f' + hashlib.sha1(url.encode()).hexdigest()[:11]

def ext_of(url, mtype):
    if mtype == 'url': return 'link'
    m = re.search(r'\.([a-z0-9]{2,5})(?:\?|$)', url, re.I)
    return m.group(1).lower() if m else ''

raw = json.load(open(sys.argv[1], encoding='utf-8'))
seen, courses = set(), []
for course in raw.get('courses', []):
    weeks = []
    for index, week in enumerate(course.get('weeks', []), start=1):
        title, topic = week_label(week.get('name'), index)
        files = []
        for m in week.get('materials', []):
            if m.get('type') == 'url':
                link = (m.get('link') or '').strip()
                if not link or link in seen: continue
                seen.add(link)
                files.append({'id': file_id(link), 'title': (m.get('name') or '').strip(),
                              'kind': 'link', 'url': link, 'ext': 'link', '_src': 'url'})
                continue
            url = (m.get('file') or '').strip()
            if not url or url in seen: continue
            if EXAM.search(m.get('name') or ''): continue
            seen.add(url)
            files.append({'id': file_id(url), 'title': (m.get('name') or '').strip(),
                          'kind': kind_of(m.get('name'), m.get('type')), 'url': url,
                          'ext': ext_of(url, m.get('type')), '_src': m.get('type')})
        norm = lambda t: re.sub(r'[^a-z0-9]', '', t.lower())
        kept = []
        for f in files:
            twin = next((k for k in kept if norm(k['title']) == norm(f['title'])), None)
            if twin is None: kept.append(f); continue
            if twin['_src'] == 'file' and f['_src'] == 'assignment':
                kept.remove(twin); kept.append(f)
            elif twin['_src'] == 'assignment' and f['_src'] == 'file':
                continue
            else:
                f['title'] += ' (2)'; kept.append(f)
        files = [{k: v for k, v in f.items() if k != '_src'} for f in kept]
        weeks.append({'slug': week['slug'], 'n': index, 'title': title, 'topic': topic, 'files': files})
    courses.append({'slug': course['slug'], 'code': CODES.get(course['slug'], course['name'][:5].upper()),
                    'name': course['name'], 'weeks': weeks})

for a in raw.get('assignments', []):
    url = (a.get('file') or '').strip()
    if not url or url in seen or EXAM.search(a.get('name') or ''): continue
    for course in courses:
        if course['name'] != a.get('course'): continue
        for week in course['weeks']:
            if week['slug'] == a.get('week'):
                week['files'].append({'id': file_id(url), 'title': (a.get('name') or '').strip() or 'Assignment',
                                      'kind': 'assignment', 'url': url, 'ext': ext_of(url, 'assignment')})
                seen.add(url); break

files = sum(1 for c in courses for w in c['weeks'] for f in w['files'] if f['kind'] != 'link')
links = sum(1 for c in courses for w in c['weeks'] for f in w['files'] if f['kind'] == 'link')
data = {'schema': 2, 'generated': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'term': '2026/2027', 'source': 'batechu.com/lms',
        'counts': {'courses': len(courses), 'weeks': sum(len(c['weeks']) for c in courses),
                   'files': files, 'links': links},
        'courses': courses}
with open(sys.argv[2], 'w', encoding='utf-8') as fh:
    json.dump(data, fh, ensure_ascii=False, indent=1); fh.write('\n')
print('%s: %d courses, %d weeks, %d files, %d links' % (sys.argv[2], len(courses), data['counts']['weeks'], files, links))

import json, sys
env = json.load(open('/tmp/lms-scrape.json'))
raw = (env.get('structured') or {}).get('result')
if not isinstance(raw, str) or not raw.startswith('{'):
    sys.exit('the scrape returned nothing usable')
data = json.loads(raw)
if not data.get('courses'):
    sys.exit('the scrape returned no courses')
open('/tmp/lms-raw.json', 'w', encoding='utf-8').write(raw)
print('  scraped %d courses' % len(data['courses']))

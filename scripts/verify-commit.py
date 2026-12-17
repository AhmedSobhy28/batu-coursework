import json, sys
merged = json.load(open('/tmp/lms-data.json'))
env = json.load(open('/tmp/verify.json'))
item = env[0] if isinstance(env, list) else env
try:
    live = json.loads(item.get('text') or '')
except Exception:
    sys.exit('the committed data.json could not be read back as JSON')
for key in ('courses', 'weeks', 'files', 'links'):
    want, got = merged['counts'].get(key, 0), live['counts'].get(key, 0)
    if want != got:
        sys.exit('committed %s=%s, merged %s=%s' % (key, got, key, want))
print('  verified in the repo: %s' % live['counts'])

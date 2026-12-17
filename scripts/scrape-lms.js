/*
 * scrape-lms.js — runs inside the signed-in BATU LMS page in the cloud browser.
 *
 * The LMS is a Laravel/Inertia app: every page ships its props as JSON on
 * <div id="app" data-page="…">. Reading those props is far steadier than
 * scraping the rendered DOM, and it never touches a write endpoint.
 *
 * It only reads: the course list, each course's weeks, each week's materials,
 * and the assignments list. No dates are kept — order is the structure.
 *
 * Run it with:
 *   tools cloud_browser execute-js --lease-id "$LEASE" --tab-id "$TAB" \
 *     --script-stdin < scripts/scrape-lms.js
 */
const parser = new DOMParser();

async function page(url) {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const doc = parser.parseFromString(await res.text(), 'text/html');
  const app = doc.querySelector('#app');
  if (!app) throw new Error(`${url} → no Inertia payload`);
  return JSON.parse(app.getAttribute('data-page'));
}

const out = { courses: [], assignments: [], errors: [], scraped_at: new Date().toISOString() };

const coursePage = await page('/lms/courses');

for (const course of coursePage.props.courses || []) {
  const weeksPage = await page(`/lms/courses/${course.slug}/weeks`);
  const props = (weeksPage && weeksPage.props) || {};
  const weeks = (props.course && props.course.weeks) || props.weeks || [];

  if (!weeks.length) out.errors.push({ course: course.slug, note: 'no weeks published' });

  const collected = [];
  for (const week of weeks) {
    const weekPage = await page(`/lms/courses/weeks/${week.slug}/materials`);
    const materials = (weekPage && weekPage.props && weekPage.props.week && weekPage.props.week.materials) || [];
    collected.push({
      slug: week.slug,
      name: week.name,
      materials: materials.map(m => ({
        name: m.name,
        type: m.type,            // file | assignment | project | url
        file: m.file,            // direct PDF URL (null for url-type items)
        created: m.created_at
      }))
    });
  }

  out.courses.push({ slug: course.slug, name: course.name, weeks: collected });
}

const assignmentPage = await page('/lms/assignments');
for (const course of (assignmentPage && assignmentPage.props && assignmentPage.props.courses) || []) {
  for (const a of course.assignments || []) {
    out.assignments.push({
      course: course.name,
      name: a.name,
      file: a.file,
      created: a.created_at,
      week: (a.week && a.week.slug) || null
    });
  }
}

return JSON.stringify(out);

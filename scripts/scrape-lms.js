const parser = new DOMParser();
async function page(url) {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(url + ' -> HTTP ' + res.status);
  const doc = parser.parseFromString(await res.text(), 'text/html');
  const app = doc.querySelector('#app');
  if (!app) throw new Error(url + ' -> no Inertia payload');
  return JSON.parse(app.getAttribute('data-page'));
}
const out = { courses: [], assignments: [], errors: [], scraped_at: new Date().toISOString() };
const coursePage = await page('/lms/courses');
for (const course of coursePage.props.courses || []) {
  const weeksPage = await page('/lms/courses/' + course.slug + '/weeks');
  const props = (weeksPage && weeksPage.props) || {};
  const weeks = (props.course && props.course.weeks) || props.weeks || [];
  if (!weeks.length) out.errors.push({ course: course.slug, note: 'no weeks published' });
  const collected = [];
  for (const week of weeks) {
    const weekPage = await page('/lms/courses/weeks/' + week.slug + '/materials');
    const materials = (weekPage && weekPage.props && weekPage.props.week && weekPage.props.week.materials) || [];
    collected.push({ slug: week.slug, name: week.name, materials: materials.map(m => ({
      name: m.name, type: m.type, file: m.file, link: m.url_link, created: m.created_at })) });
  }
  out.courses.push({ slug: course.slug, name: course.name, weeks: collected });
}
const assignmentPage = await page('/lms/assignments');
for (const course of (assignmentPage && assignmentPage.props && assignmentPage.props.courses) || []) {
  for (const a of course.assignments || []) {
    out.assignments.push({ course: course.name, name: a.name, file: a.file, created: a.created_at,
      week: (a.week && a.week.slug) || null });
  }
}
return JSON.stringify(out);

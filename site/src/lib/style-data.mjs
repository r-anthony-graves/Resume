// Data shared by the Board, Workspace and Profile résumé styles, derived from resume.json only
// (port of _styled_context in the old resume/views.py at commit 8bc3f21).
import { siteSettings } from './settings.mjs';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const yearOf = (iso) => (iso ? Number(iso.slice(0, 4)) : null);

export function monYear(iso) {
  if (!iso) return '';
  const [y, m] = iso.split('-').map(Number);
  return `${MON[m - 1]} ${y}`;
}

export function fullDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MON[m - 1]} ${d}, ${y}`;
}

// '1999–2003', one year when start and end match, '2022–now' for an open end.
export function years(item) {
  const start = yearOf(item.start_date), end = yearOf(item.end_date);
  if (start === null) return end === null ? '' : String(end);
  if (end === null) return `${start}–now`;
  return start === end ? String(start) : `${start}–${end}`;
}

export function phoneDisplay(phone) {
  const digits = (phone || '').replace(/\D/g, '');
  return digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : (phone || '');
}

export const initials = (p) => `${(p.first_name || '').slice(0, 1)}${(p.last_name || '').slice(0, 1)}`.toUpperCase();

export const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Django's truncatewords: the first n words, ' …' (space, then the ellipsis) added only when something was cut.
export function truncateWords(text, n) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  return words.length > n ? `${words.slice(0, n).join(' ')} …` : words.join(' ');
}

export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const JSON_TOKEN = /(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(-?\d+(?:\.\d+)?|true|false|null)\b/g;

// Escapes the JSON text, then wraps keys (k), strings (s) and numbers/literals (n) in spans.
export function highlightJson(jsonText) {
  return escapeHtml(jsonText).replace(JSON_TOKEN, (m, str, colon, lit) =>
    (str ? `<span class="${colon ? 'k' : 's'}">${str}</span>${colon || ''}` : `<span class="n">${lit}</span>`));
}

export function styleData(resume) {
  const p = resume.personal_info;
  const { sections } = siteSettings(resume);
  const jobs = resume.work_experience, education = resume.education, projects = resume.projects;
  const skills = resume.skills, certifications = resume.certifications;
  const certsDone = certifications.filter((c) => c.completion_date);
  const certsOpen = certifications.filter((c) => !c.completion_date);
  const name = `${p.first_name} ${p.last_name}`;
  const place = [p.city, p.state].filter(Boolean).join(', ');
  const degreeOf = (e) => e.degree || e.field_of_study;

  const profile = {
    name,
    role: p.headline,
    location: place,
    skills: skills.map((s) => s.name),
    education: education.map((e) => ({ degree: degreeOf(e), school: e.institution, year: yearOf(e.end_date) })),
    roles: jobs.slice(0, 6).map((j) => `${j.position}, ${j.company}`),
    projects: projects.map((x) => x.title),
    contact: p.email,
  };

  const activity = [
    ...certsDone.map((c) => ({ date: c.completion_date, title: `Earned ${c.name}`,
      meta: [c.issuing_organization, monYear(c.completion_date)].filter(Boolean).join(' · ') })),
    ...education.filter((e) => e.end_date).map((e) => ({ date: e.end_date, title: `Completed ${degreeOf(e)}`,
      meta: `${e.institution} · ${monYear(e.end_date)}` })),
    ...jobs.map((j) => ({ date: j.start_date, title: `${j.position} · ${j.company}`, meta: years(j) })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 8);

  return {
    name, headline: p.headline || '', initials: initials(p), phoneDisplay: phoneDisplay(p.phone), place,
    slug: slugify(name), summary: p.summary,
    jobs, education, projects, skills, certifications, certsDone, certsOpen,
    skillName: (id) => skills.find((s) => s.id === id)?.name,
    counts: {
      open: certsOpen.length + projects.length,
      done: certsDone.length + education.length,
      board: jobs.length + certifications.length + education.length + projects.length,
    },
    profileJson: JSON.stringify(profile, null, 2),
    activity,
    links: { achievements: sections.achievements, projects: sections.projects },
  };
}

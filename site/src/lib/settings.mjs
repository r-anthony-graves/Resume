// The optional "settings" block of resume.json, with its defaults. A file without the block
// behaves exactly like the site before settings existed.
export const STYLES = ['classic', 'board', 'workspace', 'profile', 'bento', 'bento-dark', 'print', 'redline'];

// Name and one-line description of each style, shown on the Settings page (/resume/settings/).
export const STYLE_INFO = {
  classic: { label: 'Classic', summary: 'The original layout: summary, work timeline, skills, education and certifications.' },
  board: { label: 'Board', summary: 'Your career as a ticket board: in progress, done and shipped, with details below.' },
  workspace: { label: 'Workspace', summary: 'An API-client workspace: your profile as a JSON response and certifications as passing tests.' },
  profile: { label: 'Profile', summary: 'A code-host profile: sidebar, README, pinned projects and a career activity feed.' },
  bento: { label: 'QA bento', summary: 'Light tiles with a test-run summary, testing credentials, a how-I-test strip and the toolkit.' },
  'bento-dark': { label: 'Dark bento', summary: 'The same tile grid on a dark background, with a gradient headline.' },
  print: { label: 'Print résumé', summary: 'A one-page Letter résumé that looks the same on screen and on paper.' },
  redline: { label: 'Redline', summary: 'A tester\'s marked-up report on graph paper: red-pen notes, a bug-ticket pitch and credential seals.' },
};
export const SECTION_KEYS = ['education', 'experience', 'skills', 'achievements', 'projects'];

export function siteSettings(resume) {
  const s = (resume && resume.settings) || {};
  const sec = s.sections || {};
  return {
    resumeStyle: STYLES.includes(s.resume_style) ? s.resume_style : 'classic',
    contactForm: s.contact_form !== false,
    showPdfLink: s.show_pdf_link !== false,
    sections: Object.fromEntries(SECTION_KEYS.map((k) => [k, sec[k] !== false])),
  };
}

// The pages each section switch removes (projects also removes every resume/showcase/... page).
export const SECTION_PAGES = {
  education: ['resume/education/'], experience: ['resume/experience/'], skills: ['resume/skills/'],
  achievements: ['resume/achievements/'],
  projects: ['resume/projects/', 'resume/showcase/'],
};

// getStaticPaths result for a page at the index of a rest route: built only when the section is on.
export function gatePaths(resume, key) {
  return siteSettings(resume).sections[key] ? [{ params: { page: undefined } }] : [];
}

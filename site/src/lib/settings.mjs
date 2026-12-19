// The optional "settings" block of resume.json, with its defaults. A file without the block
// behaves exactly like the site before settings existed.
export const STYLES = ['classic', 'board', 'workspace', 'profile'];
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

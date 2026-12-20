import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Achievement {
  id: string; title: string; description: string; date_achieved: string | null; file: string | null;
}
export interface Certification {
  id: string; name: string; issuing_organization: string; completion_date: string | null;
  credential_url: string; description: string; certificate_file: string | null;
}
export interface Landing {
  lede?: string;
  highlights?: { title: string; detail: string }[];
  journey_title?: string;
  journey?: { title: string; body: string; tag: string }[];
}
export interface Settings {
  resume_style?: 'classic' | 'board' | 'workspace' | 'profile' | 'bento' | 'bento-dark' | 'print' | 'redline';
  contact_form?: boolean;
  show_pdf_link?: boolean;
  sections?: Partial<Record<'education' | 'experience' | 'skills' | 'achievements' | 'projects', boolean>>;
}
export interface Resume {
  settings?: Settings;
  landing?: Landing;
  personal_info: Record<string, string>;
  education: any[]; work_experience: any[]; skills: any[]; projects: any[];
  achievements: Achievement[]; certifications: Certification[];
  code_samples: any[]; project_frameworks: any[]; project_demos: any[];
}

// Astro bundles pages into dist/, so import.meta.url would point there. Builds and the dev server
// always run from the site folder, so resolve from the working directory.
const DEFAULT_PATH = resolve(process.cwd(), 'src/content/resume.json');

export function getResume(): Resume {
  const path = process.env.RESUME_CONTENT || DEFAULT_PATH;
  return JSON.parse(readFileSync(path, 'utf8')) as Resume;
}

// URL of a file kept in public/<folder>/. The name is encoded so a space, '#' or '?' in it cannot
// change the link (it is a path piece, not markup).
export function publicFileUrl(folder: string, name: string): string {
  return `/${folder}/${encodeURIComponent(name)}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

export function monthYear(iso: string | null): string {
  if (!iso) return '';
  const [y, m] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function linebreaksBr(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

export function fileKind(name: string): 'pdf' | 'image' {
  return name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image';
}

// "Jan 2023", like Django's date:"M Y".
export function shortMonthYear(iso: string | null): string {
  if (!iso) return '';
  const [y, m] = iso.split('-').map(Number);
  return `${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

// Django's linebreaks filter: blank lines start a new <p>, single newlines become <br>.
export function linebreaks(text: string): string {
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n\n');
}

// The splitlines filter in resume_extras.py: trimmed, non-empty lines.
export function splitLines(text: string): string[] {
  return (text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

// A tel: link target from a display phone number: digits only, +1 added to a 10-digit US number.
export function telHref(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (phone.trim().startsWith('+')) return `tel:+${digits}`;
  return digits.length === 10 ? `tel:+1${digits}` : `tel:${digits}`;
}

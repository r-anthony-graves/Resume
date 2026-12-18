import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Achievement {
  id: string; title: string; description: string; date_achieved: string | null; file: string | null;
}
export interface Certification {
  id: string; name: string; issuing_organization: string; completion_date: string | null;
  credential_url: string; description: string; certificate_file: string | null;
}
export interface Resume {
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

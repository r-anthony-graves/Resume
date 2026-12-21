// Where the admin page reads content from and where it opens pull requests.
export const ADMIN_REPO = { owner: 'r-anthony-graves', repo: 'Resume', branch: 'master' };

// Paths inside the repository.
export const CONTENT_PATH = 'site/src/content/resume.json';
export const PUBLIC_PATH = 'site/public';

// Folders under site/public that content points into, and the field that names a file in each.
export const FILE_FOLDERS = {
  achievements: { table: 'achievements', field: 'file' },
  certifications: { table: 'certifications', field: 'certificate_file' },
  projects: { table: 'projects', field: 'image' },
};

export const FILE_NAME = /^[^/\\]+\.(pdf|png|jpg|jpeg)$/;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

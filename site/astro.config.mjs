import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  // Tests build with a throwaway public folder (RESUME_PUBLIC) so they can use tiny made-up files.
  publicDir: process.env.RESUME_PUBLIC || './public',
});

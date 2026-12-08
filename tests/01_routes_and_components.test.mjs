import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('App.jsx: all imported local page/component modules exist on disk', () => {
  const appSrc = readRel('src/App.jsx');
  const importRegex = /import\s+(?:[\w*{}\s,]+\s+from\s+)?['"](\.[^'"]+)['"]/g;
  let match;
  const missing = [];
  while ((match = importRegex.exec(appSrc)) !== null) {
    const spec = match[1];
    const base = path.resolve(ROOT, 'src', spec);
    const candidates = [
      base,
      `${base}.jsx`,
      `${base}.js`,
      `${base}.css`,
      path.join(base, 'index.jsx'),
      path.join(base, 'index.js'),
    ];
    if (!candidates.some((p) => fs.existsSync(p))) {
      missing.push(spec);
    }
  }
  assert.deepEqual(missing, [], `Missing imported files in App.jsx: ${missing.join(', ')}`);
});

test('vercel.json: all API rewrite destinations map to existing api/ files', () => {
  const vercel = JSON.parse(readRel('vercel.json'));
  const missing = [];
  for (const rw of vercel.rewrites || []) {
    if (!rw.destination || !rw.destination.startsWith('/api/')) continue;
    const cleanDest = rw.destination.split('?')[0];
    if (cleanDest.includes('$')) continue; // wildcard passthrough
    const filePath = path.join(ROOT, `${cleanDest.slice(1)}.js`);
    if (!fs.existsSync(filePath)) {
      missing.push(rw.destination);
    }
  }
  assert.deepEqual(missing, [], `Missing API rewrite targets: ${missing.join(', ')}`);
});

test('Core routes exist in App.jsx', () => {
  const appSrc = readRel('src/App.jsx');
  const requiredRoutes = [
    '/login',
    '/auth/callback',
    '/profiling',
    '/profiling/results',
    '/dashboard',
    '/learning-center',
    '/study-materials',
    '/quiz-center',
    '/jobs',
    '/network',
    '/messaging',
    '/financial-guidance',
    '/cv',
    '/reader/:id',
    '/admin/exams',
    '/admin/books',
  ];
  for (const route of requiredRoutes) {
    assert.ok(appSrc.includes(`path="${route}"`), `Expected route ${route} in App.jsx`);
  }
});

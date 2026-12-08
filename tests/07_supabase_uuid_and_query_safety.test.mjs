import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, exts = ['.js', '.jsx']) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

test('No component queries non-existent Supabase "messages" table (must use "chat_messages")', () => {
  const files = walkFiles(path.join(ROOT, 'src'));
  const offenders = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    if (/\.from\(\s*['"]messages['"]\s*\)/.test(src)) {
      offenders.push(path.relative(ROOT, f));
    }
  }
  assert.deepEqual(offenders, [], `Found .from('messages') instead of chat_messages in: ${offenders.join(', ')}`);
});

test('User-facing exam loaders guard UUID columns against legacy C-... exam IDs', () => {
  const guardedFiles = [
    'src/hooks/useExamContent.js',
    'src/components/CategoryExplorerPortal.jsx',
    'src/pages/QuizCenter.jsx',
    'src/pages/ProfilingResults.jsx',
    'src/pages/StudyMaterialsPage.jsx',
  ];

  for (const rel of guardedFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(
      src.includes('UUID_RE') || src.includes('lc_exam_legacy_map'),
      `${rel} queries lc_exam_* UUID columns and must validate UUIDs or resolve via lc_exam_legacy_map`
    );
  }
});

test('CategoryExplorerPortal.jsx resolves non-UUID urlExamParam via lc_exam_legacy_map before querying lc_exams', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/CategoryExplorerPortal.jsx'), 'utf8');
  const idx = src.indexOf("from('lc_exams')");
  assert.ok(idx !== -1);
  // Ensure the URL-param fetch block checks UUID_RE before .eq('id', targetId)
  assert.ok(src.includes('if (!UUID_RE.test(targetId))'), 'CategoryExplorerPortal must check UUID_RE before querying lc_exams.id');
  assert.ok(src.includes("from('lc_exam_legacy_map')"), 'CategoryExplorerPortal must resolve legacy IDs via lc_exam_legacy_map');
});

test('useExamContent.js resolves legacy exam IDs in both fetchMappedResources and fetchExamIntro', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/hooks/useExamContent.js'), 'utf8');
  const calls = src.match(/resolveLcExamUuid\(/g) || [];
  assert.ok(calls.length >= 2, 'resolveLcExamUuid must be called in both fetchMappedResources and fetchExamIntro');
});

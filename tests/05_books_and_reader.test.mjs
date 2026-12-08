import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanContentTitle } from '../src/lib/contentTitle.js';
import { canAccessResource, getEffectiveTier } from '../src/lib/subscriptionAccess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('StudyMaterialsPage.jsx: non-existent Central GS book is removed', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/pages/StudyMaterialsPage.jsx'), 'utf8');
  assert.ok(!src.includes('central-gs-complete-guide.webp'), 'Must not reference Central GS cover');
  assert.ok(!src.includes("? 'All-India' : 'Central'"), 'Must not generate Central General Studies & GK Guidebook');
  assert.ok(src.includes('isNonExistentCentralGS'), 'Should explicitly filter out non-existent Central GS rows');
});

test('SecureReader.jsx & PaginatedReader.jsx: Book Index accessible & chapter titles match Admin portal', () => {
  const readerSrc = fs.readFileSync(path.join(ROOT, 'src/components/SecureReader.jsx'), 'utf8');
  const pagedSrc = fs.readFileSync(path.join(ROOT, 'src/components/book/reader/PaginatedReader.jsx'), 'utf8');

  // Matches Admin BookChapterBrowser.jsx: uses metadata.json order and chapterData.title directly
  assert.ok(!readerSrc.includes('resolveChapterTitle'), 'SecureReader must use chapterData.title directly like Admin portal');
  assert.ok(readerSrc.includes('onOpenIndex={() => setTocOpen(true)}'), 'SecureReader must pass onOpenIndex to PaginatedReader');
  assert.ok(readerSrc.includes('aria-label="Open Book Index"'), 'SecureReader toolbar must have Index button');
  assert.ok(pagedSrc.includes('aria-label="Open Book Index"'), 'PaginatedReader bottom bar must have Index button');

  // No duplicate numbering when chapter title already starts with a number
  assert.ok(pagedSrc.includes('/^\\d+[\\.\\):\\-]\\s+/'), 'PaginatedReader must avoid prefixing Chapter N onto already numbered titles');
});

test('contentTitle & subscriptionAccess helpers behave properly', () => {
  assert.equal(typeof cleanContentTitle('01 Mathematics'), 'string');
  assert.ok(['FREE', 'TESTER'].includes(getEffectiveTier('FREE', null)));
  assert.equal(canAccessResource('FREE', 'Study Guide', 0).allowed, true);
});

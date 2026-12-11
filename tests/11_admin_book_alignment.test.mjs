import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildAlignedBooksForExam, isResourceRegionCompatible } from '../src/lib/studyMaterialsAlign.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/**
 * Generic Admin <-> User book parity checker.
 * Given any exam's Admin Portal mapped rows (from lc_exam_resource_map -> resources),
 * asserts that the User Portal book list matches Admin 1:1 in titles, resourceIds,
 * and count (with zero fabricated books and zero silently dropped books).
 */
function assertAdminUserBookParity({ examName, examStateName, adminRows }) {
  const userBooks = buildAlignedBooksForExam(adminRows, { examStateName });

  // Expected distinct valid Published titles from Admin Portal
  const expectedTitles = new Set(
    adminRows
      .filter((r) =>
        r?.title &&
        Number(r.chapter_count || 0) > 0 &&
        (!r.status || String(r.status).toLowerCase() === 'published') &&
        !/\bcentral\s*(gs|general\s*studies)\b/i.test(r.title),
      )
      .map((r) => r.title.trim()),
  );

  const actualTitles = new Set(userBooks.map((b) => b.displayTitle));

  assert.deepEqual(
    actualTitles,
    expectedTitles,
    `[${examName}] User Portal book titles must match Admin Portal 1:1`,
  );
  assert.equal(
    userBooks.length,
    expectedTitles.size,
    `[${examName}] User Portal must have no duplicate cards`,
  );
  for (const book of userBooks) {
    assert.ok(book.resourceId, `[${examName}] Book "${book.displayTitle}" must have a real resourceId (never fabricated null)`);
    assert.ok(book.thumbnail, `[${examName}] Book "${book.displayTitle}" must have a cover/thumbnail`);
  }

  return userBooks;
}

test('Generic Admin-User book parity across Central, State, and UT exams', () => {
  const scenarios = [
    {
      examName: 'SSC GD Constable (General Duty)',
      examStateName: 'Central',
      adminRows: [
        { resource_id: 'r-1', title: 'GS & GK', category: 'Guide', chapter_count: 66, status: 'Published' },
        { resource_id: 'r-2', title: 'Reasoning', category: 'Guide', chapter_count: 5, status: 'Published' },
        { resource_id: 'r-3', title: 'Mathematics', category: 'Guide', chapter_count: 7, status: 'Published' },
        { resource_id: 'r-4', title: 'Mathematics 2026 NEW', category: 'Guide', chapter_count: 7, status: 'Published' },
      ],
    },
    {
      examName: 'Uttarakhand Police SI',
      examStateName: 'Uttarakhand',
      adminRows: [
        { resource_id: 'u-1', title: 'Uttarakhand GS', category: 'Guide', chapter_count: 13, status: 'Draft' },
        { resource_id: 'u-2', title: 'Uttarakhand GS', category: 'Guide', chapter_count: 13, status: 'Published' },
        { resource_id: 'u-3', title: 'GS & GK', category: 'Guide', chapter_count: 66, status: 'Published' },
        { resource_id: 'u-4', title: 'HINDI', category: 'Guide', chapter_count: 6, status: 'Published' },
        { resource_id: 'u-5', title: 'Reasoning', category: 'Guide', chapter_count: 5, status: 'Published' },
        { resource_id: 'u-6', title: 'Mathematics', category: 'Guide', chapter_count: 7, status: 'Published' },
      ],
    },
    {
      examName: 'SSB Constable',
      examStateName: 'Central',
      adminRows: [
        { resource_id: 's-1', title: 'ENGLISH', category: 'Guide', chapter_count: 26, status: 'Published' },
        { resource_id: 's-2', title: 'GS & GK', category: 'Guide', chapter_count: 66, status: 'Published' },
        { resource_id: 's-3', title: 'Reasoning', category: 'Guide', chapter_count: 5, status: 'Published' },
        { resource_id: 's-4', title: 'Mathematics', category: 'Guide', chapter_count: 7, status: 'Published' },
      ],
    },
    {
      examName: 'SSC Delhi Police Constable',
      examStateName: 'Delhi',
      adminRows: [
        { resource_id: 'd-1', title: 'Delhi GS Book', category: 'Guide', chapter_count: 10, status: 'Published' },
        { resource_id: 'd-2', title: 'Computer Science', category: 'Guide', chapter_count: 12, status: 'Published' },
        { resource_id: 'd-3', title: 'GS & GK', category: 'Guide', chapter_count: 66, status: 'Published' },
      ],
    },
  ];

  for (const sc of scenarios) {
    const books = assertAdminUserBookParity(sc);
    if (sc.examName === 'SSC GD Constable (General Duty)') {
      // Central exam MUST keep GS & GK and MUST NOT fabricate ENGLISH
      assert.ok(books.some((b) => b.displayTitle === 'GS & GK'), 'Central exam must retain GS & GK');
      assert.ok(!books.some((b) => /english/i.test(b.displayTitle)), 'Unmapped ENGLISH must not be fabricated');
    }
    if (sc.examName === 'Uttarakhand Police SI') {
      // Duplicate Uttarakhand GS collapses to the Published row (u-2)
      const ukBook = books.find((b) => b.displayTitle === 'Uttarakhand GS');
      assert.equal(ukBook?.resourceId, 'u-2', 'Duplicate title should prefer Published resource');
    }
  }
});

test('buildAlignedBooksForExam returns empty array when Admin has 0 mapped books (never fabricates fake cards)', () => {
  assert.deepEqual(buildAlignedBooksForExam([], { examStateName: 'Central' }), []);
  assert.deepEqual(buildAlignedBooksForExam([], { examStateName: 'Uttarakhand' }), []);
});

test('buildAlignedBooksForExam strips non-existent Central GS, Draft duplicates (Mathematics 2026 NEW), and zero-chapter rows', () => {
  const books = buildAlignedBooksForExam([
    { resource_id: 'bad-1', title: 'Central GS Complete Guide', chapter_count: 10, status: 'Published' },
    { resource_id: 'bad-2', title: 'Empty Book', chapter_count: 0, status: 'Published' },
    { resource_id: 'draft-1', title: 'Mathematics 2026 NEW', chapter_count: 7, status: 'Draft' },
    { resource_id: 'ok-1', title: 'GS & GK', chapter_count: 66, status: 'Published' },
    { resource_id: 'ok-2', title: 'Mathematics', chapter_count: 7, status: 'Published' },
  ]);
  assert.deepEqual(books.map((b) => b.displayTitle), ['GS & GK', 'Mathematics']);
});

test('StudyMaterialsPage.jsx delegates to buildAlignedBooksForExam, resolves legacy IDs, matches exact exam UUID before name fallback, and never fabricates standardCore', () => {
  const src = read('src/pages/StudyMaterialsPage.jsx');
  assert.match(src, /buildAlignedBooksForExam/);
  assert.match(src, /lc_exam_legacy_map/);
  assert.match(src, /data\.find\(\(e\) => String\(e\.id\)\.toLowerCase\(\) === targetId\)/, 'Must match exact exam UUID before name fallback so Puducherry never hijacks Ladakh');
  assert.doesNotMatch(src, /const standardCore\s*=/, 'Must not fabricate unmapped standardCore books');
  assert.doesNotMatch(src, /generalGSRow.*&&\s*isStateOrUt/, 'Must not hide GS & GK on Central exams');
});

test('Cross-state and cross-UT book contamination guard (Ladakh never shows Puducherry GS, Central never shows Bihar GS)', () => {
  // Ladakh exam (e.g. Motor Vehicle Inspector / Staff, Technical Staff)
  assert.equal(isResourceRegionCompatible('Puducherry GS', 'Ladakh', 'Motor Vehicle Inspector / Staff'), false);
  assert.equal(isResourceRegionCompatible('Ladakh GS', 'Ladakh', 'Motor Vehicle Inspector / Staff'), true);
  assert.equal(isResourceRegionCompatible('GS & GK', 'Ladakh', 'Motor Vehicle Inspector / Staff'), true);
  assert.equal(isResourceRegionCompatible('Mathematics', 'Ladakh', 'Technical Staff'), true);

  // Manipur exam must not show Goa/Gujarat/Kerala GS; Arunachal must not show Andhra Pradesh GS
  assert.equal(isResourceRegionCompatible('Goa GS', 'Manipur', 'Manipur Police'), false);
  assert.equal(isResourceRegionCompatible('Andhra Pradesh GS', 'Arunachal Pradesh', 'APPSC'), false);

  // Central exam must not show state GS books like Bihar GS or Assam GS
  assert.equal(isResourceRegionCompatible('Bihar GS', 'Central', 'SSC CGL'), false);
  assert.equal(isResourceRegionCompatible('GS & GK', 'Central', 'SSC CGL'), true);

  // End-to-end buildAlignedBooksForExam drops Puducherry GS for Ladakh
  const ladakhBooks = buildAlignedBooksForExam(
    [
      { resource_id: 'l-1', title: 'Ladakh GS', chapter_count: 15, status: 'Published' },
      { resource_id: 'p-1', title: 'Puducherry GS', chapter_count: 13, status: 'Published' },
      { resource_id: 'g-1', title: 'GS & GK', chapter_count: 66, status: 'Published' },
    ],
    { examStateName: 'Ladakh', examName: 'Motor Vehicle Inspector / Staff' },
  );
  assert.deepEqual(ladakhBooks.map((b) => b.displayTitle), ['Ladakh GS', 'GS & GK']);
});

test('SecureReader.jsx enables Scroll/Normal/Traditional reading modes for Exam Intro docs and supports fullscreen scrolling', () => {
  const readerSrc = read('src/components/SecureReader.jsx');
  assert.doesNotMatch(readerSrc, /const isPaged = !isIntroDoc &&/, 'Exam Intro docs must support paged reading modes');
  assert.doesNotMatch(readerSrc, /\{!isIntroDoc && \(\s*<div className="reader-mode-toggle">/, 'Reading mode toggle must be visible for Exam Intro docs');
  assert.match(readerSrc, /\.reader-body-root:fullscreen[\s\S]*overflow-y:\s*auto;/, 'Fullscreen reader root must allow vertical scrolling');

  const pagedSrc = read('src/components/book/reader/PaginatedReader.jsx');
  assert.match(pagedSrc, /fullscreenchange/, 'PaginatedReader must recalculate viewport on fullscreenchange');
});

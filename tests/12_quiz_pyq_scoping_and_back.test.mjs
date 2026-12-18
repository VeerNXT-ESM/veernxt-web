import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  extractExamAliases,
  matchesExamNameStrict,
  getBackButtonLabel,
} from '../src/lib/examScopeFilter.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('NDA exam matching matches real NDA PYQs and never leaks Secondary / Commandant / unrelated quizzes', () => {
  const ndaName = 'NDA – National Defence Academy/ Naval Academy';
  const aliases = extractExamAliases(ndaName);
  assert.ok(aliases.includes('nda'), `Expected "nda" alias, got: ${aliases}`);

  // Real NDA PYQ shapes from DB (lc_exam_id: null)
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'NDA & NA EXAM II: 2017 - Mathematics', exam_name: 'DEFENCE UPSC NDA 10 YEARS PYQ NDA II 2017 Math' },
      [ndaName]
    ),
    true
  );
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'General Ability Test', exam_name: 'DEFENCE UPSC NDA 10 YEARS PYQ NDA II 2018' },
      [ndaName]
    ),
    true
  );

  // Unrelated exams that contain substring "nda" inside words ("Secondary", "Commandant", "Attendant")
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'WBSSC SLST (Secondary Level) Mock Test 06', exam_name: 'WBSSC SLST (Secondary Level)' },
      [ndaName]
    ),
    false
  );
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'Indian Coast Guard Assistant commandant Mock Test 02', exam_name: 'Indian Coast Guard Assistant commandant' },
      [ndaName]
    ),
    false
  );
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'Secretariat Assistant (Sr. & Jr.) Mock Test 04', exam_name: 'Secretariat Assistant' },
      [ndaName]
    ),
    false
  );
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: 'other-exam-uuid', title: 'NDA Fake Linked Title', exam_name: 'NDA' },
      [ndaName]
    ),
    false,
    'Items explicitly linked to a different lc_exam_id must never leak via text matching'
  );

  // Unlinked row with null exam_name detected via source_file filename
  assert.equal(
    matchesExamNameStrict(
      {
        lc_exam_id: null,
        title: 'SSC Junior Engineer Exam Paper',
        exam_name: null,
        source_file: 'PYPs_SSC_Scientific_Assistant_(IMD)_Fallback_Extracted_2.json',
      },
      ['SSC Scientific Assistant (IMD)']
    ),
    true,
    'Unlinked items with null exam_name should resolve cleanly from source_file'
  );
});

test('BARC Security, Sub-Inspector, Constable, and India Post MTS never cross-leak unrelated papers', () => {
  const ibPaper = {
    lc_exam_id: null,
    title: 'Security Assistant/Executive Exam Paper',
    exam_name: 'IB (Intelligence Bureau) Security Assistant',
    source_file: 'PYPs_Security_Assistant_Fallback_Extracted_2.json',
  };
  assert.equal(matchesExamNameStrict(ibPaper, [{ name: 'Security', category: 'BARC' }]), false);
  assert.equal(matchesExamNameStrict(ibPaper, ['Security']), false);
  assert.equal(
    matchesExamNameStrict({ lc_exam_id: null, title: 'BARC Security Officer PYQ', exam_name: 'BARC Security' }, [{ name: 'Security', category: 'BARC' }]),
    true,
  );

  // Hyphenated "Sub-Inspector" must not split on "-" into "sub" and match "Sub Inspector" in RRB RPF
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'RRB NTPC Graduate Level', exam_name: 'RRB RPF Sub Inspector 10 YEARS PYQ PAPER 10' },
      [{ name: 'Sub-Inspector', category: 'Police' }]
    ),
    false,
  );

  // Generic single post words ("Constable", "MTS") must not cross-leak across conducting bodies
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'SSC GD Constable', exam_name: 'Constable' },
      [{ name: 'Constable', category: 'Police' }]
    ),
    false,
  );
  assert.equal(
    matchesExamNameStrict(
      { lc_exam_id: null, title: 'Delhi Police MTS', exam_name: 'SSC Delhi Police MTS Head Constable Exam' },
      [{ name: 'MTS', category: 'India Post' }]
    ),
    false,
  );
});

test('useExamContent.js and InteractiveQuiz.jsx enforce strict exam scoping with no random fallback', () => {
  const hookSrc = read('src/hooks/useExamContent.js');
  const iqSrc = read('src/components/InteractiveQuiz.jsx');

  assert.doesNotMatch(hookSrc, /careerTrackKeyword/);
  assert.match(hookSrc, /matchesExamNameStrict/);
  assert.doesNotMatch(iqSrc, /attempt to fetch a general mock test from catalog/);
});

test('QuizCenter.jsx and PyqCenter.jsx enforce strict exam & user-defined scoping with no random fallback', () => {
  const quizSrc = read('src/pages/QuizCenter.jsx');
  const pyqSrc = read('src/pages/PyqCenter.jsx');

  // QuizCenter must NOT use broad subjectMatched fallback (e.g. General Studies matching all 7,964 tests)
  assert.doesNotMatch(quizSrc, /subjectMatched/);
  assert.match(quizSrc, /user_exam_targets/);
  assert.match(quizSrc, /matchesExamNameStrict/);

  // PyqCenter must scope to user's targets/recommendations and domicile state by default
  assert.match(pyqSrc, /user_exam_targets/);
  assert.match(pyqSrc, /isJobStateCompatible/);
  assert.match(pyqSrc, /matchesExamNameStrict/);
  assert.match(pyqSrc, /Show All Papers/);
});

test('Back button preserves previous page across QuizCenter, PyqCenter, PyqReader, InteractiveQuiz, and entry points', () => {
  assert.equal(getBackButtonLabel('/dashboard', true), 'Back to Dashboard');
  assert.equal(getBackButtonLabel('/profiling/results', true), 'Back to Results');
  assert.equal(getBackButtonLabel('/learning-center?exam=abc', true), 'Back to Learning Center');
  assert.equal(getBackButtonLabel(null, true), 'Back');

  const quizSrc = read('src/pages/QuizCenter.jsx');
  const pyqSrc = read('src/pages/PyqCenter.jsx');
  const readerSrc = read('src/pages/PyqReader.jsx');
  const iqSrc = read('src/components/InteractiveQuiz.jsx');

  assert.match(quizSrc, /handleBack/);
  assert.match(pyqSrc, /handleBack/);
  assert.match(readerSrc, /location\.state\?\.from/);
  assert.match(iqSrc, /location\.state\?\.from/);

  // Entry links must propagate `state: { from: ... }`
  const dashboardSrc = read('src/pages/Dashboard.jsx');
  const todaySrc = read('src/components/learning/TodayObjectiveCard.jsx');
  const prSrc = read('src/pages/ProfilingResults.jsx');
  const ecpSrc = read('src/components/ExamContentPreview.jsx');
  const smpSrc = read('src/pages/StudyMaterialsPage.jsx');

  assert.match(dashboardSrc, /navigate\(cat\.path,\s*\{\s*state:\s*\{\s*from:/);
  assert.match(todaySrc, /state=\{\{\s*from:/);
  assert.match(prSrc, /quiz-center.*state=\{\{\s*from:/);
  assert.match(ecpSrc, /pyq-center.*[\r\n\s]*state=\{\{\s*from:/);
  assert.match(smpSrc, /to="\/quiz-center"\s+state=\{\{\s*from:/);
});

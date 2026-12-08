import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateQuestionScore, getRankTier } from '../src/components/quiz/scoring.js';
import { MIN_PLAYABLE_QUESTIONS } from '../src/lib/quizQuality.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('TransitionRoadmap.jsx: milestones are plain points, no AI Error Classification, Stage 5 links to /study-materials', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/roadmap/TransitionRoadmap.jsx'), 'utf8');
  assert.ok(!src.includes('getStageCompletedCount(currentStage.id)'), 'Must not show 0/4 Done progress counter');
  assert.ok(!src.includes('<input'), 'Must not render checkboxes in Actionable Milestones');
  assert.ok(src.includes('tr-milestone-list'), 'Should render plain milestone list');
  assert.ok(!src.includes('AI Error Classification'), 'Must not contain AI Error Classification');
  assert.ok(src.includes("title: 'Error Classification'"), 'Should contain Error Classification');
  assert.ok(src.includes("actionUrl: '/study-materials'"), 'Stage 5 button should link to /study-materials');
});

test('QuizCenter.jsx: filters to user recommended exams by default with Show all tests toggle', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/pages/QuizCenter.jsx'), 'utf8');
  assert.ok(src.includes('const [showAll, setShowAll] = useState(false);'), 'showAll should default to false when recommendations exist');
  assert.ok(src.includes("from('lc_exam_quiz_map')"), 'QuizCenter should query lc_exam_quiz_map for recommended exams');
  assert.ok(src.includes('Show all tests'), 'QuizCenter should provide Show all tests toggle');
});

test('ProfilingResults.jsx: horizontal scroll on exams, no intro docs in Study Guides, no wrong-state mocks', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/pages/ProfilingResults.jsx'), 'utf8');
  assert.ok(src.includes('overflow-x: auto'), 'Exam recommendations should have horizontal scroll');
  assert.ok(src.includes('isIntroDoc'), 'ExamPrepSection should filter out intro docs from Study Guides');
  assert.ok(src.includes('!exam.state_ut'), 'State-specific exams must not use generic career_track mock fallback');
});

test('quiz scoring & quality constants work as expected', () => {
  assert.ok(MIN_PLAYABLE_QUESTIONS !== undefined);
  const res = calculateQuestionScore(true, 'medium', 5, 30, 2);
  assert.equal(res.basePoints, 150);
  assert.ok(res.totalPoints >= 150);
  assert.ok(getRankTier(90, 90, 100));
});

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

test('CVBuilder.jsx: Corporate Executive is default template and no AI labels remain', () => {
  const src = readRel('src/pages/CVBuilder.jsx');
  assert.ok(src.includes("useState('corporate')"), 'Default CV template must be corporate');
  assert.ok(!src.includes('AI Autogenerate'), 'Must not contain AI Autogenerate');
  assert.ok(!src.includes('AI Professional Summary'), 'Must not contain AI Professional Summary');
});

test('Dashboard.jsx: uses Learning Centre logos, deep-links Network cards, and routes Finance cards in-platform', () => {
  const src = readRel('src/pages/Dashboard.jsx');
  assert.ok(src.includes('examThumbnails[rec.exam_id]?.category'), 'Exam list should use Learning Centre category thumbnail');
  assert.ok(src.includes("to: '/network?tab=veterans'"), 'Peers card must route to /network?tab=veterans');
  assert.ok(src.includes("to: '/network?tab=mentors'"), 'Mentorship card must route to /network?tab=mentors');
  assert.ok(src.includes("to: '/network?tab=recruiters'"), 'Recruiters card must route to /network?tab=recruiters');
  assert.ok(src.includes("to: '/financial-guidance?topic=loans'"), 'Education Loans must route in-platform');
  assert.ok(src.includes("to: '/financial-guidance?topic=startup'"), 'Start-up Funding must route in-platform');
  assert.ok(src.includes("to: '/financial-guidance?topic=pension'"), 'Pension Guidance must route in-platform');
  assert.ok(!src.includes('google.com/search'), 'Financial Guidance cards must not redirect to Google Search');
});

test('FinancialGuidance.jsx: supports ?topic= spotlight and uses Seva + Veterans copy', () => {
  const src = readRel('src/pages/FinancialGuidance.jsx');
  assert.ok(src.includes('topic-guidance-spotlight'), 'FinancialGuidance must render topic spotlight');
  assert.ok(!/\bSewa\b/.test(src), 'FinancialGuidance must use Seva, not Sewa');
  assert.ok(!/Veterans\s*(&|and|\/)\s*ESM/i.test(src), 'Must not write Veterans & ESM');
  assert.ok(!/Veteran\s*(&|and|\/)\s*ESM/i.test(src), 'Must not write Veteran & ESM');
});

test('translations.js, AiChatbotWidget.jsx, ProfilingResults.jsx: Seva spelling & no AI Financial Coach', () => {
  const trans = readRel('src/translations.js');
  const chat = readRel('src/components/AiChatbotWidget.jsx');
  const pr = readRel('src/pages/ProfilingResults.jsx');

  assert.ok(!/\bSewa\b/.test(trans), 'translations.js must use Seva, not Sewa');
  assert.ok(!/\bSewa\b/.test(chat), 'AiChatbotWidget.jsx must use Seva, not Sewa');
  assert.ok(!pr.includes('AI Financial Coach'), 'ProfilingResults.jsx must not say AI Financial Coach');
});

test('Network.jsx & MessagingWorkspace.jsx: real conversation counts, unread tracking, back button, and working tabs', () => {
  const net = readRel('src/pages/Network.jsx');
  const msg = readRel('src/components/MessagingWorkspace.jsx');

  assert.ok(net.includes("from('chat_messages')"), 'Network.jsx must query chat_messages, not messages');
  assert.ok(net.includes('unreadMessagesCount'), 'Network.jsx must track unread messages count');
  assert.ok(net.includes("searchParams.get('tab')"), 'Network.jsx must read ?tab= query param');

  assert.ok(msg.includes('const [searchQuery, setSearchQuery] = useState'), 'MessagingWorkspace must define searchQuery');
  assert.ok(msg.includes('navigate(-1)'), 'MessagingWorkspace must have a Back button');
  assert.ok(msg.includes('hasAnyMessageThreads'), 'MessagingWorkspace Focused tab must filter active threads');
  assert.ok(msg.includes('veernxt_msg_read_'), 'MessagingWorkspace must track read timestamps for Unread tab');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function getDefinedRoutes() {
  const appSrc = readRel('src/App.jsx');
  const routes = [];
  const re = /<Route\s+[^>]*path=["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(appSrc)) !== null) {
    routes.push(m[1]);
  }
  return routes;
}

function routeMatches(targetPath, definedRoutes) {
  const clean = targetPath.split('?')[0].split('#')[0];
  if (!clean || clean === '/') return true;
  for (const def of definedRoutes) {
    if (def === clean) return true;
    // Dynamic route pattern like /exam/:examId or /quiz/:id or /reader/:id
    if (def.includes(':')) {
      const prefix = def.split('/:')[0];
      if (prefix && (clean === prefix || clean.startsWith(`${prefix}/`))) return true;
    }
  }
  return false;
}

test('Every static <Link to="...">, navigate("..."), and actionUrl across user pages resolves to a valid Route in App.jsx', () => {
  const definedRoutes = getDefinedRoutes();
  const filesToAudit = [
    'src/components/Header.jsx',
    'src/components/ui/BottomNav.jsx',
    'src/components/landing/LandingPage.jsx',
    'src/pages/Dashboard.jsx',
    'src/pages/ProfilingResults.jsx',
    'src/components/roadmap/TransitionRoadmap.jsx',
    'src/pages/Network.jsx',
    'src/components/MessagingWorkspace.jsx',
    'src/pages/QuizCenter.jsx',
    'src/pages/StudyMaterialsPage.jsx',
    'src/pages/FinancialGuidance.jsx',
    'src/pages/CVBuilder.jsx',
    'src/components/JobBoard.jsx',
  ];

  const broken = [];
  const linkRe = /(?:to|actionUrl)\s*[:=]\s*["'](\/[^"']*)["']|navigate\(\s*["'](\/[^"']*)["']/g;

  for (const rel of filesToAudit) {
    const src = readRel(rel);
    let m;
    while ((m = linkRe.exec(src)) !== null) {
      const target = m[1] || m[2];
      if (!target || target.startsWith('/api/') || target.startsWith('/veernxt_assets') || target.startsWith('/homepage')) continue;
      if (!routeMatches(target, definedRoutes)) {
        broken.push(`${rel} -> ${target}`);
      }
    }
  }
  assert.deepEqual(broken, [], `Dead navigation targets found: ${broken.join('; ')}`);
});

test('Dashboard.jsx: Edit Profile auto-recalculates recommendations & Hub clicks use valid query params', () => {
  const src = readRel('src/pages/Dashboard.jsx');
  assert.ok(src.includes('highestQualification: editFormData.education_level'), 'Edit Profile must sync highestQualification');
  assert.ok(src.includes('stateOfDomicile:'), 'Edit Profile must sync stateOfDomicile');
  assert.ok(src.includes('Auto-recalculate after profile edit failed'), 'Edit Profile must auto-call /api/profile/recommend');
  assert.ok(src.includes('topExam.lc_exam_id || topExam.exam_id'), 'Next Step link should prefer lc_exam_id');
  assert.ok(src.includes('rec.lc_exam_id || rec.exam_id'), 'Top 10 links should prefer lc_exam_id');
});

test('Critical user-facing pages & components have zero undefined variable (no-undef) errors', () => {
  const targets = [
    'src/App.jsx',
    'src/components/Header.jsx',
    'src/components/landing/LandingPage.jsx',
    'src/pages/Dashboard.jsx',
    'src/pages/Profiling.jsx',
    'src/pages/ProfilingResults.jsx',
    'src/pages/QuizCenter.jsx',
    'src/pages/StudyMaterialsPage.jsx',
    'src/pages/Network.jsx',
    'src/pages/FinancialGuidance.jsx',
    'src/pages/CVBuilder.jsx',
    'src/components/JobBoard.jsx',
    'src/components/MessagingWorkspace.jsx',
    'src/components/SecureReader.jsx',
    'src/components/book/reader/PaginatedReader.jsx',
    'src/components/CategoryExplorerPortal.jsx',
    'src/hooks/useExamContent.js',
  ];

  // Run eslint checking strictly for no-undef across all critical user-facing files
  const cmd = `npx eslint ${targets.join(' ')} --rule 'no-undef: error' --format json`;
  let stdout = '';
  try {
    stdout = execSync(cmd, { cwd: ROOT, encoding: 'utf8' });
  } catch (err) {
    stdout = err.stdout || '[]';
  }
  const results = JSON.parse(stdout);
  const undefErrors = [];
  for (const fileRes of results) {
    for (const msg of fileRes.messages || []) {
      if (msg.ruleId === 'no-undef') {
        undefErrors.push(`${path.relative(ROOT, fileRes.filePath)}:${msg.line} ${msg.message}`);
      }
    }
  }
  assert.deepEqual(undefErrors, [], `Undefined reference errors found:\n${undefErrors.join('\n')}`);
});

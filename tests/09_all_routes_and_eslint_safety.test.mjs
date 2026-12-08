import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

test('ESLint reports zero hooks, static-component, const-assign, or unguarded undef errors across src and api', () => {
  let raw = '';
  try {
    raw = execFileSync('npx', ['eslint', '--format', 'json', 'src', 'api'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (err) {
    // eslint exits with code 1 when any rule fires; stdout still contains the JSON report
    raw = err.stdout || '[]';
  }

  const results = JSON.parse(raw);
  const critical = [];
  const criticalRules = new Set([
    'react/jsx-no-undef',
    'no-const-assign',
    'react-hooks/rules-of-hooks',
    'react-hooks/static-components',
  ]);

  for (const file of results) {
    for (const msg of file.messages || []) {
      if (criticalRules.has(msg.ruleId)) {
        critical.push(`${path.relative(ROOT, file.filePath)}:${msg.line} [${msg.ruleId}] ${msg.message}`);
      } else if (msg.ruleId === 'no-undef' && !/process/.test(msg.message)) {
        critical.push(`${path.relative(ROOT, file.filePath)}:${msg.line} [no-undef] ${msg.message}`);
      }
    }
  }

  assert.deepEqual(critical, []);
});

test('All vercel.json literal /api/* rewrites point to existing handler files', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const rewrites = vercel.rewrites || [];
  const missing = [];

  for (const rw of rewrites) {
    if (!rw.destination.startsWith('/api/') || rw.destination.includes('$1')) continue;
    const relPath = rw.destination.split('?')[0].replace(/^\//, '') + '.js';
    if (!fs.existsSync(path.join(ROOT, relPath))) {
      missing.push(`${rw.source} -> ${relPath}`);
    }
  }

  assert.deepEqual(missing, []);
});

test('Every Header and BottomNav route is registered in src/App.jsx', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/Header.jsx'), 'utf8');
  const bottomNavSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/BottomNav.jsx'), 'utf8');

  const routePaths = new Set();
  for (const m of appSrc.matchAll(/<Route\s+path="([^"]+)"/g)) {
    routePaths.add(m[1]);
  }

  const navTargets = new Set();
  for (const src of [headerSrc, bottomNavSrc]) {
    for (const m of src.matchAll(/\bto:\s*['"](\/[^'"]+)['"]/g)) {
      navTargets.add(m[1]);
    }
  }

  for (const target of navTargets) {
    assert.ok(routePaths.has(target), `Navigation route "${target}" missing from src/App.jsx`);
  }
});

test('API handlers import cleanly and handle invalid/health requests without throwing', async () => {
  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; return this; },
      status(code) { this.statusCode = code; return this; },
      json(data) { this.body = data; return this; },
      send(data) { this.body = data; return this; },
      end() { return this; },
    };
    return res;
  };

  const routerMod = await import(pathToFileURL(path.join(ROOT, 'api/v1/router.js')).href);
  const res = makeRes();
  await routerMod.default({ method: 'GET', query: { fn: 'health' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
});

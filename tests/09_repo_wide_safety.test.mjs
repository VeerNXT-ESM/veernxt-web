import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out.sort();
}

test('all api/**/*.js modules import cleanly and route handlers export default function', async () => {
  // Provide benign dummy env vars so top-level SDK clients can initialize during import checks
  process.env.SUPABASE_URL ||= 'https://example.supabase.co';
  process.env.VITE_SUPABASE_URL ||= 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY ||= 'test-anon-key';
  process.env.VITE_SUPABASE_ANON_KEY ||= 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-service-role-key';

  const apiFiles = walkJs(path.join(ROOT, 'api'));
  assert.ok(apiFiles.length > 0, 'expected api/**/*.js files');

  for (const file of apiFiles) {
    const rel = path.relative(ROOT, file);
    const mod = await import(pathToFileURL(file).href);
    if (!rel.startsWith(`api${path.sep}_lib${path.sep}`)) {
      assert.equal(
        typeof mod.default,
        'function',
        `${rel} must export a default handler function`,
      );
    }
  }
});

test('ESLint reports zero critical runtime/structural errors across src/ and api/', () => {
  const CRITICAL_RULES = new Set([
    'react-hooks/rules-of-hooks',
    'react-hooks/static-components',
    'no-const-assign',
    'react/jsx-no-undef',
    'no-unreachable',
    'no-dupe-keys',
  ]);

  let rawJson = '';
  try {
    rawJson = execFileSync(
      'npx',
      ['eslint', 'src', 'api', '--quiet', '--format', 'json'],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 },
    );
  } catch (err) {
    // eslint exits 1 when any error exists; stdout still contains valid JSON
    rawJson = err.stdout || '';
  }

  const results = JSON.parse(rawJson);
  const violations = [];
  for (const file of results) {
    const rel = path.relative(ROOT, file.filePath);
    for (const msg of file.messages) {
      if (!msg.ruleId || CRITICAL_RULES.has(msg.ruleId)) {
        violations.push(`${rel}:${msg.line} [${msg.ruleId || 'parse'}] ${msg.message}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found critical ESLint errors:\n${violations.join('\n')}`,
  );
});

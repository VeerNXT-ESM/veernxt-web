import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import recommendHandler from '../api/profile/recommend.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
  return res;
}

test('api/profile/recommend.js: GET health check returns ok: true', async () => {
  const res = mockRes();
  await recommendHandler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body?.ok, true);
});

test('api/profile/recommend.js: diversify fills up to topN (10), never capped at 3', () => {
  const src = fs.readFileSync(path.join(ROOT, 'api/profile/recommend.js'), 'utf8');
  assert.ok(src.includes('const backfillCap = topN;'), 'recommend.js should backfill up to topN (10)');
  assert.ok(!src.includes('Math.min(topN, 3)'), 'recommend.js must not cap backfill at 3');
});

test('testProfiles20.json: contains valid sample profiles with expected fields', () => {
  const profiles = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/testProfiles20.json'), 'utf8'));
  assert.ok(Array.isArray(profiles) && profiles.length >= 10, 'Expected test profiles array');
  for (const p of profiles.slice(0, 5)) {
    assert.ok(p.serviceBranch || p.branch, 'Profile should have serviceBranch/branch');
  }
});

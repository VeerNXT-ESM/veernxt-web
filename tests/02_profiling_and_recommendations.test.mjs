import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import recommendHandler from '../api/profile/recommend.js';
import {
  ageYears,
  getExamAgeRule,
  computeEffectiveMaxAge,
  QUAL_RANK,
  mapQual,
  normalizeState,
} from '../backend/engine/eligibility.js';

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

function buildProfile(overrides = {}) {
  return {
    fullName: 'Test Candidate',
    dateOfBirth: '1990-05-10',
    gender: 'Male',
    servicePhase: 'Ex-Servicemen (ESM)',
    category: 'General',
    disabilityStatus: 'No',
    stateOfDomicile: 'West Bengal',
    maritalStatus: 'Married',
    email: 'test@example.com',
    mobile: '9876543210',
    serviceBranch: 'Indian Army',
    armCorpsTrade: 'Infantry',
    roleAppointment: 'General Duty',
    totalServiceDuration: '15 years 0 months',
    characterOnDischarge: 'Exemplary',
    specificSkills: ['Security, Weapons and Operational Duties'],
    highestQualification: 'Class 10',
    nccCertification: 'None',
    sportsAchievement: 'None',
    mathInClass12: false,
    heightCm: 172,
    medicalCategory: 'SHAPE-1',
    physicalProficiency: 'Good',
    careerPreferences: ['POLICE_CAPF', 'SSC', 'RAILWAYS', 'GROUP_C'],
    relocation: 'Anywhere in India',
    englishComfort: 'Basic',
    consent: true,
    ...overrides,
  };
}

async function runRecommend(overrides = {}, topN = 10) {
  const profile = buildProfile(overrides);
  const res = mockRes();
  await recommendHandler(
    { method: 'POST', body: profile, query: { topN: String(topN) }, headers: {} },
    res
  );
  assert.equal(res.statusCode, 200, `Expected 200, got ${res.statusCode}: ${JSON.stringify(res.body)}`);
  assert.equal(res.body?.ok, true);
  return { profile, body: res.body };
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

test('exam_master.json: 100% of exams have valid qualification and age rules from intros', () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend/engine/data/exam_master.json'), 'utf8'));
  assert.ok(Array.isArray(data.exams) && data.exams.length >= 1500, 'Expected >= 1500 synced exams');

  for (const ex of data.exams) {
    assert.ok(
      ['10', '12', 'graduate', 'post_graduate'].includes(ex.min_qualification),
      `Invalid min_qualification on ${ex.exam_name}: ${ex.min_qualification}`
    );
    assert.ok(
      ex.no_upper_age_limit === true || (Number.isFinite(ex.max_age) && ex.max_age > ex.min_age),
      `Invalid age range on ${ex.exam_name}: ${ex.min_age}-${ex.max_age}`
    );
    assert.ok(ex.age_relaxation && typeof ex.age_relaxation === 'object', `Missing age_relaxation on ${ex.exam_name}`);
  }

  const byName = (sub) => data.exams.find((e) => e.exam_name.toLowerCase().includes(sub.toLowerCase()));
  assert.equal(byName('UPSC Civil Services (IAS/IPS/IFS)')?.max_age, 32);
  assert.equal(byName('UPSC Civil Services (IAS/IPS/IFS)')?.min_qualification, 'graduate');
  assert.equal(byName('SBI PO (Probationary Officer)')?.max_age, 30);
  assert.equal(byName('IBPS RRB Clerk')?.min_qualification, 'graduate');
  assert.equal(byName('RBI Assistant')?.min_qualification, 'graduate');
  assert.equal(byName('West Bengal Police Wireless Operator')?.min_qualification, '12');
  assert.equal(byName('West Bengal Police Wireless Operator')?.state_ut, 'West Bengal');
  assert.equal(byName('West Bengal Police Sub-Inspector (SI)')?.min_qualification, 'graduate');
  assert.equal(byName('West Bengal Police Sub-Inspector (SI)')?.max_age, 30);
  assert.equal(byName('West Bengal Police Constable')?.min_qualification, '10');
  assert.equal(byName('West Bengal Police Constable')?.max_age, 30);
  assert.equal(byName('UPSC NDA & NA')?.age_relaxation?.esm_mode, 'none');
  assert.equal(byName('Indian Coast Guard Navik')?.max_age, 22);
});

test('Recommendation engine strictly enforces qualification, age, gender, marital, and domicile across diverse personas', async () => {
  // Reset cached exam list so test always reads freshly synced exam_master.json
  delete globalThis.__VEERNXT_EXAM_CACHE;

  const personas = [
    { label: 'WB ESM 36 Class 10 Anywhere', overrides: { stateOfDomicile: 'West Bengal', highestQualification: 'Class 10', dateOfBirth: '1990-05-10', relocation: 'Anywhere in India' } },
    { label: 'WB Agniveer 25 Class 12 Anywhere', overrides: { stateOfDomicile: 'West Bengal', servicePhase: 'Agniveer', totalServiceDuration: '4 years 0 months', highestQualification: 'Class 12', dateOfBirth: '2001-05-10', careerPreferences: ['POLICE_CAPF', 'SSC', 'BANKING'], relocation: 'Anywhere in India' } },
    { label: 'WB ESM 46 Class 10 Home State', overrides: { stateOfDomicile: 'West Bengal', highestQualification: 'Class 10', dateOfBirth: '1980-05-10', relocation: 'Home State', careerPreferences: ['POLICE_CAPF', 'GROUP_C'] } },
    { label: 'WB ESM 36 Graduate Anywhere', overrides: { stateOfDomicile: 'West Bengal', highestQualification: 'Graduate', dateOfBirth: '1990-05-10', careerPreferences: ['POLICE_CAPF', 'SSC', 'BANKING', 'CIVIL_SERVICES'], relocation: 'Anywhere in India' } },
    { label: 'UP Ex-CAPF 42 Graduate Anywhere', overrides: { stateOfDomicile: 'Uttar Pradesh', servicePhase: 'Paramilitary / CAPF', highestQualification: 'Graduate', dateOfBirth: '1984-05-10', careerPreferences: ['POLICE_CAPF', 'SSC', 'CIVIL_SERVICES', 'BANKING'], relocation: 'Anywhere in India' } },
    { label: 'MH Agniveer 23 Female Class 12 Neighbors', overrides: { stateOfDomicile: 'Maharashtra', gender: 'Female', maritalStatus: 'Single', servicePhase: 'Agniveer', totalServiceDuration: '4 years 0 months', highestQualification: 'Class 12', dateOfBirth: '2003-05-10', relocation: 'Home State & Neighbors' } },
    { label: 'KA ESM 38 Graduate Anywhere', overrides: { stateOfDomicile: 'Karnataka', highestQualification: 'Graduate', dateOfBirth: '1988-05-10', careerPreferences: ['POLICE_CAPF', 'SSC', 'BANKING', 'GROUP_C'], relocation: 'Anywhere in India' } },
    { label: 'KL ESM 35 Class 12 Anywhere', overrides: { stateOfDomicile: 'Kerala', highestQualification: 'Class 12', dateOfBirth: '1991-05-10', careerPreferences: ['POLICE_CAPF', 'SSC', 'RAILWAYS', 'GROUP_C'], relocation: 'Anywhere in India' } },
    { label: 'RJ ESM 34 Post-Graduate Anywhere', overrides: { stateOfDomicile: 'Rajasthan', highestQualification: 'Post-Graduate', dateOfBirth: '1992-05-10', careerPreferences: ['CIVIL_SERVICES', 'TEACHING', 'BANKING', 'SSC'], relocation: 'Anywhere in India' } },
  ];

  const master = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend/engine/data/exam_master.json'), 'utf8'));
  const byId = new Map(master.exams.map((e) => [e.exam_id, e]));

  for (const { label, overrides } of personas) {
    const { profile, body } = await runRecommend(overrides, 10);
    const recs = body.recommendations;
    assert.ok(recs.length > 0, `${label}: expected at least 1 recommendation`);

    const userQualRank = QUAL_RANK[mapQual(profile.highestQualification)];
    const userAge = ageYears(profile.dateOfBirth);
    const userStateNorm = normalizeState(profile.stateOfDomicile);

    const seenExamIds = new Set();
    for (const r of recs) {
      const fullExam = byId.get(r.exam_id);
      assert.ok(fullExam, `${label}: exam_id ${r.exam_id} missing from master`);

      // No duplicate exam_ids
      assert.ok(!seenExamIds.has(r.exam_id), `${label}: duplicate exam_id ${r.exam_id}`);
      seenExamIds.add(r.exam_id);

      // Qualification strictly respected
      const needRank = QUAL_RANK[fullExam.min_qualification];
      assert.ok(
        userQualRank >= needRank,
        `${label}: recommended ${r.exam_name} (needs ${fullExam.min_qualification}) to ${profile.highestQualification}`
      );

      // Age strictly respected
      const rule = getExamAgeRule(fullExam);
      assert.ok(
        !rule.min || userAge >= rule.min - 0.25,
        `${label}: age ${userAge.toFixed(1)} below min ${rule.min} for ${r.exam_name}`
      );
      if (!rule.noUpperLimit) {
        const effMax = computeEffectiveMaxAge(profile, rule);
        assert.ok(
          effMax === null || userAge <= effMax,
          `${label}: age ${userAge.toFixed(1)} exceeds effMax ${effMax} for ${r.exam_name}`
        );
      }

      // Domicile strictly respected
      if (r.level === 'state' || r.level === 'ut') {
        assert.equal(
          normalizeState(r.state_ut),
          userStateNorm,
          `${label}: state exam ${r.exam_name} (${r.state_ut}) shown to ${profile.stateOfDomicile}`
        );
      }

      // Gender & marital strictly respected
      if (fullExam.gender_restriction === 'Male') assert.notEqual(profile.gender, 'Female');
      if (fullExam.gender_restriction === 'Female') assert.notEqual(profile.gender, 'Male');
      if (fullExam.marital_restriction === 'Single') assert.notEqual(profile.maritalStatus, 'Married');
    }
  }
});

test('50-50 Central & State mix for West Bengal, Maharashtra, Karnataka, Kerala when open to both', async () => {
  delete globalThis.__VEERNXT_EXAM_CACHE;

  for (const state of ['West Bengal', 'Maharashtra', 'Karnataka', 'Kerala']) {
    const { body } = await runRecommend({
      stateOfDomicile: state,
      highestQualification: 'Graduate',
      dateOfBirth: '1990-05-10',
      relocation: 'Anywhere in India',
      careerPreferences: ['POLICE_CAPF', 'SSC', 'BANKING', 'CIVIL_SERVICES'],
    }, 10);

    const central = body.recommendations.filter((r) => r.level === 'central').length;
    const stateCount = body.recommendations.filter((r) => r.level === 'state' || r.level === 'ut').length;
    assert.equal(central, 5, `${state}: expected 5 Central exams in 50-50 mix, got ${central}`);
    assert.equal(stateCount, 5, `${state}: expected 5 State exams in 50-50 mix, got ${stateCount}`);
  }
});

test('Home State only prioritizes Home State exams before any Central backfill', async () => {
  delete globalThis.__VEERNXT_EXAM_CACHE;

  const { body } = await runRecommend({
    stateOfDomicile: 'West Bengal',
    highestQualification: 'Graduate',
    dateOfBirth: '1990-05-10',
    relocation: 'Home State',
    careerPreferences: ['POLICE_CAPF', 'GROUP_C', 'CIVIL_SERVICES'],
  }, 10);

  const stateCount = body.recommendations.filter((r) => r.level === 'state' || r.level === 'ut').length;
  assert.ok(stateCount >= 8, `Expected Home State only to strongly prioritize West Bengal exams, got ${stateCount}/10`);
  // All state exams should come BEFORE any central backfill
  let seenCentral = false;
  for (const r of body.recommendations) {
    if (r.level === 'central') seenCentral = true;
    else assert.equal(seenCentral, false, 'State exam appeared after Central backfill in Home State mode');
  }
});

test('Deduplication prevents near-duplicate exams (e.g. WB Police Constable & West Bengal Police Constable)', async () => {
  delete globalThis.__VEERNXT_EXAM_CACHE;

  const { body } = await runRecommend({
    stateOfDomicile: 'West Bengal',
    highestQualification: 'Graduate',
    dateOfBirth: '1990-05-10',
    relocation: 'Anywhere in India',
    careerPreferences: ['POLICE_CAPF', 'SSC', 'BANKING', 'CIVIL_SERVICES'],
  }, 10);

  const wbConstables = body.recommendations.filter((r) => /police\s+constable/i.test(r.exam_name));
  const wbSIs = body.recommendations.filter((r) => /police\s+(?:sub[\s-]*inspector|si)\b/i.test(r.exam_name));
  assert.ok(wbConstables.length <= 1, `Duplicate WB Police Constable found: ${wbConstables.map(x => x.exam_name)}`);
  assert.ok(wbSIs.length <= 1, `Duplicate WB Police SI found: ${wbSIs.map(x => x.exam_name)}`);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkEligibility, inferState } from '../backend/engine/eligibility.js';
import recommendHandler from '../api/profile/recommend.js';
import {
  isJobStateCompatible,
  scoreJobsForProfile,
  matchJobsV2ForRecommendations,
  getTop10RecommendedJobs,
} from '../src/lib/jobMatcher.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const UTTARAKHAND_PROFILE = {
  fullName: 'Gargi Veteran',
  dateOfBirth: '1997-05-15',
  gender: 'Female',
  servicePhase: 'Serving Personnel',
  category: 'General',
  disabilityStatus: 'No',
  stateOfDomicile: 'Uttarakhand',
  district: 'Dehradun',
  maritalStatus: 'Single',
  email: 'gargi@example.com',
  mobile: '9876543210',
  serviceBranch: 'Indian Navy',
  rank: 'Leading',
  armCorpsTrade: 'NAVAL MEDICAL BRANCH',
  roleAppointment: 'Sick Berth Attendant (SBA)',
  totalServiceDuration: '4-8 years',
  militaryCourses: [],
  characterOnDischarge: 'Exemplary',
  specificSkills: ['Medical', 'First Aid', 'Administration'],
  highestQualification: 'Graduate',
  nccCertification: 'None',
  sportsAchievement: 'None',
  mathInClass12: false,
  heightCm: 162,
  medicalCategory: 'SHAPE-1',
  physicalProficiency: 'Good',
  careerPreferences: ['AGRICULTURE', 'METRO', 'PRIVATE', 'ENTREPRENEURSHIP'],
  relocation: 'Home State',
  englishComfort: 'Fluent',
  consent: true,
};

test('Bug 9: inferState & checkEligibility reject other-state city metro exams for Uttarakhand domicile', () => {
  const cityMetros = [
    { exam_name: 'Kanpur Metro Recruitment', conducting_body: 'UPMRCL', expectedState: 'Uttar Pradesh' },
    { exam_name: 'Noida Metro Recruitment', conducting_body: 'NMRC', expectedState: 'Uttar Pradesh' },
    { exam_name: 'Ahmedabad Metro Recruitment', conducting_body: 'GMRC', expectedState: 'Gujarat' },
    { exam_name: 'Pune Metro Recruitment', conducting_body: 'MahaMetro', expectedState: 'Maharashtra' },
    { exam_name: 'Kochi Metro Recruitment', conducting_body: 'KMRL', expectedState: 'Kerala' },
    { exam_name: 'Chennai Metro Recruitment', conducting_body: 'CMRL', expectedState: 'Tamil Nadu' },
  ];

  for (const m of cityMetros) {
    assert.equal(
      inferState(m.exam_name, m.conducting_body, null),
      m.expectedState,
      `inferState should detect ${m.expectedState} for ${m.exam_name}`,
    );
    const elig = checkEligibility(UTTARAKHAND_PROFILE, {
      exam_name: m.exam_name,
      conducting_body: m.conducting_body,
      career_track: 'METRO',
      min_qualification: 'graduate',
    });
    assert.equal(elig.eligible, false, `${m.exam_name} must NOT be eligible for Uttarakhand domicile`);
  }
});

test('Bug 9b: inferState catches ALL Northeast states & UTs across all 1,629 exams in exam_master.json', () => {
  const raw = JSON.parse(read('backend/engine/data/exam_master.json'));
  const ALL_NE_UT_RE = /\b(manipur|mizoram|mzjs|meghalaya|tripura|tpsc|trbt|nagaland|npsc|arunachal|sikkim|spsc|daman|diu|dadra|nagar\s*haveli)\b/i;

  const missed = [];
  for (const ex of raw.exams) {
    const st = inferState(ex.exam_name, ex.conducting_body, ex.state_ut);
    if (!st && ALL_NE_UT_RE.test(`${ex.exam_name} ${ex.conducting_body || ''}`)) {
      missed.push(`${ex.exam_name} (${ex.conducting_body})`);
    }
  }
  assert.deepEqual(missed, [], `Northeast/UT exams must never default to All India:\n${missed.join('\n')}`);

  // Specific regression cases from QA screenshots
  const manipurElig = checkEligibility(UTTARAKHAND_PROFILE, {
    exam_name: 'Contract Lecturers/GTs',
    conducting_body: 'Department of Education, Manipur',
    career_track: 'TEACHING',
    min_qualification: 'graduate',
  });
  assert.equal(manipurElig.eligible, false, 'Manipur exam must be rejected for Uttarakhand domicile');

  const mizoramElig = checkEligibility(UTTARAKHAND_PROFILE, {
    exam_name: 'Mizoram High Court',
    conducting_body: 'MZJS',
    career_track: 'JUDICIARY',
    min_qualification: 'graduate',
  });
  assert.equal(mizoramElig.eligible, false, 'Mizoram High Court must be rejected for Uttarakhand domicile');
});

test('Bug 9: POST /api/profile/recommend excludes other-state metros and diversifies beyond METRO', async () => {
  let statusCode = 0;
  let payload = null;
  const req = {
    method: 'POST',
    query: { topN: '10' },
    headers: {},
    body: UTTARAKHAND_PROFILE,
  };
  const res = {
    status(code) { statusCode = code; return this; },
    json(data) { payload = data; return this; },
  };

  await recommendHandler(req, res);
  assert.equal(statusCode, 200);
  assert.equal(payload?.ok, true);

  const recs = payload.recommendations || [];
  assert.ok(recs.length > 0, 'should return recommendations');

  for (const r of recs) {
    assert.doesNotMatch(
      r.exam_name,
      /\b(Kanpur|Noida|Ahmedabad|Pune|Kochi|Chennai|Jaipur|Kolkata|Hyderabad|Nagpur|Mumbai)\s+Metro\b/i,
      `Other-state metro "${r.exam_name}" must not appear for Uttarakhand Home State user`,
    );
  }

  const metroCount = recs.filter((r) => /metro/i.test(`${r.career_track} ${r.exam_name}`)).length;
  assert.ok(
    metroCount < recs.length,
    `METRO should not monopolize all ${recs.length} slots when 4 preferences are chosen (got ${metroCount} metro)`,
  );
});

test('Bug 8: matchJobsV2ForRecommendations & getTop10RecommendedJobs exclude Gujarat/Haryana/Punjab Govt Jobs for Uttarakhand user', () => {
  const sampleJobs = [
    {
      id: 'guj-1',
      title: 'Gujarat Govt Jobs',
      career_track: 'BANKING',
      ai_description: 'The Government of Gujarat invites applications including metro rail, railway, banks, police, education.',
      tags: ['govt_job'],
    },
    {
      id: 'har-1',
      title: 'Haryana Govt Jobs',
      career_track: 'BANKING',
      ai_description: 'The Haryana Government invites applications including Railway Group D, metro rail, police.',
      tags: ['govt_job'],
    },
    {
      id: 'pun-1',
      title: 'Punjab Govt Jobs',
      career_track: 'BANKING',
      ai_description: 'The Punjab Government is inviting applications including metro, railway, banks.',
      tags: ['govt_job'],
    },
    {
      id: 'uk-1',
      title: 'Uttarakhand Forest Guard Recruitment 2026',
      career_track: 'AGRICULTURE',
      location: 'Uttarakhand',
      ai_description: 'Uttarakhand Forest Department invites applications for Forest Guard with ESM quota.',
      tags: ['ex_servicemen_job'],
    },
    {
      id: 'cci-1',
      title: 'Cotton Corporation of India (CCI) Recruitment 2026',
      career_track: 'AGRICULTURE',
      location: 'All India',
      ai_description: 'CCI All India recruitment for Management Trainee and Junior Assistant.',
      tags: ['ex_servicemen_job'],
    },
  ];

  const fakeRecs = [
    { exam_id: 'e1', exam_name: 'Pune Metro Recruitment', conducting_body: 'MahaMetro', career_track: 'METRO' },
  ];

  const matched = matchJobsV2ForRecommendations(sampleJobs, fakeRecs, UTTARAKHAND_PROFILE);
  const titles = matched.map((j) => j.title);
  assert.ok(!titles.includes('Gujarat Govt Jobs'), 'Gujarat Govt Jobs must be excluded');
  assert.ok(!titles.includes('Haryana Govt Jobs'), 'Haryana Govt Jobs must be excluded');
  assert.ok(!titles.includes('Punjab Govt Jobs'), 'Punjab Govt Jobs must be excluded');
  assert.ok(titles.includes('Uttarakhand Forest Guard Recruitment 2026'), 'Home state job must be included');

  const top10 = getTop10RecommendedJobs(sampleJobs, fakeRecs, UTTARAKHAND_PROFILE);
  assert.equal(top10.length, 10);
  assert.ok(top10.every((j) => !/Gujarat|Haryana|Punjab/i.test(j.title)));
});

test('Bug 7: scoreJobsForProfile excludes Bihar BPSC jobs for Uttarakhand user', () => {
  const boardJobs = [
    { id: '1', title: 'BPSC Auditor Pre OMR Sheet 2026', body: 'BPSC', careerTrack: 'STATE_GOVT' },
    { id: '2', title: 'BPSC School Teacher TRE 4.0 Online Form 2026', body: 'BPSC', careerTrack: 'TEACHING' },
    { id: '3', title: 'Uttarakhand Subordinate Forest Officer 2026', body: 'UKSSSC', careerTrack: 'AGRICULTURE' },
    { id: '4', title: 'Cotton Corporation of India Recruitment 2026', body: 'CCI', careerTrack: 'AGRICULTURE' },
  ];

  const scored = scoreJobsForProfile(boardJobs, UTTARAKHAND_PROFILE);
  const titles = scored.map((j) => j.title);
  assert.ok(!titles.some((t) => /BPSC/i.test(t)), 'Bihar BPSC jobs must be excluded for Uttarakhand user');
  assert.ok(titles.includes('Uttarakhand Subordinate Forest Officer 2026'));
});

test('Bug 2: QuizCenter excludes West Bengal mocks for Uttarakhand user', () => {
  assert.equal(
    isJobStateCompatible({ title: 'West Bengal Police Constable Mock Test 02', body: 'West Bengal Police' }, UTTARAKHAND_PROFILE),
    false,
  );
  assert.equal(
    isJobStateCompatible({ title: 'Uttarakhand Police SI Mock Test 01', body: 'Uttarakhand Police' }, UTTARAKHAND_PROFILE),
    true,
  );
  assert.equal(
    isJobStateCompatible({ title: 'SSC GD Constable Full Mock Test 01', body: 'SSC' }, UTTARAKHAND_PROFILE),
    true,
  );

  const quizSrc = read('src/pages/QuizCenter.jsx');
  assert.match(quizSrc, /isJobStateCompatible/);
  assert.match(quizSrc, /preferred_states, raw_profile_data/);
});

test('Bug 1, 3, 4, 5, 6, 10: structural guards for Study Guides, Central GS, Book Index, Messaging, and Hero buttons', () => {
  // Bug 1: ExamPrepSection queries lc_exam_resource_map & lc_exam_legacy_map
  const prSrc = read('src/pages/ProfilingResults.jsx');
  assert.match(prSrc, /lc_exam_resource_map/);
  assert.match(prSrc, /lc_exam_legacy_map/);

  // Bug 10: Hero buttons reflect activeTab dynamically (not hardcoded pr-btn-gold)
  assert.match(prSrc, /className=\{activeTab === 'jobs' \? 'pr-btn-gold' : 'pr-btn-glass'\}/);
  assert.match(prSrc, /className=\{activeTab === 'exams' \? 'pr-btn-gold' : 'pr-btn-glass'\}/);

  // Bug 3: StudyMaterialsPage delegates to buildAlignedBooksForExam which never synthesizes Central GS
  const smpSrc = read('src/pages/StudyMaterialsPage.jsx');
  const alignSrc = read('src/lib/studyMaterialsAlign.js');
  assert.match(smpSrc, /buildAlignedBooksForExam/);
  assert.match(alignSrc, /NON_EXISTENT_CENTRAL_GS_RE/);

  // Bug 4: PaginatedReader prepends interactive Book Index / Table of Contents
  const readerSrc = read('src/components/book/reader/PaginatedReader.jsx');
  assert.match(readerSrc, /isIndexLeaf/);
  assert.match(readerSrc, /Table of Contents/);

  // Bug 5 & 6: Header tracks live unread messages; MessagingWorkspace does not auto-open first chat
  const headerSrc = read('src/components/Header.jsx');
  assert.match(headerSrc, /unreadMsgCount/);
  assert.match(headerSrc, /veernxt:messages-read/);
  assert.doesNotMatch(headerSrc, /label:\s*'Messages'[^}]*badge:\s*'#fbbf24'/);

  const msgSrc = read('src/components/MessagingWorkspace.jsx');
  assert.doesNotMatch(msgSrc, /else if \(resolvedRecipients\.length > 0\)\s*\{\s*setSelectedRecipient\(resolvedRecipients\[0\]\)/);
  assert.match(msgSrc, /veernxt:messages-read/);
});

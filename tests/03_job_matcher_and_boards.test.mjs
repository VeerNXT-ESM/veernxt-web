import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  scoreJobsForProfile,
  matchJobsV2ForRecommendations,
  getRecommendedCivilianRoles,
  getTop10RecommendedJobs,
} from '../src/lib/jobMatcher.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('scoreJobsForProfile: selecting AGRICULTURE does not treat NURSING/POLICE_CAPF as career preference match', () => {
  const profile = {
    careerPreferences: ['AGRICULTURE', 'PRIVATE', 'ENTREPRENEURSHIP'],
    stateOfDomicile: 'Uttarakhand',
    highestQualification: 'Graduate',
  };
  const jobs = [
    { id: '1', title: 'AIIMS NORCET Nursing Officer', careerTrack: 'NURSING', body: 'AIIMS' },
    { id: '2', title: 'Haryana Police SPO', careerTrack: 'POLICE_CAPF', body: 'Haryana Police' },
    { id: '3', title: 'Uttarakhand Forest & Agriculture Supervisor', careerTrack: 'AGRICULTURE', body: 'Uttarakhand Forest Dept' },
    { id: '4', title: 'Uttarakhand Police Constable', careerTrack: 'POLICE_CAPF', body: 'Uttarakhand Police' },
  ];
  const scored = scoreJobsForProfile(jobs, profile);
  const agri = scored.find((j) => j.id === '3');
  const nurse = scored.find((j) => j.id === '1');
  const haryanaPolice = scored.find((j) => j.id === '2');
  const ukPolice = scored.find((j) => j.id === '4');

  assert.equal(haryanaPolice, undefined, 'Other-state Haryana Police job must be excluded for Uttarakhand domicile');
  assert.ok(agri._matchScore > nurse._matchScore, 'Agriculture job must outrank unrelated Nursing job');
  assert.ok(agri._matchScore > ukPolice._matchScore, 'Agriculture job must outrank unrelated Police job');
  assert.ok(!nurse._matchReasons.includes('Matches your career preference'), 'Nursing must not claim career preference match');
});

test('matchJobsV2ForRecommendations: excludes other states state-specific jobs when user has selected state', () => {
  const profile = {
    stateOfDomicile: 'Uttarakhand',
    careerPreferences: ['AGRICULTURE'],
  };
  const liveJobs = [
    { job_id: 'up-1', title: 'Uttar Pradesh Govt Jobs', location: 'Uttar Pradesh', career_track: 'STATE_GOVT' },
    { job_id: 'gj-1', title: 'Gujarat Govt Jobs', location: 'Gujarat', career_track: 'STATE_GOVT' },
    { job_id: 'uk-1', title: 'Uttarakhand Forest Guard', location: 'Uttarakhand', career_track: 'AGRICULTURE' },
    { job_id: 'ai-1', title: 'Central Warehousing All India', location: 'All India', career_track: 'AGRICULTURE' },
  ];
  const recs = [{ exam_id: 'uk-forest', exam_name: 'Uttarakhand Forest Guard', career_track: 'AGRICULTURE' }];
  const matched = matchJobsV2ForRecommendations(liveJobs, recs, profile);
  const titles = matched.map((m) => m.title);
  assert.ok(!titles.includes('Uttar Pradesh Govt Jobs'), 'Should exclude UP state job for Uttarakhand user');
  assert.ok(!titles.includes('Gujarat Govt Jobs'), 'Should exclude Gujarat state job for Uttarakhand user');
  assert.ok(titles.includes('Uttarakhand Forest Guard'), 'Should include Uttarakhand job');
  assert.ok(titles.includes('Central Warehousing All India'), 'Should include All India job');
});

test('getRecommendedCivilianRoles & getTop10RecommendedJobs: surface AGRICULTURE, PRIVATE, ENTREPRENEURSHIP roles', () => {
  const profile = {
    careerPreferences: ['AGRICULTURE', 'PRIVATE', 'ENTREPRENEURSHIP'],
    stateOfDomicile: 'Uttarakhand',
  };
  const roles = getRecommendedCivilianRoles(profile);
  const tracks = roles.map((r) => r.career_track);
  assert.ok(tracks.includes('AGRICULTURE'), 'Expected AGRICULTURE role');
  assert.ok(tracks.includes('PRIVATE'), 'Expected PRIVATE role');
  assert.ok(tracks.includes('ENTREPRENEURSHIP'), 'Expected ENTREPRENEURSHIP role');

  const top10 = getTop10RecommendedJobs([], [], profile);
  assert.equal(top10.length, 10, 'Top recommended jobs should return 10 items');
});

test('JobBoard.jsx: JobDetailPanel receives fitPanel and setFitPanel props', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/JobBoard.jsx'), 'utf8');
  assert.ok(src.includes('fitPanel={fitPanel}'), 'JobDetailPanel call must pass fitPanel');
  assert.ok(src.includes('setFitPanel={setFitPanel}'), 'JobDetailPanel call must pass setFitPanel');
});

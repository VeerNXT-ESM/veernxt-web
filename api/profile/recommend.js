/**
 * POST /api/profile/recommend
 * 
 * Merged profiling engine — runs eligibility + scoring directly
 * as a Vercel serverless function. No Render dependency.
 * 
 * Body: Profile JSON matching profileSchema (Sections A-G)
 * Query: ?topN=10&live=false
 */

import Joi from 'joi';
import { createClient } from '@supabase/supabase-js';
import { checkEligibility, normalizeState, inferState, getExamAgeRule, computeEffectiveMaxAge } from '../../backend/engine/eligibility.js';
import { scoreExam } from '../../backend/engine/scoring.js';
import { resolvePoints, buildIdempotencyKey } from '../../backend/points/pointsCatalog.js';

// --- Profile validation schema ---
export const profileSchema = Joi.object({
  fullName: Joi.string().min(2).required(),
  dateOfBirth: Joi.date().iso().required(),
  gender: Joi.string().valid('Male', 'Female', 'Other').allow('', null).default('Male'),
  servicePhase: Joi.string().allow('', null).default('Agniveer'),
  category: Joi.string().valid('General', 'OBC', 'SC', 'ST', 'EWS').required(),
  disabilityStatus: Joi.string().valid('No', 'Yes').default('No').allow('', null),
  disabilityType: Joi.string().valid('Locomotor', 'Visual', 'Hearing', 'Intellectual', 'Multiple', 'Other').allow('', null).default(null),
  disabilityPercentage: Joi.string().valid('40-49%', '50-69%', '70-100%').allow('', null).default(null),
  stateOfDomicile: Joi.string().required(),
  district: Joi.string().allow('', null).default(''),
  maritalStatus: Joi.string().valid('Single', 'Married').required(),
  email: Joi.string().email().required(),
  mobile: Joi.string().pattern(/^[0-9+\-\s]{7,15}$/).required(),

  serviceBranch: Joi.string().allow('', null).required(),
  rank: Joi.string().allow('', null).default(''),
  armCorpsTrade: Joi.string().required(),
  roleAppointment: Joi.string().required(),
  totalServiceDuration: Joi.string().required(),
  militaryCourses: Joi.array().items(Joi.string()).default([]),
  characterOnDischarge: Joi.string().valid('Exemplary', 'Very Good', 'Good').required(),
  specificSkills: Joi.array().items(Joi.string()).default([]),
  otherSkill: Joi.string().allow('', null).default(''),

  highestQualification: Joi.string().valid('Class 10', 'Class 12', 'Graduate', 'Post-Graduate').required(),
  completedDuringService: Joi.boolean().default(false),
  nccCertification: Joi.string().valid('None', 'A Certificate', 'B Certificate', 'C Certificate').default('None'),
  sportsAchievement: Joi.string().valid('None', 'District', 'State', 'National', 'International/Services').default('None'),
  mathInClass12: Joi.boolean().default(false),

  heightCm: Joi.number().min(100).max(250).required(),
  weightKg: Joi.number().min(30).max(200).allow(null).default(null),
  chestCm: Joi.number().allow(null).default(null),
  chestExpansion: Joi.number().allow(null).default(null),
  vision: Joi.string().allow('', null).default(''),
  colourBlind: Joi.boolean().default(false),
  medicalCategory: Joi.string().default('SHAPE-1'),
  physicalProficiency: Joi.string().valid('Excellent', 'Good', 'Satisfactory').default('Good'),

  careerPreferences: Joi.array().items(Joi.string()).min(1).required(),
  relocation: Joi.string().valid('Home District', 'Home State', 'Home State & Neighbors', 'Anywhere in India').default('Home State'),
  englishComfort: Joi.string().valid('Basic', 'Intermediate', 'Fluent').default('Basic'),

  financialGoals: Joi.array().items(Joi.string()).default([]),
  sewaNidhiInterests: Joi.array().items(Joi.string()).default([]),
  consent: Joi.boolean().default(true),
});

// --- Fetch exams from Supabase with pre-filtering for scalability ---
// Cache the full exam list once per warm invocation, then JS-filter per profile.
let SUPABASE_CLIENT = null;

function getSupabaseClient() {
  if (SUPABASE_CLIENT) return SUPABASE_CLIENT;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars');
  SUPABASE_CLIENT = createClient(url, key, { auth: { persistSession: false } });
  return SUPABASE_CLIENT;
}

async function loadAllExams() {
  if (globalThis.__VEERNXT_EXAM_CACHE && globalThis.__VEERNXT_EXAM_CACHE.length > 0) {
    return globalThis.__VEERNXT_EXAM_CACHE;
  }

  // 1. First try reading local exam_master.json if available (fastest, 0 Supabase Disk I/O)
  try {
    const fs = await import('fs');
    const path = await import('path');
    const { fileURLToPath } = await import('url');
    const localDir = path.dirname(fileURLToPath(import.meta.url));
    const localPath = path.resolve(localDir, '../../backend/engine/data/exam_master.json');
    if (fs.existsSync(localPath)) {
      const raw = JSON.parse(fs.readFileSync(localPath, 'utf-8'));
      if (raw.exams && raw.exams.length > 0) {
        globalThis.__VEERNXT_EXAM_CACHE = raw.exams.map((row) => {
          const inferredState = row.state_ut || (row.level === 'central' ? null : inferState(row.exam_name, row.conducting_body, row.state_ut));
          let level = row.level || null;
          if (inferredState) {
            const isUT = /delhi|chandigarh|lakshadweep|puducherry|andaman|ladakh|jammu|dadra|daman/i.test(inferredState);
            level = isUT ? 'ut' : 'state';
          } else if (!level) {
            level = 'central';
          }
          const normalizedTrack = row.canonical_track || canonicalizeExamTrack(row);
          return {
            ...row,
            career_track: normalizedTrack,
            state_ut: inferredState,
            level,
            domicile_required: Boolean(inferredState) || Boolean(row.domicile_required),
          };
        });
        console.log(`[recommend] Loaded ${globalThis.__VEERNXT_EXAM_CACHE.length} exams from local exam_master.json.`);
        return globalThis.__VEERNXT_EXAM_CACHE;
      }
    }
  } catch (_) {
    // Continue to Supabase if local file is unavailable (e.g. bundle environment)
  }

  // 2. Fetch from Supabase with minimal columns to minimize memory & Disk I/O
  try {
    const client = getSupabaseClient();
    console.log('[recommend] Loading exams from Supabase (lean columns)...');
    let rows = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data, error } = await client
        .from('exams')
        .select('exam_id, exam_name, conducting_body, career_track, state_ut, base_url, is_state_specific, metadata')
        .range(from, from + pageSize - 1);
      if (error) {
        const brief = (error.message || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
        throw new Error(`Failed to fetch exams: ${brief}`);
      }
      rows = rows.concat(data);
      if (data.length < pageSize) break;
      from += pageSize;
    }
    globalThis.__VEERNXT_EXAM_CACHE = rows.map(row => {
      const meta = row.metadata || {};
      const inferredState = row.state_ut || (meta.level === 'central' ? null : inferState(row.exam_name, row.conducting_body, row.state_ut));
      let level = meta.level || null;
      if (inferredState) {
        const isUT = /delhi|chandigarh|lakshadweep|puducherry|andaman|ladakh|jammu|dadra|daman/i.test(inferredState);
        level = isUT ? 'ut' : 'state';
      } else if (!level) {
        level = 'central';
      }
      const merged = {
        ...meta,
        exam_id: row.exam_id,
        exam_name: row.exam_name,
        conducting_body: row.conducting_body,
        career_track: meta.canonical_track || row.career_track,
        state_ut: inferredState,
        website: row.base_url || meta.website || null,
        level,
        domicile_required: Boolean(inferredState) || Boolean(row.is_state_specific) || Boolean(meta.domicile_required),
      };
      merged.career_track = meta.canonical_track || canonicalizeExamTrack(merged);
      return merged;
    });
    console.log(`[recommend] Cached ${globalThis.__VEERNXT_EXAM_CACHE.length} exams from database.`);
    return globalThis.__VEERNXT_EXAM_CACHE;
  } catch (err) {
    const briefErr = (err.message || '').slice(0, 150);
    console.warn('[recommend] Supabase fetch failed:', briefErr);
    if (globalThis.__VEERNXT_EXAM_CACHE && globalThis.__VEERNXT_EXAM_CACHE.length > 0) {
      return globalThis.__VEERNXT_EXAM_CACHE;
    }
    throw err;
  }
}

// Qualification rank map (mirrors eligibility.js QUAL_RANK)
const QUAL_RANK_MAP = { 'Class 10': 1, 'Class 12': 2, 'Graduate': 3, 'Post-Graduate': 4 };
const QUAL_DB_RANK = { '10': 1, '12': 2, 'graduate': 3, 'post_graduate': 4 };

/**
 * Returns the subset of exams that CANNOT be ruled out by fast JS checks.
 * This is not the full eligibility logic — checkEligibility() still runs after —
 * but it drops the largest bulk of ineligible exams before the scoring loop.
 */
async function fetchPreFilteredExams(profile) {
  const allExams = await loadAllExams();
  const userQualRank = QUAL_RANK_MAP[profile.highestQualification] || 0;
  const isNonSHAPE1 = profile.medicalCategory && profile.medicalCategory !== 'SHAPE-1';
  const wantsAnyState = profile.relocation === 'Anywhere in India';
  const userState = normalizeState(profile.stateOfDomicile || '');

  const prefs = profile.careerPreferences || [];
  const wantsStateOnly = prefs.some(p => /\bstate\s*gov/i.test(String(p))) && !prefs.some(p => /\bcentral\s*gov/i.test(String(p)));
  const wantsCentralOnly = prefs.some(p => /\bcentral\s*gov/i.test(String(p))) && !prefs.some(p => /\bstate\s*gov/i.test(String(p)));

  return allExams.filter(exam => {
    // 1. Qualification pre-filter: drop exams whose requirement exceeds user's level
    const needRank = QUAL_DB_RANK[exam.min_qualification] || 0;
    if (needRank && userQualRank < needRank) return false;

    // 2. Physical pre-filter: drop physical-required exams if user is non-SHAPE-1
    if (isNonSHAPE1 && exam.physical_required) return false;

    // 3. Domicile pre-filter: State/UT exams are strictly for candidates from that state/UT.
    const effectiveState = exam.state_ut || (exam.level === 'central' ? null : inferState(exam.exam_name, exam.conducting_body, null));
    if (effectiveState) {
      if (normalizeState(effectiveState) !== userState) return false;
    }

    // 4. Explicit legacy level preference pre-filter
    if (wantsStateOnly && !wantsAnyState && exam.level === 'central') return false;
    if (wantsCentralOnly && (exam.level === 'state' || exam.level === 'ut')) return false;

    return true;
  });
}

function summariseProfile(p) {
  return {
    name: p.fullName,
    branch: p.serviceBranch,
    trade: p.armCorpsTrade,
    qualification: p.highestQualification,
    domicile: p.stateOfDomicile,
    character: p.characterOnDischarge,
    preferences: p.careerPreferences,
  };
}

// Buckets checkEligibility()'s human-readable rejection reasons (which were
// previously computed and then discarded — only the count reached the
// client) into a small set of actionable "skill gap" categories for the
// results page. Real, data-derived signal from the actual exam pool, not a
// fabricated score.
function summariseSkillGaps(rejected, userQualification) {
  let qualificationCount = 0;
  let domicileCount = 0;
  let physicalCount = 0;

  for (const { reasons } of rejected) {
    for (const reason of reasons) {
      if (reason.startsWith('needs ')) qualificationCount += 1;
      else if (reason.startsWith('state-only exam') || reason === 'state of domicile missing') domicileCount += 1;
      else if (reason.startsWith('physical')) physicalCount += 1;
    }
  }

  const gaps = [];
  if (qualificationCount > 0) {
    gaps.push({
      label: 'Qualification Gap',
      detail: `${qualificationCount} exam${qualificationCount === 1 ? '' : 's'} you're currently ineligible for require a higher qualification than your ${userQualification || 'current level'} — completing the next level could open these up.`,
      blockedCount: qualificationCount,
    });
  }
  if (domicileCount > 0) {
    gaps.push({
      label: 'Relocation Opportunity',
      detail: `${domicileCount} state-specific exam${domicileCount === 1 ? '' : 's'} are outside your home state — opting into "Anywhere in India" would open these up.`,
      blockedCount: domicileCount,
    });
  }
  if (physicalCount > 0) {
    gaps.push({
      label: 'Physical Standards Gap',
      detail: `${physicalCount} exam${physicalCount === 1 ? '' : 's'} require physical/medical standards your profile doesn't currently meet.`,
      blockedCount: physicalCount,
    });
  }

  return gaps.sort((a, b) => b.blockedCount - a.blockedCount).slice(0, 3);
}

function canonicalizeExamTrack(exam) {
  const raw = String(exam?.career_track || '').trim().toUpperCase();
  const hay = `${raw} ${exam?.exam_name || ''} ${exam?.conducting_body || ''}`.toLowerCase();
  if (raw === 'NURSING' || /\b(nursing|nurse|medical|health|pharma|anm|gnm|cho|aiims|norcet|doctor|mbbs)\b/.test(hay)) return 'NURSING';
  if (raw === 'POLICE_CAPF' || /\b(police|constable|sub[\s-]*inspector|capf|cisf|crpf|bsf|itbp|ssb|assam\s*rifles|jail|prison|home\s*guard|enforcement)\b/.test(hay)) return 'POLICE_CAPF';
  if (raw === 'DEFENCE' || /\b(defence|defense|army|navy|air\s*force|agniveer|nda|cds|afcat|coast\s*guard)\b/.test(hay)) return 'DEFENCE';
  if (raw === 'RAILWAYS' || /\b(railway|railways|rrb|rpf|ntpc|alp)\b/.test(hay)) return 'RAILWAYS';
  if (raw === 'BANKING' || /\b(bank|banking|ibps|sbi|rbi|nabard|insurance|lic|nicl|niacl|finance\s*service)\b/.test(hay)) return 'BANKING';
  if (raw === 'SSC' || /\b(ssc|staff\s*selection)\b/.test(hay)) return 'SSC';
  if (raw === 'TEACHING' || /\b(teach|teacher|tet|ctet|pgt|tgt|prt|education\s*service|school\s*education|lecturer|professor|ugc\s*net)\b/.test(hay)) return 'TEACHING';
  if (raw === 'ENGINEERING' || /\b(engineer|engineering|technical\s*service|isro|drdo|barc|gate|je\b|junior\s*engineer|it\s*service)\b/.test(hay)) return 'ENGINEERING';
  if (raw === 'PSU' || /\b(psu|public\s*sector\s*undertaking|maharatna|navratna|miniratna|bhel|ongc|ntpc\s*ltd|gail|sail|iocl)\b/.test(hay)) return 'PSU';
  if (raw === 'JUDICIARY' || /\b(judic|judicial|high\s*court|civil\s*judge|magistrate|legal)\b/.test(hay)) return 'JUDICIARY';
  if (raw === 'METRO' || /\b(metro|dmrc|bmrc|cmrl|kmrl|nmrc)\b/.test(hay)) return 'METRO';
  if (raw === 'CIVIL_SERVICES' || /\b(civil\s*service|administrative\s*service|upsc|psc|ias|ips|pcs|state\s*civil)\b/.test(hay)) return 'CIVIL_SERVICES';
  if (raw === 'AGRICULTURE' || /\b(agricult|forest|horticult|veterinary|animal\s*husbandry|wildlife)\b/.test(hay)) return 'AGRICULTURE';
  if (raw === 'GROUP_C' || /\b(group\s*[bcd]|class\s*iii|revenue|panchayat|clerk|municipal|secretarial|postal\s*gds)\b/.test(hay)) return 'GROUP_C';
  if (raw === 'OTHER_GOVT' || /\bother\s*government\b/.test(hay)) return 'OTHER_GOVT';
  return raw || 'OTHER_GOVT';
}

function matchesPreferredTrack(exam, preferredTracks = []) {
  if (!Array.isArray(preferredTracks) || preferredTracks.length === 0) return true;
  if (preferredTracks.includes(exam.career_track)) return true;
  const canonical = canonicalizeExamTrack(exam);
  if (preferredTracks.includes(canonical)) return true;
  if (preferredTracks.includes('OTHER_GOVT') && (canonical === 'GROUP_C' || canonical === 'OTHER_GOVT' || exam.career_track === 'STATE_GOVT')) return true;
  return false;
}

// Canonical dedup key so near-identical DB rows (e.g. "WB TET (West Bengal TET)" vs "WB TET",
// "West Bengal Police Constable" vs "WB Police Constable", or "WBPSC WB Police SI" vs
// "West Bengal Police Sub-Inspector (SI)") never appear twice in recommendations.
function canonicalExamDedupKey(exam) {
  const baseName = String(exam?.exam_name || '')
    .replace(/\([^)]*\)/g, ' ')
    .toLowerCase()
    .replace(/\bsub[\s-]*inspector\b/g, 'si')
    .replace(/\b(west\s*bengal|uttar\s*pradesh|madhya\s*pradesh|himachal\s*pradesh|andhra\s*pradesh|arunachal\s*pradesh|tamil\s*nadu|jammu\s*&?\s*kashmir|maharashtra|rajasthan|karnataka|kerala|gujarat|haryana|punjab|bihar|odisha|jharkhand|chhattisgarh|uttarakhand|assam|telangana|goa|sikkim|tripura|manipur|mizoram|meghalaya|nagaland|delhi|chandigarh|ladakh|lakshadweep|puducherry)\b/g, ' ')
    .replace(/\b(wbpsc|wbssc|wbhrb|wbprb|upsssc|uppsc|bpsc|rpsc|mpsc|tnpsc|kpsc|opsc|gpsc|hssc|hpsc|hppsc|ukpsc|jpsc|cgpsc|apsc|jkssb|jkpsc|dsssb|wb|up|mp|hp|ap|tn|jk|cg|uk|mh|rj|pb|hr|br|jh|gj|ka|kl|od|tr|mn|mz|ml|nl|ar|sk|ga|dl)\b/g, ' ')
    .replace(/\b(exam|examination|recruitment|direct|posts?|level)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const stateKey = normalizeState(exam?.state_ut || '');
  return `${stateKey}::${baseName || String(exam?.exam_id || '')}`;
}

function deduplicateScored(scored) {
  const seen = new Set();
  const unique = [];
  for (const row of scored) {
    const key = canonicalExamDedupKey(row.exam);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

/**
 * Picks up to `quota` exams from a single pool (central or state), preserving
 * round-robin representation across `preferredTracks` first, then backfilling
 * with per-track diversity caps, then unconstrained backfill up to `quota`.
 */
function pickFromPool(pool, quota, capPerTrack, preferredTracks = [], alreadyChosen = new Set()) {
  if (quota <= 0 || pool.length === 0) return [];
  const out = [];
  const trackCounts = {};
  const hasPrefs = Array.isArray(preferredTracks) && preferredTracks.length > 0;

  // Pass 1: Round-robin across preferred tracks
  if (hasPrefs) {
    const pass1PerTrackCap = preferredTracks.length > 1
      ? Math.max(2, Math.ceil(quota / preferredTracks.length))
      : quota;
    const buckets = preferredTracks.map((pref) =>
      pool.filter((row) => matchesPreferredTrack(row.exam, [pref]))
    );
    let added = true;
    while (out.length < quota && added) {
      added = false;
      for (const bucket of buckets) {
        const nextRow = bucket.find((r) => {
          if (alreadyChosen.has(r.exam.exam_id)) return false;
          const canon = canonicalizeExamTrack(r.exam);
          return (trackCounts[canon] || 0) < pass1PerTrackCap;
        });
        if (nextRow) {
          out.push(nextRow);
          alreadyChosen.add(nextRow.exam.exam_id);
          const canon = canonicalizeExamTrack(nextRow.exam);
          trackCounts[canon] = (trackCounts[canon] || 0) + 1;
          added = true;
          if (out.length >= quota) break;
        }
      }
    }
  }

  // Pass 2: Backfill from remaining pool with per-track cap
  if (out.length < quota) {
    for (const row of pool) {
      if (alreadyChosen.has(row.exam.exam_id)) continue;
      const canon = canonicalizeExamTrack(row.exam);
      if ((trackCounts[canon] || 0) >= capPerTrack) continue;
      out.push(row);
      alreadyChosen.add(row.exam.exam_id);
      trackCounts[canon] = (trackCounts[canon] || 0) + 1;
      if (out.length >= quota) break;
    }
  }

  // Pass 3: Unconstrained backfill within this pool
  if (out.length < quota) {
    for (const row of pool) {
      if (alreadyChosen.has(row.exam.exam_id)) continue;
      out.push(row);
      alreadyChosen.add(row.exam.exam_id);
      if (out.length >= quota) break;
    }
  }

  return out;
}

function diversify(scored, topN, capPerTrack, preferredTracks = [], profile = null) {
  const backfillCap = topN;
  const uniqueScored = deduplicateScored(scored);

  const centralPool = uniqueScored.filter((r) => (r.exam.level || 'central') === 'central');
  const statePool = uniqueScored.filter((r) => r.exam.level === 'state' || r.exam.level === 'ut');

  const prefs = profile?.careerPreferences || [];
  const wantsCentralOnly = prefs.some(p => /\bcentral\s*gov/i.test(String(p))) && !prefs.some(p => /\bstate\s*gov/i.test(String(p)));
  const wantsStateOnly = prefs.some(p => /\bstate\s*gov/i.test(String(p))) && !prefs.some(p => /\bcentral\s*gov/i.test(String(p)));
  const relocation = profile?.relocation || 'Anywhere in India';
  const isHomeStateOnly = (relocation === 'Home State' || relocation === 'Home District') && !wantsCentralOnly;

  // Determine Central vs State/UT target split:
  // - Explicit Central-only: 100% Central
  // - Explicit State-only or "Home State" only: Home State first (backfill Central only if < topN eligible state exams)
  // - Open to both Central & State ("Anywhere in India" / "Home State & Neighbors"): 50% Central / 50% State
  let targetCentral;
  let targetState;
  if (wantsCentralOnly) {
    targetCentral = backfillCap;
    targetState = 0;
  } else if (wantsStateOnly || isHomeStateOnly) {
    targetState = backfillCap;
    targetCentral = 0;
  } else {
    targetCentral = Math.ceil(backfillCap / 2);
    targetState = Math.floor(backfillCap / 2);
  }

  const chosen = new Set();
  const pickedCentral = pickFromPool(centralPool, targetCentral, capPerTrack, preferredTracks, chosen);
  const pickedState = pickFromPool(statePool, targetState, capPerTrack, preferredTracks, chosen);

  // If either side has fewer eligible exams than its quota, backfill remaining slots from the other side
  const remainingSlots = backfillCap - (pickedCentral.length + pickedState.length);
  if (remainingSlots > 0) {
    if (pickedState.length < targetState && centralPool.length > pickedCentral.length) {
      pickedCentral.push(...pickFromPool(centralPool, remainingSlots, capPerTrack, preferredTracks, chosen));
    } else if (pickedCentral.length < targetCentral && statePool.length > pickedState.length) {
      pickedState.push(...pickFromPool(statePool, remainingSlots, capPerTrack, preferredTracks, chosen));
    } else if (pickedState.length < backfillCap && !wantsStateOnly && centralPool.length > pickedCentral.length) {
      pickedCentral.push(...pickFromPool(centralPool, remainingSlots, capPerTrack, preferredTracks, chosen));
    } else if (pickedCentral.length < backfillCap && !wantsCentralOnly && statePool.length > pickedState.length) {
      pickedState.push(...pickFromPool(statePool, remainingSlots, capPerTrack, preferredTracks, chosen));
    }
  }

  // Final ordering:
  // - For Home State only: State exams first, followed by any Central backfill
  // - For 50-50 Mix: interleave Central & State so both appear evenly across top ranks
  if (isHomeStateOnly || wantsStateOnly) {
    return [...pickedState, ...pickedCentral].slice(0, backfillCap);
  }
  if (wantsCentralOnly) {
    return [...pickedCentral, ...pickedState].slice(0, backfillCap);
  }

  const interleaved = [];
  const startWithState = pickedState.length > 0 && pickedCentral.length > 0 && (pickedState[0].score > pickedCentral[0].score);
  const first = startWithState ? pickedState : pickedCentral;
  const second = startWithState ? pickedCentral : pickedState;
  const maxLen = Math.max(first.length, second.length);
  for (let i = 0; i < maxLen && interleaved.length < backfillCap; i++) {
    if (i < first.length && interleaved.length < backfillCap) interleaved.push(first[i]);
    if (i < second.length && interleaved.length < backfillCap) interleaved.push(second[i]);
  }
  return interleaved;
}

export default async function handler(req, res) {
  // Allow GET for health check
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      name: 'VeerNXT Profiling Engine (Vercel)',
      version: '2.0.0',
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  // Validate profile
  const { error, value: profile } = profileSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return res.status(400).json({ ok: false, errors: error.details });
  }

  // Extract and verify Supabase authorization token
  const authHeader = req.headers?.authorization;
  let userId = null;
  let supabaseAdmin = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      supabaseAdmin = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        {
          auth: { persistSession: false }
        }
      );
      try {
        console.log('[recommend] Verifying authorization token...');
        const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
        if (authError) {
          console.error('[recommend] Token verification failed:', authError.message);
          return res.status(401).json({ ok: false, error: 'Unauthorized: Invalid session token' });
        }
        if (user) {
          userId = user.id;
          console.log('[recommend] Authenticated user ID:', userId);
        }
      } catch (err) {
        console.error('[recommend] Exception during token verification:', err);
        return res.status(401).json({ ok: false, error: 'Unauthorized: Failed to verify token' });
      }
    }
  }

  try {
    let topN = req.query?.topN ? parseInt(req.query.topN) : 10;
    // Bound topN to prevent memory/payload exhaustion attack vectors
    topN = Math.min(Math.max(1, topN), 50);
    const priorityTracks = (req.body.priorityTracks && req.body.priorityTracks.length > 0)
      ? req.body.priorityTracks
      : (profile.careerPreferences && profile.careerPreferences.length > 0)
        ? profile.careerPreferences
        : ['POLICE_CAPF', 'SSC', 'BANKING', 'RAILWAYS', 'ENGINEERING', 'PSU'];

    // Pre-filter in JS using fast checks (qual rank, physical, domicile).
    // This replaces the blind for...of loop over all exams with a much smaller
    // candidate set before the full checkEligibility() pass.
    const preFiltered = await fetchPreFilteredExams(profile);
    console.log(`[recommend] Pre-filter: ${preFiltered.length} exams passed (from ${(await loadAllExams()).length} total).`);

    // 1. Hard eligibility filter on the pre-filtered set only
    const survivors = [];
    const rejected = [];
    for (const exam of preFiltered) {
      const e = checkEligibility(profile, exam);
      if (e.eligible) survivors.push(exam);
      else rejected.push({ exam_id: exam.exam_id, reasons: e.reasons });
    }

    // 2. Score survivors
    const scored = survivors.map(exam => {
      const { score, breakdown } = scoreExam(profile, exam, { priorityTracks });
      return { exam, score, breakdown };
    });

    // 3. Rank with preference-priority ordering
    scored.sort((a, b) => {
      const bPref = matchesPreferredTrack(b.exam, priorityTracks);
      const aPref = matchesPreferredTrack(a.exam, priorityTracks);
      if (bPref && !aPref) return 1;
      if (aPref && !bPref) return -1;
      return b.score - a.score;
    });

    // Calculate overall readiness (Veer Score) as average of top 3 matches
    let overall_match_score = 0;
    if (scored.length > 0) {
      const topScores = scored.slice(0, 3).map(r => r.score);
      overall_match_score = topScores.reduce((a, b) => a + b, 0) / topScores.length;
    }

    // 4. Diversify (with 50-50 Central/State mix when open to both, and Home-State-first when Home State only)
    const diversified = diversify(scored, topN, 4, priorityTracks, profile);

    // 5. Resolve lc_exam_id for each recommendation.
    // Unified Supabase `exams` rows already use lc_exams UUIDs directly as exam_id.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let lcExamIdMap = {};
    for (const r of diversified) {
      if (r.exam.exam_id && UUID_RE.test(r.exam.exam_id)) {
        lcExamIdMap[r.exam.exam_id] = r.exam.exam_id;
      }
    }
    const legacyIds = diversified.map(r => r.exam.exam_id).filter(id => id && !lcExamIdMap[id]);
    if (supabaseAdmin && legacyIds.length > 0) {
      try {
        const { data: lcMaps } = await supabaseAdmin
          .from('lc_exam_legacy_map')
          .select('lc_exam_id, legacy_exam_id')
          .in('legacy_exam_id', legacyIds);
        if (lcMaps) {
          for (const row of lcMaps) {
            // Keep the highest-confidence match (first found is fine here)
            if (!lcExamIdMap[row.legacy_exam_id]) {
              lcExamIdMap[row.legacy_exam_id] = row.lc_exam_id;
            }
          }
        }

        // Fallback: resolve remaining unmapped exams by name (+ state_ut) against lc_exams
        const unmapped = diversified.filter(r => r.exam.exam_id && !lcExamIdMap[r.exam.exam_id]);
        if (unmapped.length > 0) {
          const { data: lcAll } = await supabaseAdmin
            .from('lc_exams')
            .select('id, name, region:lc_regions(name, level)')
            .limit(3000);
          if (lcAll && lcAll.length > 0) {
            const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const stripParen = (s) => norm(String(s || '').replace(/\([^)]*\)/g, ''));
            for (const r of unmapped) {
              const targetNorm = norm(r.exam.exam_name);
              const targetNoParen = stripParen(r.exam.exam_name);
              const targetState = norm(r.exam.state_ut);
              const candidates = lcAll.filter((lc) => {
                const lcNorm = norm(lc.name);
                const lcNoParen = stripParen(lc.name);
                return lcNorm === targetNorm || (targetNoParen && lcNoParen === targetNoParen);
              });
              const pool = candidates.length > 0
                ? candidates
                : lcAll.filter((lc) => {
                    const lcNorm = norm(lc.name);
                    return lcNorm.includes(targetNorm) || targetNorm.includes(lcNorm);
                  });
              if (pool.length > 0) {
                const stateMatch = targetState
                  ? pool.find((lc) => norm(lc.region?.name) === targetState)
                  : pool.find((lc) => !lc.region?.level || lc.region.level === 'central');
                lcExamIdMap[r.exam.exam_id] = (stateMatch || pool[0]).id;
              }
            }
          }
        }
      } catch (lcErr) {
        console.warn('[recommend] lc_exam_legacy_map lookup failed (non-fatal):', lcErr.message);
      }
    }

    // 6. Build response
    const result = {
      ok: true,
      summary: {
        overall_match_score: overall_match_score
      },
      profileSummary: summariseProfile(profile),
      totalEligible: survivors.length,
      totalRejected: rejected.length,
      skillGaps: summariseSkillGaps(rejected, profile.highestQualification),
      recommendations: diversified.map((r, i) => {
        const ageRule = getExamAgeRule(r.exam);
        const effectiveMaxAge = ageRule && !ageRule.noUpperLimit
          ? computeEffectiveMaxAge(profile, ageRule)
          : null;
        return {
          rank: i + 1,
          exam_id: r.exam.exam_id,
          lc_exam_id: lcExamIdMap[r.exam.exam_id] || null,
          exam_name: r.exam.exam_name,
          conducting_body: r.exam.conducting_body,
          level: r.exam.level,
          state_ut: r.exam.state_ut,
          career_track: r.exam.career_track,
          website: r.exam.website,
          score: Math.round(r.score * 10) / 10,
          breakdown: r.breakdown,
          eligibilityFlags: {
            ex_servicemen_quota: r.exam.ex_servicemen_quota,
            ncc_bonus: r.exam.ncc_bonus,
            physical_required: r.exam.physical_required,
            min_qualification: r.exam.min_qualification,
            min_age: r.exam.min_age ?? ageRule?.min ?? null,
            max_age: r.exam.no_upper_age_limit ? null : (r.exam.max_age ?? ageRule?.max ?? null),
            no_upper_age_limit: Boolean(r.exam.no_upper_age_limit),
            effective_max_age: effectiveMaxAge != null ? Math.floor(effectiveMaxAge) : null,
            domicile_required: r.exam.domicile_required,
          },
        };
      }),
    };

    // 6. Write securely to database if user is authenticated
    if (userId && supabaseAdmin) {
      console.log('[recommend] Securely saving profile scoring to database for user:', userId);
      let yearsOfService = 0;
      const match = profile.totalServiceDuration ? profile.totalServiceDuration.match(/^(\d+)\s*years?/i) : null;
      if (match) {
        yearsOfService = parseInt(match[1]);
      }

      const { error: dbError } = await supabaseAdmin
        .from('user_profiles')
        .upsert({
          id: userId,
          raw_profile_data: profile,
          recommendations: result.recommendations,
          veer_score: Math.round(overall_match_score),
          profiling_completed: true,
          updated_at: new Date().toISOString(),

          // Map profile fields to structured database columns
          full_name: profile.fullName,
          rank: profile.roleAppointment,
          service_branch: profile.serviceBranch,
          years_of_service: yearsOfService,
          education_level: profile.highestQualification,
          height_cm: profile.heightCm,
          weight_kg: profile.weightKg || null,
          chest_cm: profile.chestCm || null,
          trade: profile.armCorpsTrade,
          preferred_states: JSON.stringify([profile.stateOfDomicile]),
          preferred_sectors: JSON.stringify(profile.careerPreferences || []),
          preferred_job_types: JSON.stringify([profile.relocation]),
          skills: JSON.stringify(profile.specificSkills || []),
          consent_given: !!profile.consent,
          consent_timestamp: new Date().toISOString()
        });

      if (dbError) {
        console.error('[recommend] Secure database upsert failed:', dbError.message);
        return res.status(500).json({ ok: false, error: 'Failed to save recommendations to database' });
      }
      console.log('[recommend] Profile scoring securely updated in DB.');

      // Award profiling-completion points (idempotency key = action code
      // alone, so re-running via Dashboard's "Recalculate" doesn't re-award).
      try {
        const { data: pointsRow, error: pointsError } = await supabaseAdmin.rpc('award_points', {
          p_user_id: userId,
          p_action_code: 'PROFILING_COMPLETE',
          p_points: resolvePoints('PROFILING_COMPLETE'),
          p_idempotency_key: buildIdempotencyKey('PROFILING_COMPLETE'),
        });
        if (pointsError) {
          console.error('[recommend] award_points RPC failed:', pointsError.message);
        } else {
          const row = Array.isArray(pointsRow) ? pointsRow[0] : pointsRow;
          result.pointsAwarded = row?.awarded ? resolvePoints('PROFILING_COMPLETE') : 0;
          result.pointsBalance = row?.new_balance ?? null;
        }
      } catch (pointsErr) {
        console.error('[recommend] Exception awarding profiling points:', pointsErr);
      }
    }

    return res.status(200).json(result);
  } catch (e) {
    console.error('Profiling engine error:', e);
    return res.status(500).json({ ok: false, error: e.message });
  }
}

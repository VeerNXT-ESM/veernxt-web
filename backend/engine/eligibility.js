/**
 * Eligibility gate: hard filters that drop an exam from the candidate pool
 * BEFORE scoring. Anything that returns false here means the Agniveer
 * simply cannot apply, regardless of how good the other scores are.
 */

import * as W from './weights.js';

export const QUAL_RANK = { '10': 1, '12': 2, 'graduate': 3, 'post_graduate': 4 };

export function ageYears(dob, ref = new Date()) {
  const d = new Date(dob);
  if (isNaN(d)) return null;
  const ms = ref - d;
  return ms / (1000 * 60 * 60 * 24 * 365.25);
}

/**
 * Returns { eligible: boolean, reasons: string[] }
 */
export function checkEligibility(profile, exam) {
  const reasons = [];

  // ---- Qualification gate ----
  const minQual = exam.min_qualification || exam.metadata?.min_qualification || null;
  if (minQual) {
    const need = QUAL_RANK[minQual] || 0;
    const have = QUAL_RANK[mapQual(profile.highestQualification)] || 0;
    if (need && have < need) {
      reasons.push(`needs ${minQual}, candidate has ${profile.highestQualification}`);
    }
  }

  // ---- Gender gate ----
  const genderReq = exam.gender_restriction || exam.metadata?.gender_restriction || null;
  if (genderReq && profile.gender) {
    const uGender = String(profile.gender).trim().toLowerCase();
    const rGender = String(genderReq).trim().toLowerCase();
    if ((rGender === 'male' && uGender === 'female') || (rGender === 'female' && uGender === 'male')) {
      reasons.push(`restricted to ${genderReq} candidates only`);
    }
  }

  // ---- Marital status gate ----
  const maritalReq = exam.marital_restriction || exam.metadata?.marital_restriction || null;
  if (maritalReq && profile.maritalStatus) {
    if (String(maritalReq).toLowerCase() === 'single' && String(profile.maritalStatus).toLowerCase() === 'married') {
      reasons.push('unmarried candidates only');
    }
  }

  // ---- Domicile gate (state/UT exams only) ----
  // State/UT exams are strictly for candidates from that state/UT.
  // Even if candidate chooses "Anywhere in India", other states' exams (e.g. UP state exams for West Bengal)
  // are never recommended; instead, "Anywhere in India" unlocks All-India Central Government exams.
  const effectiveState = exam.state_ut || (exam.level === 'central' ? null : inferState(exam.exam_name, exam.conducting_body, null));
  if (effectiveState) {
    if (!profile.stateOfDomicile) {
      reasons.push('state of domicile missing');
    } else if (normalizeState(profile.stateOfDomicile) !== normalizeState(effectiveState)) {
      reasons.push(`state/UT mismatch: exam is for ${effectiveState}, user is from ${profile.stateOfDomicile}`);
    }
  }

  // ---- Career Preference Level gate (explicit legacy 'State Government' / 'Central Government' strings only) ----
  if (Array.isArray(profile.careerPreferences) && profile.careerPreferences.length > 0) {
    const wantsState = profile.careerPreferences.some(p => /\bstate\s*gov/i.test(String(p)));
    const wantsCentral = profile.careerPreferences.some(p => /\bcentral\s*gov/i.test(String(p)));
    const isAnywhereInIndia = profile.relocation === 'Anywhere in India';

    if (wantsState && !wantsCentral && !isAnywhereInIndia && exam.level === 'central') {
      reasons.push('candidate preferred State Government only; Central exam skipped');
    }
    if (wantsCentral && !wantsState && (exam.level === 'state' || exam.level === 'ut')) {
      reasons.push('candidate preferred Central Government only; State/UT exam skipped');
    }
  }

  // ---- Physical gate (uniformed jobs) ----
  if (exam.physical_required) {
    if (profile.medicalCategory && profile.medicalCategory !== 'SHAPE-1') {
      reasons.push('physical standard (non-SHAPE-1)');
    }
    if (profile.physicalProficiency === 'Satisfactory' &&
        (exam.career_track === 'POLICE_CAPF' || exam.career_track === 'DEFENCE')) {
      reasons.push('physical proficiency below required level');
    }
  }

  // ---- Age gate (exact intro-extracted min/max + service-phase & category relaxations) ----
  const age = ageYears(profile.dateOfBirth);
  if (age !== null) {
    const rule = getExamAgeRule(exam);
    if (rule) {
      if (rule.min && age < rule.min - 0.25) {
        reasons.push(`age ${Math.floor(age)} below minimum ${rule.min}`);
      }
      if (!rule.noUpperLimit) {
        const effectiveMax = computeEffectiveMaxAge(profile, rule);
        if (effectiveMax !== null && age > effectiveMax) {
          reasons.push(`age ${Math.floor(age)} exceeds maximum eligible age ${Math.floor(effectiveMax)}`);
        }
      }
    }
  }

  return { eligible: reasons.length === 0, reasons };
}

function parseServiceYears(profile) {
  const direct = Number(profile.serviceYears);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const raw = String(profile.totalServiceDuration || '');
  const m = raw.match(/(\d+(?:\.\d+)?)\s*y/i) || raw.match(/^(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1]) : 0;
}

export function getExamAgeRule(exam) {
  const ar = exam.age_relaxation || exam.metadata?.age_relaxation || null;
  const noUpper = Boolean(exam.no_upper_age_limit || exam.metadata?.no_upper_age_limit);
  const explicitMin = Number(exam.min_age ?? exam.age_min ?? exam.metadata?.min_age);
  const explicitMax = Number(exam.max_age ?? exam.age_max ?? exam.metadata?.max_age);

  // 1. Structured intro-extracted rule (authoritative DB data from each exam's individual intro)
  if (noUpper) {
    return {
      min: Number.isFinite(explicitMin) && explicitMin > 0 ? explicitMin : 18,
      max: null,
      noUpperLimit: true,
      structured: ar || null,
    };
  }
  if (Number.isFinite(explicitMax) && explicitMax > 0) {
    return {
      min: Number.isFinite(explicitMin) && explicitMin > 0 ? explicitMin : 18,
      max: explicitMax,
      noUpperLimit: false,
      structured: ar || null,
      esmMode: ar?.esm_mode || 'service_plus_3',
      esmFixedYears: ar?.esm_fixed_years ?? null,
      cap: ar?.esm_max_cap ?? 50,
      exCapfMode: ar?.ex_capf_mode || 'none',
      exCapfYears: ar?.ex_capf_years ?? 0,
      agniveerRelax: ar?.agniveer_years ?? 0,
      catRelax: ar ? !ar.no_relaxation : true,
      obcRelax: ar?.obc ?? 3,
      scStRelax: ar?.sc_st ?? 5,
      pwbdRelax: ar?.pwbd ?? 10,
    };
  }

  const name = String(exam.exam_name || '').toLowerCase();
  const body = String(exam.conducting_body || '').toLowerCase();
  const track = String(exam.career_track || '').toUpperCase();
  const hay = `${name} ${body}`;

  // Fallback heuristics only for ad-hoc exam records without synced DB age fields
  if (/\bnda\b|national defence academy|\btes\b|technical entry scheme|10\+2 b\.?tech/i.test(name)) {
    return { min: 16.5, max: 19.5, esmMode: 'none', exCapfMode: 'none', catRelax: false };
  }
  if (/\bagniveer\b/i.test(name)) {
    return { min: 17.5, max: 21, esmMode: 'none', exCapfMode: 'none', catRelax: false };
  }
  if (/\bcds\b|combined defence services/i.test(name)) {
    return { min: 19, max: 25, esmMode: 'none', exCapfMode: 'none', catRelax: false };
  }
  if (/\bafcat\b|air force common admission/i.test(name)) {
    return { min: 20, max: 26, esmMode: 'none', exCapfMode: 'none', catRelax: false };
  }
  if (/\b(tgc|ssc\s*tech|jag|judge advocate)\b/i.test(name)) {
    return { min: 20, max: 27, esmMode: 'none', exCapfMode: 'none', catRelax: false };
  }
  if ((/\bcapf\b|central armed police/i.test(name)) && !/constable|\bgd\b|head constable|tradesman/i.test(name)) {
    return { min: 20, max: 25, esmMode: 'fixed', esmFixedYears: 5, exCapfMode: 'none', catRelax: true };
  }
  if (/union public service|upsc/i.test(body) || /\b(civil services|ias|ips|ifs|ese|ies)\b/i.test(name)) {
    return { min: 21, max: 32, esmMode: 'fixed', esmFixedYears: 5, exCapfMode: 'none', catRelax: true };
  }
  if (/ssc\s*gd|\bgd\s*constable\b|rifleman|capf.*constable/i.test(name)) {
    return { min: 18, max: 23, esmMode: 'service_plus_3', agniveerRelax: 5, exCapfMode: 'none', cap: 50, catRelax: true };
  }
  if (/ssc\s*cpo|\bcpo\b/i.test(name)) {
    return { min: 20, max: 25, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 50, catRelax: true };
  }
  if (/chsl|\bmts\b|havaldar/i.test(name)) {
    return { min: 18, max: 27, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 50, catRelax: true };
  }
  if (/cgl|stenographer|selection post/i.test(name) || /staff selection commission/i.test(body)) {
    return { min: 18, max: 30, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 50, catRelax: true };
  }
  if (track === 'BANKING' || /\b(ibps|sbi|rbi|nabard|sebi|sidbi|lic|niacl|gic|bank)\b/i.test(hay)) {
    if (/\b(po|probationary|grade\s*[ab]|scale\s*[i12]|specialist|so|aao|ado|officer|manager)\b/i.test(name)) {
      return { min: 20, max: 30, esmMode: 'fixed', esmFixedYears: 5, exCapfMode: 'none', catRelax: true };
    }
    return { min: 18, max: 28, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 50, catRelax: true };
  }
  if (track === 'RAILWAYS' || /\b(rrb|rrc|rpf|railway)\b/i.test(hay)) {
    if (/\brpf\b/i.test(name)) {
      return { min: 18, max: 28, esmMode: 'service_plus_3', agniveerRelax: 5, exCapfMode: 'none', cap: 50, catRelax: true };
    }
    return { min: 18, max: 33, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 50, catRelax: true };
  }
  if (track === 'POLICE_CAPF' || /\b(police|constable|sub[\s-]*inspector|si|jail|warder)\b/i.test(name)) {
    return { min: 18, max: 28, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 45, catRelax: true };
  }
  if (/\b(psc|pcs|civil service|ras|kas|wbcs|uppcs|bpsc|mpsc|tnpsc|appsc|tspsc|kpsc|opsc|gpsc|hpsc|hppsc|ukpsc|jpsc|cgpsc|apsc)\b/i.test(hay)) {
    return { min: 21, max: 38, esmMode: 'fixed', esmFixedYears: 5, exCapfMode: 'none', catRelax: true };
  }
  return { min: 18, max: 35, esmMode: 'service_plus_3', exCapfMode: 'none', cap: 50, catRelax: true };
}

export function computeEffectiveMaxAge(profile, rule) {
  if (!rule || rule.noUpperLimit || !rule.max) return null;

  // Strict no-relaxation exams (NDA, CDS, AFCAT, Agniveer, etc.)
  if (rule.structured?.no_relaxation === true || (rule.esmMode === 'none' && rule.catRelax === false)) {
    return rule.max;
  }

  const cat = String(profile.category || 'General').toUpperCase();
  let catRelax = 0;
  if (rule.catRelax !== false) {
    if (cat === 'OBC') catRelax = rule.obcRelax ?? 3;
    else if (cat === 'SC' || cat === 'ST') catRelax = rule.scStRelax ?? 5;
    if (String(profile.disabilityStatus || '').toLowerCase() === 'yes') {
      catRelax += (rule.pwbdRelax ?? 10);
    }
  }

  const phase = String(profile.servicePhase || '').toLowerCase();
  const isAgniveer = phase.includes('agniveer');
  const isCapf = phase.includes('capf') || phase.includes('paramilitary');
  const isArmedForcesEsm = !isAgniveer && !isCapf && (
    phase.includes('esm') || phase.includes('ex-servicemen') || phase.includes('serving') || phase.includes('retired') || phase.includes('discharged') || phase === ''
  );

  // Ex-CAPF: per GoI MHA rules & exam intros, Ex-CAPF get NO ESM relaxation unless explicitly granted
  if (isCapf) {
    const capfBonus = rule.exCapfMode === 'fixed' ? (rule.exCapfYears || 0) : 0;
    return rule.max + capfBonus + catRelax;
  }

  // Agniveer: only gets Agniveer relaxation where the exam grants it (e.g., CAPF/Police/RPF)
  if (isAgniveer) {
    const agniBonus = rule.agniveerRelax || 0;
    return rule.max + agniBonus + catRelax;
  }

  // Armed Forces Ex-Servicemen (ESM)
  if (isArmedForcesEsm) {
    const mode = rule.esmMode || 'service_plus_3';
    if (mode === 'none') {
      return rule.max + catRelax;
    }
    if (mode === 'fixed' || mode === 'groupA') {
      const yrs = rule.esmFixedYears ?? 5;
      const raw = rule.max + yrs + catRelax;
      return rule.structured?.esm_max_cap ? Math.min(raw, rule.structured.esm_max_cap + (catRelax > 0 ? Math.min(catRelax, 5) : 0)) : raw;
    }
    const svcYrs = parseServiceYears(profile);
    const extra = mode === 'service_plus_5' ? 5 : 3;
    const baseCap = rule.cap || 50;
    const cap = baseCap + (catRelax > 0 ? Math.min(catRelax, 5) : 0);
    return Math.min(rule.max + svcYrs + extra + catRelax, cap);
  }

  return rule.max + catRelax;
}

export function mapQual(q) {
  if (!q) return null;
  const s = q.toString().toLowerCase();
  if (s.includes('post')) return 'post_graduate';
  if (s.includes('grad')) return 'graduate';
  if (s.includes('12')) return '12';
  if (s.includes('10')) return '10';
  return null;
}

// Known data-quality aliases: maps bad/legacy spellings → canonical normalised form.
// Entries are compared AFTER the standard normalisation (lowercase, trim, etc.).
const STATE_ALIASES = {
  'lakshadwee p':            'lakshadweep',
  'lakshadweep':             'lakshadweep',
  'jammu and kashmir':       'jammu & kashmir',
  'j&k':                     'jammu & kashmir',
  'uttaranchal':             'uttarakhand',
  'pondicherry':             'puducherry',
  'orissa':                  'odisha',
  'andaman & nicobar islands': 'andaman and nicobar islands',
  'andaman & nicobar':       'andaman and nicobar islands',
  'dadra & nagar haveli':    'dadra & nagar haveli and daman & diu',
  'daman & diu':             'dadra & nagar haveli and daman & diu',
};

export function normalizeState(s) {
  let normalized = (s || '').toString().trim().toLowerCase()
    .replace(/\s+and\s+/g, ' & ')
    .replace(/\s+/g, ' ');
  return STATE_ALIASES[normalized] || normalized;
}

export const STATE_INFERENCE_RULES = [
  { pattern: /uttar\s*pradesh|\bupsssc\b|\buprvunl\b|\buppsc\b|\bupsi\b|\buptgt\b|up\s*police|up\s*jail|\bupmrcl\b|\bnmrc\b|\blmrc\b|\bkanpur\b|\bnoida\b|\blucknow\b|\bagra\s*metro\b/i, state: 'Uttar Pradesh' },
  { pattern: /west\s*bengal|\bwbpsc\b|\bwbssc\b|wb\s*police|\bwbhrb\b|\bwbcs\b|\bkolkata\s*metro\b|\bkmrc\b/i, state: 'West Bengal' },
  { pattern: /bihar|\bbpsc\b|\bbpssc\b|\bbtsc\b|bihar\s*police|\bpatna\s*metro\b|\bpmrcl\b/i, state: 'Bihar' },
  { pattern: /rajasthan|\brpsc\b|\brsmssb\b|\bjaipur\s*metro\b|\bjmrc\b/i, state: 'Rajasthan' },
  { pattern: /punjab|\bppsc\b|\bpsssb\b|\bpstet\b/i, state: 'Punjab' },
  { pattern: /haryana|\bhpsc\b|\bhssc\b|\bhtet\b|\bgurugram\s*metro\b|\bgurgaon\s*metro\b/i, state: 'Haryana' },
  { pattern: /delhi|\bdsssb\b|delhi\s*police|\bdmrc\b/i, state: 'Delhi' },
  { pattern: /jammu|kashmir|\bjkpsc\b|\bjkssb\b|\bjktet\b/i, state: 'Jammu & Kashmir' },
  { pattern: /himachal|\bhppsc\b|\bhpssc\b/i, state: 'Himachal Pradesh' },
  { pattern: /andhra|\bappsc\b|\bvizag\s*metro\b|\bvijayawada\s*metro\b/i, state: 'Andhra Pradesh' },
  { pattern: /telangana|\btspsc\b|\btslprb\b|\bhyderabad\s*metro\b|\bhmrl\b/i, state: 'Telangana' },
  { pattern: /kerala|\bkpsc\b|\bktet\b|kerala\s*police|\bkochi\s*metro\b|\bkmrl\b/i, state: 'Kerala' },
  { pattern: /tamil\s*nadu|\btnpsc\b|\btnusrb\b|\bchennai\s*metro\b|\bcmrl\b/i, state: 'Tamil Nadu' },
  { pattern: /maharashtra|\bmpsc\b|\bmahagenco\b|\bmahametro\b|\bmmrcl\b|\bmmrda\b|\bpune\s*metro\b|\bnagpur\s*metro\b|\bmumbai\s*metro\b|\bnavi\s*mumbai\s*metro\b/i, state: 'Maharashtra' },
  { pattern: /madhya\s*pradesh|\bmppsc\b|\bmpesb\b|\bvyapam\b|mp\s*police|\bmpro\b|\bmpmrcl\b|\bbhopal\s*metro\b|\bindore\s*metro\b/i, state: 'Madhya Pradesh' },
  { pattern: /odisha|\bopsc\b|\bossc\b|\bosssc\b|\bbhubaneswar\s*metro\b/i, state: 'Odisha' },
  { pattern: /karnataka|\bkpsc\b|\bksp\b|\bbmrcl\b|\bbengaluru\s*metro\b|\bbangalore\s*metro\b|\bnamma\s*metro\b/i, state: 'Karnataka' },
  { pattern: /gujarat|\bgpsc\b|\bgsssb\b|\bgmrc\b|\bahmedabad\s*metro\b|\bsurat\s*metro\b/i, state: 'Gujarat' },
  { pattern: /assam|\bapsc\b|slprb\s*assam|\bguwahati\s*metro\b/i, state: 'Assam' },
  { pattern: /jharkhand|\bjpsc\b|\bjssc\b/i, state: 'Jharkhand' },
  { pattern: /chhattisgarh|\bcgpsc\b|\bcgvyapam\b/i, state: 'Chhattisgarh' },
  { pattern: /uttarakhand|\bukpsc\b|\buksssc\b/i, state: 'Uttarakhand' },
  { pattern: /goa|\bgpsc\b/i, state: 'Goa' },
  { pattern: /lakshadweep/i, state: 'Lakshadweep' },
  { pattern: /puducherry|pondicherry/i, state: 'Puducherry' },
  { pattern: /andaman/i, state: 'Andaman and Nicobar Islands' },
  { pattern: /ladakh/i, state: 'Ladakh' },
  { pattern: /chandigarh/i, state: 'Chandigarh' },
  { pattern: /manipur|\bimphal\b/i, state: 'Manipur' },
  { pattern: /mizoram|\bmzjs\b|\baizawl\b/i, state: 'Mizoram' },
  { pattern: /meghalaya|\bshillong\b/i, state: 'Meghalaya' },
  { pattern: /tripura|\btpsc\b|\btrbt\b|\bagartala\b/i, state: 'Tripura' },
  { pattern: /nagaland|\bnpsc\b|\bkohima\b/i, state: 'Nagaland' },
  { pattern: /arunachal|\bitanagar\b/i, state: 'Arunachal Pradesh' },
  { pattern: /sikkim|\bspsc\b|\bgangtok\b/i, state: 'Sikkim' },
  { pattern: /dadra|nagar\s*haveli|daman|diu/i, state: 'Dadra & Nagar Haveli and Daman & Diu' },
];

export function inferState(name, body, current) {
  if (current) return current;
  const text = `${name || ''} ${body || ''}`;
  for (const rule of STATE_INFERENCE_RULES) {
    if (rule.pattern.test(text)) return rule.state;
  }
  return null;
}


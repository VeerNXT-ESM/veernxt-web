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
  if (exam.min_qualification) {
    const need = QUAL_RANK[exam.min_qualification] || 0;
    const have = QUAL_RANK[mapQual(profile.highestQualification)] || 0;
    if (need && have < need) {
      reasons.push(`needs ${exam.min_qualification}, Agniveer has ${profile.highestQualification}`);
    }
  }

  // ---- Domicile gate (state/UT exams only) ----
  // State/UT exams are strictly for candidates from that state/UT.
  // Even if candidate chooses "Anywhere in India", other states' exams (e.g. UP state exams for Kerala)
  // are never recommended; instead, "Anywhere in India" unlocks All-India Central Government exams.
  const effectiveState = exam.state_ut || inferState(exam.exam_name, exam.conducting_body, null);
  if (effectiveState) {
    if (!profile.stateOfDomicile) {
      reasons.push('state of domicile missing');
    } else if (normalizeState(profile.stateOfDomicile) !== normalizeState(effectiveState)) {
      reasons.push(`state/UT mismatch: exam is for ${effectiveState}, user is from ${profile.stateOfDomicile}`);
    }
  }

  // ---- Career Preference Level gate (State vs Central Govt) ----
  if (Array.isArray(profile.careerPreferences) && profile.careerPreferences.length > 0) {
    const wantsState = profile.careerPreferences.some(p => /state/i.test(String(p)));
    const wantsCentral = profile.careerPreferences.some(p => /central/i.test(String(p)));
    const isAnywhereInIndia = profile.relocation === 'Anywhere in India';
    
    // User chose ONLY State Government (not Central).
    // EXCEPTION: If relocation is 'Anywhere in India', Central exams are AUTOMATICALLY unlocked!
    if (wantsState && !wantsCentral && !isAnywhereInIndia && exam.level === 'central') {
      reasons.push('candidate preferred State Government only; Central exam skipped');
    }
    // User explicitly chose ONLY Central Government (not State)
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

  // ---- Age gate (exam upper/lower age limits with ESM / CAPF / Agniveer / category relaxations) ----
  const age = ageYears(profile.dateOfBirth);
  if (age !== null) {
    const rule = getExamAgeRule(exam);
    if (rule) {
      const effectiveMax = computeEffectiveMaxAge(profile, rule);
      if (rule.min && age < rule.min - 0.5) {
        reasons.push(`age ${Math.floor(age)} below minimum ${rule.min}`);
      }
      if (effectiveMax !== null && age > effectiveMax) {
        reasons.push(`age ${Math.floor(age)} exceeds maximum eligible age ${Math.floor(effectiveMax)}`);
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
  const explicitMax = Number(exam.max_age ?? exam.age_max);
  const explicitMin = Number(exam.min_age ?? exam.age_min);
  if (Number.isFinite(explicitMax) && explicitMax > 0) {
    return {
      min: Number.isFinite(explicitMin) && explicitMin > 0 ? explicitMin : 18,
      max: explicitMax,
      esmMode: 'groupC',
      cap: 50,
      catRelax: true,
    };
  }

  const name = String(exam.exam_name || '').toLowerCase();
  const body = String(exam.conducting_body || '').toLowerCase();
  const track = String(exam.career_track || '').toUpperCase();
  const hay = `${name} ${body}`;

  // 1. Strict cadet / fresh-entry Defence exams (no ESM relaxation)
  if (/\bnda\b|national defence academy|\btes\b|technical entry scheme|10\+2 b\.?tech/i.test(name)) {
    return { min: 16.5, max: 19.5, esmMode: 'none', catRelax: false };
  }
  if (/\bagniveer\b/i.test(name)) {
    return { min: 17.5, max: 21, esmMode: 'none', catRelax: false };
  }
  if (/\bcds\b|combined defence services/i.test(name)) {
    return { min: 19, max: 25, esmMode: 'none', catRelax: false };
  }
  if (/\bafcat\b|air force common admission/i.test(name)) {
    return { min: 20, max: 26, esmMode: 'none', catRelax: false };
  }
  if (/\b(tgc|ssc\s*tech|jag|judge advocate)\b/i.test(name)) {
    return { min: 20, max: 27, esmMode: 'none', catRelax: false };
  }

  // 2. UPSC CAPF (Assistant Commandant) — Group A gazetted (20-25, max +5 ESM/Govt)
  if ((/\bcapf\b|central armed police/i.test(name)) && !/constable|\bgd\b|head constable|tradesman/i.test(name)) {
    return { min: 20, max: 25, esmMode: 'groupA', catRelax: true };
  }

  // 3. UPSC Civil Services / CSE / IFS / IES / ESE
  if (/union public service|upsc/i.test(body) || /\b(civil services|ias|ips|ifs|ese|ies)\b/i.test(name)) {
    return { min: 21, max: 32, esmMode: 'groupA', catRelax: true };
  }

  // 4. SSC GD Constable / CAPF Constable / Assam Rifles
  if (/ssc\s*gd|\bgd\s*constable\b|rifleman|capf.*constable/i.test(name)) {
    return { min: 18, max: 23, esmMode: 'groupC', agniveerRelax: 5, cap: 50, catRelax: true };
  }

  // 5. SSC CPO (SI in Delhi Police & CAPF)
  if (/ssc\s*cpo|\bcpo\b/i.test(name)) {
    return { min: 20, max: 25, esmMode: 'groupC', cap: 50, catRelax: true };
  }

  // 6. SSC CHSL / MTS / Havaldar
  if (/chsl|\bmts\b|havaldar/i.test(name)) {
    return { min: 18, max: 27, esmMode: 'groupC', cap: 50, catRelax: true };
  }

  // 7. SSC CGL / JE / Stenographer
  if (/cgl|stenographer|selection post/i.test(name) || /staff selection commission/i.test(body)) {
    return { min: 18, max: 30, esmMode: 'groupC', cap: 50, catRelax: true };
  }

  // 8. Banking / Insurance / Regulatory Officer posts (PO, Grade A/B, SO, AAO, Manager)
  if (
    track === 'BANKING' ||
    /\b(ibps|sbi|rbi|nabard|sebi|sidbi|lic|niacl|gic|bank)\b/i.test(hay)
  ) {
    if (/\b(po|probationary|grade\s*[ab]|scale\s*[i12]|specialist|so|aao|ado|officer|manager)\b/i.test(name)) {
      return { min: 20, max: 30, esmMode: 'groupA', catRelax: true };
    }
    return { min: 18, max: 28, esmMode: 'groupC', cap: 50, catRelax: true };
  }

  // 9. Railways (RRB / RPF)
  if (track === 'RAILWAYS' || /\b(rrb|rrc|rpf|railway)\b/i.test(hay)) {
    if (/\brpf\b/i.test(name)) {
      return { min: 18, max: 28, esmMode: 'groupC', cap: 50, catRelax: true };
    }
    return { min: 18, max: 33, esmMode: 'groupC', cap: 50, catRelax: true };
  }

  // 10. State Police Constable / SI
  if (track === 'POLICE_CAPF' || /\b(police|constable|sub[\s-]*inspector|si|jail|warder)\b/i.test(name)) {
    return { min: 18, max: 28, esmMode: 'groupC', cap: 45, catRelax: true };
  }

  // 11. State PSC / PCS / Civil Services
  if (/\b(psc|pcs|civil service|ras|kas|wbcs|uppcs|bpsc|mpsc|tnpsc|appsc|tspsc|kpsc|opsc|gpsc|hpsc|hppsc|ukpsc|jpsc|cgpsc|apsc)\b/i.test(hay)) {
    return { min: 21, max: 38, esmMode: 'groupA', catRelax: true };
  }

  // 12. Default general government / PSU / administrative / teaching exams
  return { min: 18, max: 35, esmMode: 'groupC', cap: 50, catRelax: true };
}

export function computeEffectiveMaxAge(profile, rule) {
  if (!rule || !rule.max) return null;
  if (rule.esmMode === 'none') return rule.max;

  const cat = String(profile.category || 'General').toUpperCase();
  let catRelax = 0;
  if (rule.catRelax) {
    if (cat === 'OBC') catRelax = 3;
    else if (cat === 'SC' || cat === 'ST') catRelax = 5;
    if (String(profile.disabilityStatus || '').toLowerCase() === 'yes') {
      catRelax += 10;
    }
  }

  const phase = String(profile.servicePhase || '').toLowerCase();
  const isAgniveer = phase.includes('agniveer');
  const isCapf = phase.includes('capf') || phase.includes('paramilitary');
  const isArmedForcesEsm = !isAgniveer && !isCapf && (
    phase.includes('esm') || phase.includes('ex-servicemen') || phase.includes('retired') || phase.includes('discharged') || phase === ''
  );

  if (rule.esmMode === 'groupA') {
    const svcRelax = (isArmedForcesEsm || isCapf) ? 5 : 0;
    return rule.max + svcRelax + catRelax;
  }

  // Group C / D posts
  if (isArmedForcesEsm) {
    const svcYrs = parseServiceYears(profile);
    const cap = (rule.cap || 50) + (catRelax > 0 ? Math.min(catRelax, 5) : 0);
    return Math.min(rule.max + svcYrs + 3 + catRelax, cap);
  }
  if (isCapf) {
    const cap = (rule.cap || 45) + (catRelax > 0 ? Math.min(catRelax, 5) : 0);
    return Math.min(rule.max + 5 + catRelax, cap);
  }
  if (isAgniveer) {
    return rule.max + (rule.agniveerRelax || 3) + catRelax;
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


/**
 * Syncs verified exam eligibility restrictions (min_age, max_age, no_upper_age_limit,
 * age_relaxation for OBC/SC/ST/PwBD/ESM/Ex-CAPF/Agniveer, min_qualification,
 * ex_servicemen_quota, physical_required, gender_restriction, marital_restriction,
 * domicile_required, clean state_ut/level) from each exam's individual Intro document
 * into Supabase `exams` and regenerates `backend/engine/data/exam_master.json`.
 *
 * Usage:
 *   cd veernxt-web
 *   node --env-file=.env scripts/sync_exam_eligibility_from_intros.mjs [--cache-dir=/path] [--dry-run]
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { inferState } from '../backend/engine/eligibility.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const cacheArg = args.find(a => a.startsWith('--cache-dir='));
const CACHE_DIR = cacheArg ? cacheArg.split('=')[1] : null;

const sb = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const strip = (s) => String(s || '')
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<\/p>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&nbsp;/g, ' ')
  .replace(/&ndash;|&mdash;|–|—/g, '-')
  .replace(/½/g, '.5')
  .replace(/&frac12;/g, '.5')
  .replace(/\s+/g, ' ')
  .trim();

const QUAL_ORDER = { '10': 1, '12': 2, 'graduate': 3, 'post_graduate': 4 };

const CANON_STATE = {
  'lakshadwee p': 'Lakshadweep',
  'lakshadweep': 'Lakshadweep',
  'chandigarh': 'Chandigarh',
  'andaman and nicobar islands': 'Andaman and Nicobar Islands',
  'andaman & nicobar islands': 'Andaman and Nicobar Islands',
  'jammu & kashmir': 'Jammu & Kashmir',
  'jammu and kashmir': 'Jammu & Kashmir',
  'j&k': 'Jammu & Kashmir',
  'dadra & nagar haveli and daman & diu': 'Dadra & Nagar Haveli and Daman & Diu',
  'delhi': 'Delhi',
  'puducherry': 'Puducherry',
  'pondicherry': 'Puducherry',
  'ladakh': 'Ladakh',
};

function canonicalizeTrack(exam) {
  const raw = String(exam?.career_track || '').trim().toUpperCase();
  const hay = `${raw} ${exam?.exam_name || ''} ${exam?.conducting_body || ''}`.toLowerCase();
  if (raw === 'NURSING' || /\b(nursing|nurse|medical|health|pharma|anm|gnm|cho|aiims|norcet|doctor|mbbs|mpw|drug\s*control|food\s*safety|matron)\b/.test(hay)) return 'NURSING';
  if (raw === 'POLICE_CAPF' || /\b(police|constable|sub[\s-]*inspector|capf|cisf|crpf|bsf|itbp|ssb\s*constable|assam\s*rifles|jail|prison|home\s*guard|enforcement|excise|fire\s*service|warder|civil\s*defence|disaster)\b/.test(hay)) return 'POLICE_CAPF';
  if ((raw === 'DEFENCE' || raw === 'DEFENCE EXAMS') && !/\bslst\b|\btet\b|teacher|school/i.test(exam?.exam_name || '')) return 'DEFENCE';
  if (/\b(defence|defense|army|navy|air\s*force|agniveer|nda|cds|afcat|coast\s*guard|navik|yantrik|jco)\b/.test(hay) && !/\bslst\b|\btet\b|teacher/i.test(exam?.exam_name || '')) return 'DEFENCE';
  if (raw === 'RAILWAYS' || /\b(railway|railways|rrb|rrc|rpf|ntpc\s*\(|alp)\b/.test(hay)) return 'RAILWAYS';
  if (raw === 'BANKING' || /\b(bank|banking|ibps|sbi|rbi|nabard|sebi|sidbi|irdai|insurance|lic|nicl|niacl|gic|finance\s*service|cooperative\s*bank)\b/.test(hay)) return 'BANKING';
  if (raw === 'SSC' || /\b(ssc\b|staff\s*selection\s*commission)\b/.test(hay)) return 'SSC';
  if (raw === 'TEACHING' || /\b(teach|teacher|tet|ctet|ktet|htet|reet|slst|pgt|tgt|prt|education\s*service|school\s*education|higher\s*education|lecturer|professor|ugc\s*net|set\b|master\s*cadre)\b/.test(hay)) return 'TEACHING';
  if (raw === 'ENGINEERING' || /\b(engineer|engineering|technical\s*service|isro|drdo|barc|gate|\bje\b|junior\s*engineer|assistant\s*engineer|it\s*service|scientific\s*officer|scientist|public\s*works|power\s*utilit|electricity|water\s*engineering)\b/.test(hay)) return 'ENGINEERING';
  if (raw === 'PSU' || /\b(psu|public\s*sector\s*undertaking|maharatna|navratna|miniratna|bhel|ongc|ntpc\s*ltd|gail|sail|iocl|hpcl|bpcl|nmdc|nhpc|powergrid|coal\s*india|hal\b|bel\b)\b/.test(hay)) return 'PSU';
  if (raw === 'JUDICIARY' || /\b(judic|judicial|high\s*court|civil\s*judge|munsiff|magistrate|legal|law\s*service|district\s*court)\b/.test(hay)) return 'JUDICIARY';
  if (raw === 'METRO' || /\b(metro|dmrc|bmrc|cmrl|kmrl|nmrc|kmrc|mmrc|jmrc|lmrc)\b/.test(hay)) return 'METRO';
  if (raw === 'CIVIL_SERVICES' || /\b(civil\s*service|administrative\s*service|state\s*civil|upsc\s*cse|ias|ips|pcs|wbcs|ras\b|kas\b|group\s*[i1]\s*service|junior\s*scale\s*officer|mamlatdar|deputy\s*collector)\b/.test(hay)) return 'CIVIL_SERVICES';
  if (raw === 'AGRICULTURE' || /\b(agricult|forest|horticult|veterinary|animal\s*husbandry|wildlife|fisheries|soil\s*conservation|environment)\b/.test(hay)) return 'AGRICULTURE';
  if (raw === 'GROUP_C' || /\b(group\s*[bcd]|group\s*(?:ii|iii|iv)|grade\s*(?:iii|iv)|class\s*(?:iii|iv)|revenue|panchayat|patwari|lekhpal|clerk|ldc|udc|jsa|stenographer|municipal|secretarial|postal\s*gds|peon|mts|attendant|storekeeper|rural\s*dev|food\s*&\s*(?:civil\s*)?supplies|social\s*welfare|cooperative|transport|tourism|library|election|housing)\b/.test(hay)) return 'GROUP_C';
  return 'OTHER_GOVT';
}

function resolveCleanStateAndLevel(exam, lc) {
  const nameLower = (exam.exam_name || '').toLowerCase();
  const isAllIndiaCentral = /\bssc\s*(?:cpo|delhi\s*police)\b|\bpgimer\b|\baiims\b|\bjipmer\b|\biit\b|\bnit\b|\biim\b|\bcentral\b|\ball\s*india\b|\bupsc\b|\brrb\b|\bibps\b|\bsbi\b|\brbi\b|\bdrdo\b|\bisro\b|\bbarc\b|\bcsir\b|\besic\b|\bepfo\b|\blic\b|\bniacl\b|\bnicl\b|\bgic\b|\bnabard\b|\bsebi\b|\bsidbi\b|\birdai\b|\bnda\b|\bcds\b|\bafcat\b|\bcisf\b|\bcrpf\b|\bbsf\b|\bitbp\b|\bassam\s*rifles\b|\bindian\s*(army|navy|air\s*force|coast\s*guard)\b|\bkvs\b|\bnvs\b|\bctet\b|\bugc\b|\bnta\b|\bnhai\b|\bfci\b|\bcwc\b|\bhal\b|\bbhel\b|\bbel\b|\bongc\b|\biocl\b|\bgail\b|\bsail\b|\bntpc\b|\bcoal\s*india\b|\bpowergrid\b|\bnmdc\b|\bnhpc\b|\bcpcb\b|\bnic\b|\baai\b|\bpunjab\s+national\s+bank\b|\bbank\s+of\s+(?:baroda|india|maharashtra)\b|\bpunjab\s*&\s*sind\s*bank\b|\bcanara\s+bank\b|\bindian\s+bank\b|\bunion\s+bank\b|\bcentral\s+bank\b/i.test(nameLower);

  let rawState = exam.state_ut;
  if (rawState && CANON_STATE[rawState.trim().toLowerCase()]) {
    rawState = CANON_STATE[rawState.trim().toLowerCase()];
  }
  const lcRegion = lc?.region?.name;
  const lcLevel = lc?.region?.level;
  if (!rawState && lcLevel && lcLevel !== 'central' && lcRegion) {
    rawState = CANON_STATE[lcRegion.trim().toLowerCase()] || lcRegion;
  }
  if (!rawState && !isAllIndiaCentral) {
    const inferred = inferState(exam.exam_name, exam.conducting_body, null);
    if (inferred) rawState = CANON_STATE[inferred.trim().toLowerCase()] || inferred;
  }

  let level = 'central';
  if (rawState) {
    const isUT = /delhi|chandigarh|lakshadweep|puducherry|andaman|ladakh|jammu|dadra|daman/i.test(rawState);
    level = isUT ? 'ut' : 'state';
  }
  return { state_ut: rawState || null, level, is_state_specific: Boolean(rawState) };
}

function parseSections(blocks) {
  const sections = [];
  let current = { heading: 'TOP', level: 0, blocks: [] };
  sections.push(current);
  for (const b of (blocks || [])) {
    if (b.type === 'heading') {
      current = { heading: strip(b.content), level: b.level || 2, id: b.id || '', blocks: [] };
      sections.push(current);
    } else {
      current.blocks.push(b);
    }
  }
  return sections;
}

function blockToText(b) {
  if (!b) return '';
  if (b.type === 'paragraph' || b.type === 'callout' || b.type === 'note' || b.type === 'quote') {
    return strip(b.content || b.text || '');
  }
  if (b.type === 'list') {
    return (b.items || []).map(i => typeof i === 'string' ? strip(i) : strip(i?.text || i?.content || '')).join('\n');
  }
  if (b.type === 'table') {
    return (b.rows || []).map(r => (r.cells || []).map(strip).join(' | ')).join('\n');
  }
  return strip(b.content || b.text || '');
}

function extractAgeFromText(text, opts = {}) {
  const { isAgeContext = false, minOnly = false, maxOnly = false } = opts;
  if (!text) return null;
  const t = text;

  if (!minOnly && /no\s+(?:upper|maximum)\s+age\s+limit|no\s+upper\s+age\s+bar|no\s+age\s+bar|no\s+age\s+limit|upper\s+age\s+limit\s*[:|-]?\s*(?:nil|none|no\s+limit)/i.test(t)) {
    const minM = t.match(/(?:minimum|min\.?|lower\s+age(?:\s+limit)?|at\s+least)\s*(?:age\s*)?(?:of\s*|is\s*|:?\s*)(\d{2}(?:\.5)?)\s*(?:years?|yrs?)/i);
    return { min: minM ? parseFloat(minM[1]) : 18, max: null, no_upper_limit: true };
  }

  if (minOnly) {
    const m = t.match(/\b(\d{2}(?:\.5)?)\s*(?:years?|yrs?)?\b/i);
    if (m) {
      const v = parseFloat(m[1]);
      if (v >= 15 && v <= 45) return { min: v, max: null, no_upper_limit: false };
    }
    return null;
  }

  if (maxOnly) {
    const m = t.match(/\b(\d{2}(?:\.5)?)\s*(?:years?|yrs?)?\b/i);
    if (m) {
      const v = parseFloat(m[1]);
      if (v >= 18 && v <= 62) return { min: null, max: v, no_upper_limit: false };
    }
    return null;
  }

  const candidates = [];

  const rangeRe = /(?:between\s+)?(\d{2}(?:\.5)?)\s*(?:-|to|and)\s*(\d{2}(?:\.5)?)\s*(?:years?|yrs?|range|band|bracket|age)/gi;
  for (const m of t.matchAll(rangeRe)) {
    const a = parseFloat(m[1]), b = parseFloat(m[2]);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 45).toLowerCase();
    const before = t.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
    if (/^\s*(?:of\s+)?(?:experience|service|tenure|bond|contract|probation|training|practice|standing|bar|teaching|imprisonment|valid|pay\s*level|marks|questions|minutes|hours)/i.test(after)) continue;
    if (/(?:experience|service|practice|standing|validity|duration|course|programme|degree|pay\s*level|level|marks|questions|minutes|hours|rs\.?|₹)\s*(?:of\s*)?$/i.test(before)) continue;
    if (a >= 15 && a <= 45 && b >= 18 && b <= 62 && b >= a + 2) {
      candidates.push({ min: a, max: b });
    }
  }

  const minRe = /(?:minimum|min\.?|lower\s+age(?:\s+limit)?|not\s+(?:less|below)\s+than|not\s+below|at\s+least|must\s+have\s+attained(?:\s+the\s+age\s+of)?)\s*(?:age\s*(?:limit\s*)?)?(?:of\s*|is\s*|:?\s*)(\d{2}(?:\.5)?)\s*(?:years?|yrs?)/i;
  const maxRe = /(?:(?:standard\s+)?(?:maximum|max\.?|upper)(?:\s+age)?(?:\s+limit)?(?:\s+(?:for\s+[^.,:;]{1,40})?)?(?:\s+is|\s*:|\s+of)?|not\s+(?:exceed(?:ing)?|more\s+than|above|over|be\s+more\s+than)|(?<!not\s)below|up\s*to)\s*(?:age\s*)?(?:of\s*|is\s*|:?\s*)(\d{2}(?:\.5)?)\s*(?:years?|yrs?)/gi;

  const minM = t.match(minRe);
  let foundMin = null;
  if (minM) {
    const mn = parseFloat(minM[1]);
    if (mn >= 15 && mn <= 45) foundMin = mn;
  }
  for (const mxM of t.matchAll(maxRe)) {
    const mx = parseFloat(mxM[1]);
    const before = t.slice(Math.max(0, mxM.index - 55), mxM.index).toLowerCase();
    const after = t.slice(mxM.index + mxM[0].length, mxM.index + mxM[0].length + 45).toLowerCase();
    if (/not\s+$/i.test(before)) continue;
    if (/relaxation|ex-servicemen|esm|pwbd|sc\/st|obc|widow|divorced|departmental|experience|service|validity|contract|probation|pension|fee|marks|duration|retire|superannuation/i.test(before)) continue;
    if (/^\s*(?:of\s+)?(?:experience|service|relaxation|tenure|bond|valid|practice|imprisonment)/i.test(after)) continue;
    if (mx >= 18 && mx <= 62 && (!foundMin || mx >= foundMin + 2)) {
      candidates.push({ min: foundMin, max: mx });
    }
  }

  if (candidates.length === 0 && (isAgeContext || t.length < 150)) {
    const bareRe = /\b(\d{2}(?:\.5)?)\s*-\s*(\d{2}(?:\.5)?)\b/g;
    for (const bare of t.matchAll(bareRe)) {
      const a = parseFloat(bare[1]), b = parseFloat(bare[2]);
      const before = t.slice(Math.max(0, bare.index - 25), bare.index).toLowerCase();
      const after = t.slice(bare.index + bare[0].length, bare.index + bare[0].length + 25).toLowerCase();
      if (/pay|level|scale|20\d\d|19\d\d|advt|no\.|class|paper|tier|rs|₹|lakh|marks|questions|minutes|hours|%|cm|kg|mm/i.test(before + ' ' + after)) continue;
      if (a >= 15 && a <= 45 && b >= 18 && b <= 62 && b >= a + 2) {
        candidates.push({ min: a, max: b });
      }
    }
    if (candidates.length === 0 && isAgeContext && t.length < 100 && !/minimum|min\.?|not\s+below|not\s+less/i.test(t)) {
      const single = t.match(/^\s*(?:up\s*to\s*|max\.?\s*|maximum\s*)?(\d{2}(?:\.5)?)\s*(?:years?|yrs?)\b/i);
      if (single) {
        const mx = parseFloat(single[1]);
        if (mx >= 22 && mx <= 62) candidates.push({ min: null, max: mx });
      }
    }
  }

  if (candidates.length === 0) {
    if (foundMin !== null) return { min: foundMin, max: null, no_upper_limit: false };
    return null;
  }
  const mins = candidates.map(c => c.min).filter(v => v != null);
  const maxs = candidates.map(c => c.max).filter(v => v != null);
  return {
    min: mins.length ? Math.min(...mins) : foundMin,
    max: maxs.length ? Math.max(...maxs) : null,
    no_upper_limit: false,
  };
}

function classifyQualText(text) {
  if (!text) return null;
  const t = text.toLowerCase();

  // Skip document-checklist sentences ("certificates and mark sheets for every qualification claimed")
  if (/certificates?\s+and\s+mark\s*sheets?\s+for\s+every\s+qualification|original\s+certificates?\s*\(10th|document\s+verification\s*:/i.test(t)) {
    return null;
  }

  const cleaned = t
    .replace(/(?:class\s*10|10th|matric(?:ulation)?|madhyamik)\s*(?:certificate|mark\s*sheet|marksheet)?\s*(?:as\s*proof\s*of|for\s*date\s*of\s*birth|dob)/gi, '')
    .replace(/(?:studied|passed|with|knowledge\s+of)\s+(?:hindi|bengali|tamil|telugu|marathi|gujarati|punjabi|odia|assamese|kannada|malayalam|urdu|konkani|manipuri|mizo|nepali|dogri|kashmiri|sanskrit|english|local\s+language|regional\s+language|state\s+language)\s+(?:at|up\s+to|in|till)\s+(?:class\s*(?:8|10|12|viii|x|xii)|10th|12th|matric(?:ulation)?|madhyamik|secondary|high\s+school|sslc)/gi, '')
    .replace(/(?:class\s*(?:8|10|viii|x)|10th|matric(?:ulation)?|sslc|madhyamik)\s+(?:with|having)\s+(?:hindi|bengali|tamil|telugu|marathi|gujarati|punjabi|odia|assamese|kannada|malayalam|urdu|konkani|local\s+language|regional\s+language)\s+(?:as\s+(?:one\s+of\s+the\s+)?subjects?)/gi, '')
    .replace(/(?:10th|class\s*10|matriculation|madhyamik)\s*(?:and|&|\/)\s*(?:12th|class\s*12|higher\s*secondary)\s*(?:mark\s*sheets?|certificates?)/gi, '')
    .replace(/class(?:es)?\s*(?:i|1)\s*(?:-|to)\s*(?:v|viii|x|xii|5|8|10|12)\b/gi, '');

  const found = [];

  const has10 = /\b(class\s*(?:5|7|8|viii|10|x)\b|10th\s*(?:pass|standard|level|class)|matric(?:ulation)?(?:\s*pass|\s*or\s*equivalent|\s*from|\s*board)?|sslc\b|madhyamik|high\s*school\s*(?:pass|examination)|8th\s*(?:pass|standard)|middle\s*school\s*pass|(?<!higher\s)(?<!senior\s)secondary\s*(?:school\s*)?(?:pass|examination|certificate))\b/i.test(cleaned);

  const has12 = /\b(class\s*(?:12|xii)\b|12th\s*(?:pass|standard|level|class)|10\s*\+\s*2|plus\s*two|\+2\s*(?:pass|stage|level)|higher\s*secondary|senior\s*secondary|intermediate\s*(?:pass|exam|examination|from|\(|with)|hsc\b|puc\b|pre-university|\biti\b|i\.t\.i\.|ncvt|scvt|polytechnic|diploma\s+(?:in|of|from)|d\.?el\.?ed|d\.?ed\.?\b|jbt\b|btc\b|ett\b|ttc\b|ptc\b|gnm\b|anm\b|d\.?pharm|general\s+nursing\s+and\s+midwifery|auxiliary\s+nurse)\b/i.test(cleaned);

  const hasGrad = /\b(graduat(?:e|ion)|bachelor'?s?\s*(?:degree)?|any\s*degree|university\s*degree|law\s*degree|medical\s*degree|engineering\s*degree|nursing\s*degree|degree\s+(?:in|from|recognised)|b\.?a\.?\b|b\.?sc\.?\b|b\.?com\.?\b|b\.?tech\.?\b|b\.?e\.?\b|b\.?ed\.?\b|ll\.?b\.?\b|mbbs\b|bds\b|bams\b|bhms\b|bums\b|b\.?pharm|b\.?v\.?sc|b\.?lib|b\.?p\.?ed|b\.?arch|bba\b|bca\b|ca\s*\/\s*icwa|chartered\s*accountant|three[- ]year\s*degree|four[- ]year\s*degree)\b/i.test(cleaned);

  const hasPG = /\b(post[- ]?graduat(?:e|ion)|master'?s?\s*(?:degree)?|pg\s*degree|m\.?a\.?\b|m\.?sc\.?\b|m\.?com\.?\b|m\.?tech\.?\b|m\.?e\.?\b|m\.?ed\.?\b|m\.?pharm|m\.?lib|m\.?v\.?sc|mba\b|mca\b|ll\.?m\.?\b|md\s*\/\s*ms|m\.?d\.?\b|m\.?s\.?\b|ph\.?d\.?\b|ugc[- ]net|csir[- ]net)\b/i.test(cleaned);

  const explicitGradOnly = /\b(graduation\s+in\s+any\s+discipline|bachelor'?s?\s+degree\s+(?:in|from)|must\s+(?:hold|possess|have)\s+(?:a\s+)?(?:bachelor|graduat|degree|ll\.?b|mbbs|b\.?tech|b\.?e\.?|b\.?sc)|a\s+law\s+degree|degree\s+in\s+law|bar\s+council\s+of\s+india)\b/i.test(cleaned);
  const explicitPGOnly = /\b(master'?s?\s+degree\s+(?:in|with|from)|post[- ]?graduat(?:e|ion)\s+(?:degree\s+)?(?:in|with|from)|md\/ms|ph\.?d\.?\s+(?:in|from))\b/i.test(cleaned);
  const explicitLowerEntry = /\b(class\s*(?:8|10|12)\s*pass|10th\s*pass|12th\s*pass|10\s*\+\s*2\s*(?:pass|or\s*equivalent)|plus\s*two|matriculation\s*(?:pass|or\s*equivalent)|higher\s*secondary\s*(?:pass|examination)|senior\s*secondary|diploma\s+in|gnm\b|anm\b|d\.?el\.?ed|d\.?pharm|\biti\b|jbt\b|btc\b|ttc\b|ptc\b)\b/i.test(cleaned);

  if (has10 && !explicitGradOnly && !explicitPGOnly) found.push('10');
  if (has12 && !explicitGradOnly && !explicitPGOnly) found.push('12');

  if (has12 && /\b(or\s+(?:b\.?sc|b\.?tech|b\.?e\.?|graduat|bachelor|degree)|diploma\s+(?:in|or)|gnm\b|anm\b|d\.?el\.?ed|d\.?pharm|10\s*\+\s*2\s*(?:with|pass|or)|12th\s*(?:pass|with|or)|plus\s*two|higher\s*secondary|senior\s*secondary|\biti\b|jbt\b|btc\b|ttc\b|ptc\b)\b/i.test(cleaned)) {
    found.push('12');
  }
  if (has10 && /\b(10th\s*pass|class\s*(?:5|7|8|10)\s*pass|matric(?:ulation)?\s*(?:pass|or\s*equivalent)|sslc\s*(?:\(10th|\s*pass)|8th\s*pass|peon|mts|group\s*d|attendant|constable|tradesman|driver|cook|helper|sweeper|watchman|guard|gds|warder|forest\s*guard|home\s*guard|class\s*iv)\b/i.test(cleaned)) {
    found.push('10');
  }

  if (hasGrad) found.push('graduate');
  if (hasPG) {
    if (!hasGrad && !has12 && !has10) found.push('post_graduate');
    else if (explicitPGOnly && !explicitLowerEntry && !/\b(or\s+(?:bachelor|graduat|b\.?sc|b\.?tech|b\.?a\.?|b\.?com)|bachelor'?s?\s+degree\s+(?:or|for)|graduate\s+(?:or|for))\b/i.test(cleaned)) {
      return 'post_graduate';
    }
  }

  if (found.length === 0) return null;
  found.sort((a, b) => QUAL_ORDER[a] - QUAL_ORDER[b]);
  return found[0];
}

function extractFromIntro(exam, blocks, manualText) {
  const result = {
    min_age: null,
    max_age: null,
    no_upper_age_limit: false,
    min_qualification: null,
    no_age_relaxation: false,
    obc_relax: 3,
    sc_st_relax: 5,
    pwbd_relax: 10,
    esm_mode: null,
    esm_fixed_years: null,
    esm_max_cap: null,
    esm_quota: null,
    ex_capf_mode: null,
    ex_capf_years: null,
    agniveer_years: null,
    physical_required: null,
    gender_restriction: null,
    marital_restriction: null,
    domicile_required: null,
    companion_ref: null,
    qual_evidence: null,
  };

  let sections = [];
  if (blocks && blocks.length > 0) sections = parseSections(blocks);
  else if (manualText) sections = [{ heading: 'MANUAL', blocks: [{ type: 'paragraph', content: manualText }] }];
  else return result;

  const allBlocks = blocks || [{ type: 'paragraph', content: manualText }];

  const introFullText = allBlocks.slice(0, 15).map(blockToText).join(' ');
  const compMatch = introFullText.match(/(?:via|through|within|same\s+combined|companion(?:\s+guide|\s+document)?|described\s+in)\s+(?:the\s+)?["“']?([A-Z][A-Za-z0-9&/\s-]{3,45}(?:Exam|Examination|Group\s*[1-4A-D]|Class\s*1\s*&\s*2|CET\s*Group\s*[CD]|PCS|CCE|Junior\s+Scale\s+Officer|State\s+Service))["”']?/);
  if (compMatch) result.companion_ref = compMatch[1].trim();

  const esmBlocks = allBlocks.filter(b => b.id && b.id.startsWith('esm-v2'));
  const excapfBlocks = allBlocks.filter(b => b.id && b.id.startsWith('excapf-v2'));
  const esmText = esmBlocks.map(blockToText).join('\n');
  const excapfText = excapfBlocks.map(blockToText).join('\n');

  let goldUpperAge = null;
  if (esmText) {
    if (/no\s+upper\s+age\s+limit/i.test(esmText)) {
      result.no_upper_age_limit = true;
      result.min_age = 18;
    }
    const esmUpper = esmText.match(/upper\s+age\s+limit(?:\s+in\s+[^:]{1,40})?\s*(?::|is)\s*(\d{2})\s*years/i);
    if (esmUpper) {
      const u = parseInt(esmUpper[1], 10);
      if (u >= 18 && u <= 60) goldUpperAge = u;
    }

    if (/no\s+(?:ex-servicemen|esm)\s+age\s+relaxation|only\s+if\s+he\/she\s+is\s+still\s+within\s+the\s+age\s+window|no\s+age\s+relaxation\s+(?:for\s+ex-servicemen|of\s+any\s+kind)|does\s+not\s+(?:grant|give|provide)\s+(?:any\s+)?age\s+relaxation/i.test(esmText)) {
      result.esm_mode = 'none';
    } else if (/(?:length|period|number\s+of\s+years)\s+of\s+(?:their\s+)?(?:military|defence|armed\s+forces)?\s*service\s*(?:plus|\+)\s*3\s*years|3\s*years\s*(?:plus|\+|after\s+deducting)\s*(?:the\s+)?(?:actual\s+)?(?:length|period|number\s+of\s+years)?\s*(?:of\s+)?(?:their\s+)?(?:military|defence|armed\s+forces)?\s*service|service\s*\+\s*3\s*years|deduct(?:ing)?\s+(?:their\s+)?(?:actual\s+)?(?:period|length)\s+of\s+(?:military|defence|armed\s+forces)\s+service|age\s+reduced\s+by\s+the\s+length\s+of\s+(?:their\s+)?military\s+service|relaxes\s+the\s+upper\s+age\s+limit\s+for\s+ex-servicemen\s+to\s+the\s+extent\s+of\s+the\s+period\s+of\s+service/i.test(esmText)) {
      result.esm_mode = 'service_plus_3';
      const capM = esmText.match(/(?:maximum(?:\s+age)?\s*(?:limit\s*)?(?:of\s*)?|up\s*to\s*(?:a\s+maximum\s+of\s*)?|capped\s+at\s*|not\s+exceed(?:ing)?\s*)(\d{2})\s*years/i);
      if (capM) {
        const cap = parseInt(capM[1], 10);
        if (cap >= 35 && cap <= 60) result.esm_max_cap = cap;
      }
    } else if (/(?:service\s*\+\s*5\s*years|5\s*years\s*(?:plus|\+)\s*(?:length|period)\s+of\s+service)/i.test(esmText)) {
      result.esm_mode = 'service_plus_5';
    } else {
      const fixedM = esmText.match(/age\s+relaxation\s*\((\d{1,2})\s*years?\)|(?:get|allow(?:ed|s)?|granted|relaxation\s+(?:of|is|:))\s*(?:up\s*to\s*)?(\d{1,2})\s*years?\s*(?:relaxation|in\s+the\s+upper\s+age)/i);
      if (fixedM) {
        const yrs = parseInt(fixedM[1] || fixedM[2], 10);
        if (yrs >= 1 && yrs <= 15) {
          result.esm_mode = 'fixed';
          result.esm_fixed_years = yrs;
        }
      }
    }

    const hasPosQuota = /\d+\s*%\s*(?:of\s+(?:the\s+)?(?:total\s+)?(?:vacancies|posts)\s+(?:are\s+)?reserved|reservation|horizontal\s+reservation)|horizontal\s+reservation|posts\s+for\s+ex-servicemen\s+are\s+shown\s+separately|separate\s+ex-servicemen\s+vacancies|reserved\s+for\s+ex-servicemen|reservation\s+for\s+ex-servicemen\s+applies|ex-servicemen\s+vacancies\s+within/i.test(esmText);
    const hasNegQuota = /no\s+(?:reserved\s+)?(?:quota|reservation)\s+for\s+ex-servicemen|no\s+ex-servicemen\s+(?:quota|reservation)|this\s+exam\s+has\s+no\s+esm\s+quota|no\s+separate\s+(?:quota|reservation)\s+for\s+ex-servicemen|there\s+is\s+no\s+esm\s+(?:quota|reservation)|no\s+reservation\s+for\s+ex-servicemen\s+in\s+officer/i.test(esmText);
    if (hasPosQuota) result.esm_quota = true;
    else if (hasNegQuota) result.esm_quota = false;
  }

  if (excapfText) {
    if (/no\s+upper\s+age\s+limit/i.test(excapfText) && !result.max_age) {
      result.no_upper_age_limit = true;
      result.min_age = result.min_age || 18;
    }
    if (/no\s+(?:separate\s+)?(?:ex-capf\s+)?(?:quota\s+or\s+)?age\s+relaxation|cannot\s+claim\s+esm\s+(?:reservation,\s*)?esm\s+age\s+relaxation|only\s+the\s+normal\s+relaxation\s+of\s+their\s+own\s+category/i.test(excapfText)) {
      result.ex_capf_mode = 'none';
      result.ex_capf_years = 0;
    } else {
      const capfYrs = excapfText.match(/(\d{1,2})\s*years?\s*(?:age\s+)?relaxation/i);
      if (capfYrs) {
        result.ex_capf_mode = 'fixed';
        result.ex_capf_years = parseInt(capfYrs[1], 10);
      } else {
        result.ex_capf_mode = 'none';
        result.ex_capf_years = 0;
      }
    }
    if (!goldUpperAge) {
      const capfUpper = excapfText.match(/upper\s+age\s+limit(?:\s+in\s+[^:]{1,40})?\s*(?::|is)\s*(\d{2})\s*years/i);
      if (capfUpper) {
        const u = parseInt(capfUpper[1], 10);
        if (u >= 18 && u <= 60) goldUpperAge = u;
      }
    }
  }

  const strongAges = [];
  const weakAges = [];
  const qualTexts = [];
  const relaxTexts = [];
  const physicalTexts = [];
  const agniveerTexts = [];
  const fallbackTexts = [];

  for (const sec of sections) {
    const h = sec.heading.toLowerCase();
    const isSkipSec = /syllabus|exam\s*pattern|selection\s*process|application\s*fee|how\s+to\s+apply|documents?\s+(?:needed|required|at\s+interview)|preparation\s+tips|salary|pay\s+scale|books|important\s+(?:website\s+)?links|vacancy\s+distribution|exam\s+centres/i.test(h);
    if (isSkipSec && !/eligib|age|qualif/i.test(h)) continue;

    const isAgeSec = /\bage\s*(?:limit|criteria|requirement|bracket|window|relax)/i.test(h);
    const isQualSec = /qualif|educational|academic|eligibility/i.test(h);
    const isEligOrOverview = isAgeSec || isQualSec || /overview|about|summary|highlights|key\s+details|post|introduction|top|manual/i.test(h);

    for (const b of sec.blocks) {
      if (b.id && /^(esm|excapf)-v2/.test(b.id)) continue;

      if (b.type === 'table') {
        const rows = b.rows || [];
        const headerRow = rows[0]?.cells?.map(strip).map(c => c.toLowerCase()) || [];
        const ageColIdx = headerRow.findIndex(c => /age\s*(?:limit|range)|upper\s*age|\bage\b/i.test(c) && !/language|stage|weightage|percentage|relax/i.test(c));
        const qualColIdx = headerRow.findIndex(c => /qualif|educat|eligibility/i.test(c));
        const isCategoryAgeTable = headerRow.some(c => /category/i.test(c)) && headerRow.some(c => /upper\s*age|age\s*(?:limit|range)|max.*age/i.test(c));

        for (let ri = 0; ri < rows.length; ri++) {
          const cells = (rows[ri].cells || []).map(strip);
          if (cells.length === 0) continue;
          const k = (cells[0] || '').toLowerCase();
          const val = cells.slice(1).join(' | ');

          if (isCategoryAgeTable && ri > 0) {
            if (/general|unreserved|\bur\b|open|ews/i.test(k) && !/pwbd|pwd|\bph\b|disab|esm|ex-servicemen|obc|\bsc\b|\bst\b|widow|divorced|departmental|sports/i.test(k) && ageColIdx >= 0 && cells[ageColIdx]) {
              strongAges.push({ text: cells[ageColIdx], opts: { isAgeContext: true } });
            }
            if (/obc|sc|st|pwbd|pwd|ph|esm|ex-servicemen/i.test(k)) {
              relaxTexts.push(cells.join(' | '));
            }
            continue;
          }

          if (/^min(?:imum)?\s*age|^lower\s*age/i.test(k)) {
            strongAges.push({ text: val, opts: { isAgeContext: true, minOnly: true } });
          } else if (/^max(?:imum)?\s*age|^upper\s*age/i.test(k) && !/relax/i.test(k)) {
            strongAges.push({ text: val, opts: { isAgeContext: true, maxOnly: true } });
          } else if (/(?:^|\b)age\s*(?:limit|criteria|range|requirement|bracket)?\b/i.test(k) && !/relax|cut[- ]?off|stage|language/i.test(k)) {
            strongAges.push({ text: val, opts: { isAgeContext: true } });
          } else if (/age\s*relax/i.test(k)) {
            relaxTexts.push(val);
          } else if (/qualif|educat|academic|^eligibility/i.test(k)) {
            qualTexts.push(val);
          } else if (/marital/i.test(k)) {
            if (/unmarried/i.test(val)) result.marital_restriction = 'Single';
          } else if (/^gender|^sex/i.test(k)) {
            if (/\b(?:only\s+male|male\s+only|male\s+candidates\s+only)\b/i.test(val) && !/female|women/i.test(val)) result.gender_restriction = 'Male';
            else if (/\b(?:only\s+female|female\s+only|women\s+only|female\s+candidates\s+only)\b/i.test(val) && !/\bmale\b/i.test(val.replace(/female/gi, ''))) result.gender_restriction = 'Female';
          } else if (/domicile|residen/i.test(k)) {
            if (/mandatory|required|must\s+be\s+a\s+(?:domicile|permanent\s+resident|resident)/i.test(val)) result.domicile_required = true;
          } else if (/physical|height|chest/i.test(k)) {
            physicalTexts.push(cells.join(' | '));
          } else if (isQualSec && ri > 0 && !/nationality|fee|attempt|selection|stage|salary|pay|experience|practice|domicile|language|citizenship/i.test(k)) {
            if (/degree|graduat|10th|12th|10\+2|plus\s*two|matric|sslc|diploma|d\.?el\.?ed|b\.?ed|ll\.?b|mbbs|gnm|anm|pharm|master|post[- ]?grad|higher\s*secondary|senior\s*secondary|class\s*(?:8|10|12)/i.test(val)) {
              qualTexts.push(val);
            }
            if (/years?|yrs?|age|no\s+upper/i.test(val) && !/experience|practice|obc|sc\s*\/\s*st|pwbd|pwd/i.test(k)) {
              weakAges.push({ text: val, opts: { isAgeContext: false } });
            }
          }

          if (ri > 0 && ageColIdx >= 0 && cells[ageColIdx] && !isCategoryAgeTable && !/obc|sc\s*\/\s*st|pwbd|pwd|esm|ex-servicemen|widow/i.test(k)) {
            strongAges.push({ text: cells[ageColIdx], opts: { isAgeContext: true } });
          }
          if (ri > 0 && qualColIdx >= 0 && cells[qualColIdx]) {
            qualTexts.push(cells[qualColIdx]);
          }
        }
      } else {
        const txt = blockToText(b);
        if (!txt) continue;

        if (isAgeSec) {
          strongAges.push({ text: txt, opts: { isAgeContext: true } });
          if (/relax/i.test(h) || /relax/i.test(txt)) relaxTexts.push(txt);
        }
        if (/qualif|educational|academic/i.test(h)) qualTexts.push(txt);
        if (/agniveer/i.test(h)) agniveerTexts.push(txt);
        if (/physical\s*(?:standard|efficiency|test|fitness|requirement)|pst|pet/i.test(h)) physicalTexts.push(txt);

        for (const line of txt.split('\n')) {
          if (/^(?:•|➤|[-*])?\s*(?:essential\s+|minimum\s+)?(?:educational?(?:\/professional)?|academic|professional)\s+qualif/i.test(line)) {
            qualTexts.push(line);
          }
          if (/^(?:•|➤|[-*])?\s*(?:age\s+limit|upper\s+age|minimum\s+age|maximum\s+age|age\s*:)/i.test(line)) {
            strongAges.push({ text: line, opts: { isAgeContext: true } });
          }
          if (/no\s+(?:upper|maximum)\s+age\s+limit|no\s+age\s+bar/i.test(line)) {
            strongAges.push({ text: line, opts: { isAgeContext: true } });
          }
        }

        if (isEligOrOverview) {
          fallbackTexts.push(txt);
          if (/age\s*limit|upper\s+age|minimum\s+age|maximum\s+age|years\s+of\s+age|years\s+as\s+on|age\s+bracket|age\s+band/i.test(txt)) {
            weakAges.push({ text: txt, opts: { isAgeContext: false } });
          }
          if (/qualif|degree|graduat|10th|12th|10\+2|plus\s*two|matric|diploma|b\.?ed|d\.?el\.?ed|ll\.?b|mbbs|nursing|gnm|anm|pharm|master|post[- ]?grad/i.test(txt)) {
            if (/eligib|qualif|must\s+(?:have|hold|possess)|passed\s+(?:class|10|12|higher|senior|matric|intermediate)|degree\s+(?:in|from)|graduation\s+in|diploma\s+in/i.test(txt)) {
              qualTexts.push(txt);
            }
          }
          if (/age\s*relax|relaxation/i.test(txt)) relaxTexts.push(txt);
          if (/agniveer/i.test(txt) && !/agniveers?:\s*5\/3\s*years/i.test(txt)) agniveerTexts.push(txt);
        }
      }
    }
  }

  const processAgeList = (list) => {
    for (const item of list) {
      const at = item.text;
      const beforeRelax = at.split(/\b(?:age\s+relaxation|relaxation\s*:|sc\/st\s*:|obc\s*:|ex-servicemen\s*:|pwbd\s*:)/i)[0];
      const parsed = extractAgeFromText(beforeRelax, item.opts) || extractAgeFromText(at, item.opts);
      if (!parsed) continue;
      if (parsed.no_upper_limit) {
        result.no_upper_age_limit = true;
        if (parsed.min && result.min_age === null) result.min_age = parsed.min;
        continue;
      }
      if (parsed.min !== null && (result.min_age === null || parsed.min < result.min_age)) {
        result.min_age = parsed.min;
      }
      if (parsed.max !== null) {
        if (result.max_age === null || parsed.max > result.max_age) {
          result.max_age = parsed.max;
        }
      }
    }
  };

  processAgeList(strongAges);
  if (result.max_age === null && !result.no_upper_age_limit) processAgeList(weakAges);
  if (goldUpperAge !== null && !result.no_upper_age_limit) result.max_age = goldUpperAge;
  if (result.max_age === null && !result.no_upper_age_limit) {
    for (const ft of fallbackTexts) {
      const beforeRelax = ft.split(/\b(?:age\s+relaxation|relaxation|sc\/st|obc|ex-servicemen|pwbd)/i)[0];
      const p = extractAgeFromText(beforeRelax, { isAgeContext: false });
      if (p) {
        if (p.no_upper_limit) { result.no_upper_age_limit = true; result.min_age = p.min || 18; break; }
        if (p.max) { result.min_age = p.min ?? result.min_age; result.max_age = p.max; break; }
      }
    }
  }

  if (result.min_age !== null && result.max_age !== null && result.min_age >= result.max_age) {
    if (result.max_age <= 21) result.max_age = null;
    else result.min_age = 18;
  }

  const qualFound = [];
  for (const qt of qualTexts) {
    const q = classifyQualText(qt);
    if (q) qualFound.push({ q, qt });
  }
  if (qualFound.length === 0) {
    for (const ft of fallbackTexts) {
      const q = classifyQualText(ft);
      if (q) { qualFound.push({ q, qt: ft }); break; }
    }
  }
  if (qualFound.length > 0) {
    qualFound.sort((a, b) => QUAL_ORDER[a.q] - QUAL_ORDER[b.q]);
    result.min_qualification = qualFound[0].q;
    result.qual_evidence = qualFound[0].qt.slice(0, 140);
  }

  const fullRelax = relaxTexts.join(' ');
  if (/no\s+age\s+relaxation\s+of\s+any\s+kind|age\s+relaxation\s*[:|-]?\s*none\b|no\s+relaxation\s+in\s+(?:the\s+)?upper\s+age/i.test(fullRelax)) {
    result.no_age_relaxation = true;
    result.obc_relax = 0;
    result.sc_st_relax = 0;
    result.pwbd_relax = 0;
    if (!result.esm_mode) result.esm_mode = 'none';
  } else {
    const obcM = fullRelax.match(/(?<!pwbd[^.;]{0,15})\bobc(?:\s*\([^)]*\))?[^.;]{0,25}?(?:\+\s*)?(\d{1,2})\s*years?/i);
    if (obcM) {
      const v = parseInt(obcM[1], 10);
      if (v >= 1 && v <= 5) result.obc_relax = v;
    }
    const scM = fullRelax.match(/(?<!pwbd[^.;]{0,15})\bsc\s*\/?\s*st(?:\s*\([^)]*\))?[^.;]{0,25}?(?:\+\s*)?(\d{1,2})\s*years?/i);
    if (scM) {
      const v = parseInt(scM[1], 10);
      if (v >= 1 && v <= 10) result.sc_st_relax = v;
    }
    const pwM = fullRelax.match(/(?:pwbd|pwd|ph|disabilit)[^.;]{0,40}?(?:\+\s*)?(\d{1,2})\s*years?/i);
    if (pwM) {
      const v = parseInt(pwM[1], 10);
      if (v >= 5 && v <= 15) result.pwbd_relax = v;
    }
  }

  const fullAgni = agniveerTexts.join(' ');
  const isUniformedExam = /\b(capf|cisf|crpf|bsf|itbp|ssb|assam\s*rifles|police|constable|sub[\s-]*inspector|rpf|forest\s*guard|fire|jail|warder|home\s*guard|excise|coast\s*guard)\b/i.test(`${exam.exam_name || ''} ${exam.conducting_body || ''}`);
  if (fullAgni) {
    if (/no\s+(?:dedicated\s+)?(?:ex-)?agniveer\s+(?:reservation|quota|age\s+relaxation)|does\s+not\s+(?:carry|have|provide)\s+(?:a\s+specific\s+)?(?:ex-)?agniveer|non-uniformed/i.test(fullAgni)) {
      result.agniveer_years = 0;
    } else if (isUniformedExam && /\b5\s*years?\b/i.test(fullAgni) && /first\s*batch|agniveer/i.test(fullAgni)) {
      result.agniveer_years = 5;
    } else if (isUniformedExam && /\b3\s*years?\b/i.test(fullAgni) && /agniveer/i.test(fullAgni)) {
      result.agniveer_years = 3;
    } else {
      result.agniveer_years = 0;
    }
  }

  const physJoin = physicalTexts.join(' ');
  if (physJoin && /\b(height|chest|1\d{2}\s*cm|running|race|pet|pst|physical\s+efficiency|physical\s+standard|long\s+jump|high\s+jump)\b/i.test(physJoin) && !/no\s+physical\s+test|not\s+applicable/i.test(physJoin)) {
    result.physical_required = true;
  }
  const fullNameLower = (exam.exam_name || '').toLowerCase();
  if (/\b(male\s+only|\-\s*male\b|\(male\))/i.test(fullNameLower)) result.gender_restriction = 'Male';
  if (/\b(female\s+only|\-\s*female\b|\(female\)|lady\s+(?:constable|si|sub|supervisor)|mahila|military\s+nursing\s+service|\bmns\b|anganwadi|anm\b)/i.test(fullNameLower)) result.gender_restriction = 'Female';

  return result;
}

function applyVerifiedFallback(rec, exam) {
  const name = (exam.exam_name || '').toLowerCase();
  const body = (exam.conducting_body || '').toLowerCase();
  const track = canonicalizeTrack(exam);
  const hay = `${name} ${body}`;

  let usedAgeFallback = false;
  let usedQualFallback = false;

  const isStrictGradTitle = /\b(judicial\s+service|civil\s+judge|munsiff|magistrate|sub[\s-]*inspector|\bsi\b|\bdsp\b|deputy\s+collector|mamlatdar|assistant\s+director|junior\s+scale\s+officer|civil\s+services|\bwbcs\b|\buppcs\b|\bbpsc\b|\bopsc\b|\brpsc\s*ras\b|\bmpsc\b|\btpsc\b|\bapsc\b|\bjpsc\b|\bcgpsc\b|\bhpsc\b|\bhppsc\b|\bukpsc\b|\bappsc\s*group\s*[12]\b|\btspsc\s*group\s*[12]\b|assistant\s+engineer|\bae\b|medical\s+officer|\bgdmo\b|veterinary\s+(?:officer|surgeon)|probationary\s+officer|\bpo\b|circle\s+based\s+officer|\bcbo\b|local\s+bank\s+officer|\blbo\b|specialist\s+officer|\bso\b|assistant\s+manager|grade\s*[ab]\b|scale\s*[i12]|combined\s+graduate|cgl\b|rbi\s+assistant|irdai\s+assistant|ibps\s+(?:clerk|rrb\s*clerk|po)|sbi\s+(?:clerk|po)|ssc\s*tech|cds\b|afcat\b|capf\s*(?:\(ac\)|assistant\s+commandant)|assistant\s+commandant|scientific\s+officer|scientist|research\s+officer|forest\s+range\s+officer|acf\b|rfo\b|block\s+development\s+officer|\bbdo\b|tehsildar|naib\s+tehsildar|excise\s+inspector|drug\s+inspector|food\s+safety\s+officer|\bslst\b|tgt\b)\b/i.test(name);
  const isStrictPGTitle = /\b(assistant\s+professor|lecturer|pgt\b|post\s+graduate\s+teacher|medical\s+specialist|senior\s+resident|professor)\b/i.test(name);
  const isStrict12Title = /\b(nda\b|tes\b|chsl\b|stenographer|head\s+constable|constable.*driver|wireless\s+operator|primary\s+teacher|\bprt\b|tet\b|ctet\b|ktet\b|htet\b|uptet\b|reet\b|btet\b|pstet\b|otet\b|jtet\b|staff\s+nurse|pharmacist|junior\s+engineer|\bje\b|technician|lab\s+technician|radiographer|anm\b|gnm\b|ldc\b|lower\s+division\s+clerk|junior\s+secretariat|patwari|lekhpal|forest\s+guard|fireman|navik\s*\(gd|airmen|agniveer\s+vayu)\b/i.test(name);

  if (rec.min_qualification === null) {
    usedQualFallback = true;
    if (isStrictPGTitle) rec.min_qualification = 'post_graduate';
    else if (isStrictGradTitle || track === 'JUDICIARY' || track === 'CIVIL_SERVICES') rec.min_qualification = 'graduate';
    else if (isStrict12Title || track === 'TEACHING' || track === 'NURSING' || track === 'ENGINEERING') rec.min_qualification = '12';
    else if (/\b(peon|mts\b|group\s*d|attendant|constable|tradesman|sweeper|watchman|guard|gds\b|warder|home\s+guard|civil\s+defence|matric|class\s*iv|office\s+assistant\s*\(peon\))\b/i.test(name)) rec.min_qualification = '10';
    else if (exam.metadata?.min_qualification) rec.min_qualification = exam.metadata.min_qualification;
    else rec.min_qualification = 'graduate';
  } else {
    if (isStrictPGTitle && QUAL_ORDER[rec.min_qualification] < QUAL_ORDER['post_graduate'] && !/tgt|prt|diploma|bachelor|graduate/i.test(rec.qual_evidence || '')) {
      rec.min_qualification = 'post_graduate';
    } else if (isStrictGradTitle && !/\b(constable|peon|mts|group\s*d|clerk\s*\/\s*peon|cho\b|nursing\s+officer|gnm|inter\s*level)\b/i.test(name) && QUAL_ORDER[rec.min_qualification] < QUAL_ORDER['graduate']) {
      const ev = (rec.qual_evidence || '').toLowerCase();
      if (!(/\b(gnm|diploma|10\+2|12th\s*pass|higher\s*secondary)\b/.test(ev) && /cho|nurse|nursing|clerk|assistant|inspector|technician/.test(name))) {
        rec.min_qualification = 'graduate';
      }
    }
  }

  if (/rrb\s*ntpc/i.test(name) && rec.min_age > 18) rec.min_age = 18;

  if (rec.max_age === null && !rec.no_upper_age_limit) {
    usedAgeFallback = true;
    if (/\btet\b|ctet|ktet|htet|stet|reet|b\.?ed\s*entrance/i.test(name)) {
      rec.no_upper_age_limit = true;
      rec.min_age = rec.min_age || 18;
    } else if (/\bnda\b|national\s+defence\s+academy|\btes\b/i.test(name)) {
      rec.min_age = 16.5; rec.max_age = 19.5; rec.no_age_relaxation = true; rec.esm_mode = 'none';
    } else if (/\bagniveer\b/i.test(name)) {
      rec.min_age = 17.5; rec.max_age = 21; rec.no_age_relaxation = true; rec.esm_mode = 'none';
    } else if (/\b(ssc\s*tech|tgc|jag)\b/i.test(name)) {
      rec.min_age = 20; rec.max_age = 27; rec.no_age_relaxation = true; rec.esm_mode = 'none';
    } else if (/\bcds\b/i.test(name)) {
      rec.min_age = 19; rec.max_age = 25; rec.no_age_relaxation = true; rec.esm_mode = 'none';
    } else if (/\bafcat\b/i.test(name)) {
      rec.min_age = 20; rec.max_age = 26; rec.no_age_relaxation = true; rec.esm_mode = 'none';
    } else if (/navik|yantrik/i.test(name)) {
      rec.min_age = 18; rec.max_age = 22; rec.esm_mode = 'none';
    } else if (/jco|junior\s+commissioned/i.test(name)) {
      rec.min_age = 25; rec.max_age = 34; rec.esm_mode = 'none';
    } else if (/judicial\s+service|civil\s+judge|munsiff/i.test(name)) {
      rec.min_age = rec.min_age || 21; rec.max_age = 35;
    } else if (/police.*constable|constable.*police|home\s+guard/i.test(name)) {
      rec.min_age = rec.min_age || 18; rec.max_age = 27;
    } else if (/police.*sub[\s-]*inspector|police.*\bsi\b/i.test(name)) {
      rec.min_age = rec.min_age || 20; rec.max_age = 28;
    } else if (/bank|ibps|sbi|rbi|irdai|nabard|sebi|sidbi|lic|niacl|gic/i.test(hay)) {
      rec.min_age = rec.min_age || 20; rec.max_age = /peon|office\s+assistant|clerk/i.test(name) ? 28 : 30;
    } else if (/assistant\s+professor|medical\s+specialist|nhm|contract/i.test(name)) {
      rec.min_age = rec.min_age || 21; rec.max_age = 40;
    } else if (rec.state_ut) {
      rec.min_age = rec.min_age || 18; rec.max_age = 37;
    } else {
      rec.min_age = rec.min_age || 18; rec.max_age = 32;
    }
  }

  if (rec.min_age === null) {
    rec.min_age = rec.min_qualification === 'graduate' || rec.min_qualification === 'post_graduate' ? 21 : 18;
  }
  if (rec.max_age !== null && rec.min_age >= rec.max_age) {
    rec.min_age = Math.min(18, rec.max_age - 3);
  }

  if (!rec.esm_mode) {
    if (rec.no_age_relaxation || /\b(nda|tes|cds|afcat|agniveer|ssc\s*tech|tgc|jag|navik|yantrik|jco)\b/i.test(name)) {
      rec.esm_mode = 'none';
    } else if (rec.min_qualification === 'post_graduate' || /\b(upsc|ias|ips|ifs|capf.*ac|assistant\s+commandant|po\b|probationary|grade\s*[ab]|scale\s*[i12]|officer|manager|scientist|scientific\s+officer|professor|judicial|civil\s+judge|dsp|deputy\s+collector|mamlatdar|assistant\s+director|pcs|wbcs|ras|kas|bpsc|mpsc|rpsc|appsc|tspsc|tnpsc\s*group\s*1)\b/i.test(name)) {
      rec.esm_mode = 'fixed';
      rec.esm_fixed_years = 5;
    } else {
      rec.esm_mode = 'service_plus_3';
      rec.esm_max_cap = rec.esm_max_cap || (track === 'POLICE_CAPF' && rec.state_ut ? 45 : 50);
    }
  }

  if (!rec.ex_capf_mode) {
    rec.ex_capf_mode = 'none';
    rec.ex_capf_years = 0;
  }

  if (rec.agniveer_years === null) {
    if (/\b(ssc\s*gd|capf.*constable|cisf|crpf|bsf|itbp|ssb\s*constable|assam\s*rifles|rpf)\b/i.test(name)) {
      rec.agniveer_years = 5;
    } else {
      rec.agniveer_years = 0;
    }
  }

  return { usedAgeFallback, usedQualFallback };
}

async function fetchAll(table, sel) {
  let out = [], from = 0;
  while (true) {
    const { data, error } = await sb.from(table).select(sel).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out = out.concat(data);
    if (data.length < 1000) break;
    from += 1000;
  }
  return out;
}

async function main() {
  console.log(`[sync-eligibility] Loading exams, lc_exams, lc_exam_intro, resources... (DRY_RUN=${DRY_RUN})`);
  const [exams, lcExams, intros, resources] = await Promise.all([
    fetchAll('exams', 'exam_id, exam_name, conducting_body, career_track, state_ut, is_state_specific, base_url, region_id, metadata, has_hindi_subject'),
    fetchAll('lc_exams', 'id, name, category, region:lc_regions(name, level)'),
    fetchAll('lc_exam_intro', 'exam_id, source, resource_id, manual_body'),
    fetchAll('resources', 'resource_id, storage_base_url, metadata_url'),
  ]);

  const lcMap = new Map(lcExams.map(x => [x.id, x]));
  const introMap = new Map(intros.map(i => [i.exam_id, i]));
  const resMap = new Map(resources.map(r => [r.resource_id, r]));

  async function loadIntroBlocks(examId, intro) {
    if (CACHE_DIR) {
      const f = path.join(CACHE_DIR, `${examId}.json`);
      if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')).blocks || [];
    }
    if (!intro?.resource_id) return null;
    const res = resMap.get(intro.resource_id);
    if (!res?.storage_base_url) return null;
    const base = res.storage_base_url.endsWith('/') ? res.storage_base_url : `${res.storage_base_url}/`;
    const r = await fetch(`${base}chapters/chapter-1.json`);
    if (r.ok) {
      const t = await r.text();
      if (t.trim().startsWith('{')) return JSON.parse(t).blocks || [];
    }
    return null;
  }

  const rawRecords = new Map();
  for (const ex of exams) {
    const intro = introMap.get(ex.exam_id);
    const lc = lcMap.get(ex.exam_id);
    const loc = resolveCleanStateAndLevel(ex, lc);
    const blocks = await loadIntroBlocks(ex.exam_id, intro);
    const manual = !blocks && intro?.manual_body ? intro.manual_body : null;
    const hasIntro = Boolean(blocks || manual);
    const res = extractFromIntro(ex, blocks, manual);
    rawRecords.set(ex.exam_id, {
      exam: ex,
      hasIntro,
      ...loc,
      ...res,
      eligibility_source: hasIntro ? 'intro_extracted' : 'verified_no_intro',
    });
  }

  // Companion inheritance
  const allRecs = [...rawRecords.values()];
  for (const rec of allRecs) {
    if (!rec.companion_ref) continue;
    if ((rec.max_age !== null || rec.no_upper_age_limit) && rec.min_qualification !== null) continue;
    const refNorm = rec.companion_ref.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const refTokens = refNorm.split(' ').filter(w => w.length > 2 && !['the', 'exam', 'examination', 'combined', 'state'].includes(w));
    if (refTokens.length === 0) continue;
    const parent = allRecs.find(other => {
      if (other.exam.exam_id === rec.exam.exam_id) return false;
      if ((other.state_ut || '') !== (rec.state_ut || '')) return false;
      const oname = other.exam.exam_name.toLowerCase();
      return refTokens.every(tok => oname.includes(tok));
    });
    if (parent) {
      if (rec.max_age === null && !rec.no_upper_age_limit && (parent.max_age !== null || parent.no_upper_age_limit)) {
        rec.min_age = parent.min_age;
        rec.max_age = parent.max_age;
        rec.no_upper_age_limit = parent.no_upper_age_limit;
        rec.eligibility_source = 'intro_companion_inherited';
      }
      if (rec.min_qualification === null && parent.min_qualification !== null) {
        rec.min_qualification = parent.min_qualification;
        rec.eligibility_source = 'intro_companion_inherited';
      }
    }
  }

  // Finalize records & build DB updates + exam_master.json rows
  const dbUpdates = [];
  const masterRows = [];

  for (const rec of allRecs) {
    const { usedAgeFallback, usedQualFallback } = applyVerifiedFallback(rec, rec.exam);
    if ((usedAgeFallback || usedQualFallback) && rec.eligibility_source === 'intro_extracted') {
      rec.eligibility_source = 'intro_partial_verified';
    }
    const canonicalTrack = canonicalizeTrack(rec.exam);
    const esmQuota = rec.esm_mode === 'none'
      ? false
      : (rec.esm_quota !== null ? rec.esm_quota : Boolean(rec.exam.metadata?.ex_servicemen_quota));
    const physicalRequired = rec.physical_required !== null
      ? rec.physical_required
      : Boolean(rec.exam.metadata?.physical_required);
    const domicileRequired = rec.domicile_required !== null
      ? rec.domicile_required
      : Boolean(rec.is_state_specific || rec.exam.metadata?.domicile_required);

    const ageRelaxation = {
      no_relaxation: rec.no_age_relaxation,
      obc: rec.obc_relax,
      sc_st: rec.sc_st_relax,
      pwbd: rec.pwbd_relax,
      esm_mode: rec.esm_mode,
      esm_fixed_years: rec.esm_fixed_years,
      esm_max_cap: rec.esm_max_cap,
      ex_capf_mode: rec.ex_capf_mode,
      ex_capf_years: rec.ex_capf_years,
      agniveer_years: rec.agniveer_years,
    };

    const newMetadata = {
      ...(rec.exam.metadata || {}),
      level: rec.level,
      canonical_track: canonicalTrack,
      min_qualification: rec.min_qualification,
      min_age: rec.min_age,
      max_age: rec.max_age,
      no_upper_age_limit: rec.no_upper_age_limit,
      age_relaxation: ageRelaxation,
      ex_servicemen_quota: esmQuota,
      physical_required: physicalRequired,
      gender_restriction: rec.gender_restriction,
      marital_restriction: rec.marital_restriction,
      domicile_required: domicileRequired,
      eligibility_source: rec.eligibility_source,
      eligibility_synced_at: new Date().toISOString(),
    };

    dbUpdates.push({
      exam_id: rec.exam.exam_id,
      state_ut: rec.state_ut,
      is_state_specific: rec.is_state_specific,
      metadata: newMetadata,
    });

    masterRows.push({
      exam_id: rec.exam.exam_id,
      level: rec.level,
      state_ut: rec.state_ut,
      raw_category: rec.exam.career_track,
      career_track: canonicalTrack,
      conducting_body: rec.exam.conducting_body,
      exam_name: rec.exam.exam_name,
      website: rec.exam.base_url || rec.exam.metadata?.website || null,
      min_qualification: rec.min_qualification,
      min_age: rec.min_age,
      max_age: rec.max_age,
      no_upper_age_limit: rec.no_upper_age_limit,
      age_relaxation: ageRelaxation,
      physical_required: physicalRequired,
      math_required: Boolean(rec.exam.metadata?.math_required),
      technical_trade_preferred: Boolean(rec.exam.metadata?.technical_trade_preferred),
      ncc_bonus: Boolean(rec.exam.metadata?.ncc_bonus),
      sports_quota_eligible: Boolean(rec.exam.metadata?.sports_quota_eligible),
      ex_servicemen_quota: esmQuota,
      domicile_required: domicileRequired,
      english_intensive: Boolean(rec.exam.metadata?.english_intensive),
      gender_restriction: rec.gender_restriction,
      marital_restriction: rec.marital_restriction,
      has_hindi_subject: rec.exam.has_hindi_subject ?? null,
      eligibility_source: rec.eligibility_source,
    });
  }

  console.log(`[sync-eligibility] Prepared ${dbUpdates.length} exam records.`);
  const wbpwo = masterRows.find(r => r.exam_name.includes('Wireless Operator'));
  console.log('[sync-eligibility] Spot-check Wireless Operator:', {
    name: wbpwo?.exam_name, qual: wbpwo?.min_qualification, age: `${wbpwo?.min_age}-${wbpwo?.max_age}`, state: wbpwo?.state_ut
  });

  if (DRY_RUN) {
    console.log('[sync-eligibility] DRY RUN complete — no DB or file writes performed.');
    return;
  }

  // Update Supabase `exams` in parallel batches of 25
  const BATCH = 25;
  let updated = 0;
  let errors = 0;
  for (let i = 0; i < dbUpdates.length; i += BATCH) {
    const slice = dbUpdates.slice(i, i + BATCH);
    const results = await Promise.all(
      slice.map(row =>
        sb
          .from('exams')
          .update({
            state_ut: row.state_ut,
            is_state_specific: row.is_state_specific,
            metadata: row.metadata,
          })
          .eq('exam_id', row.exam_id)
      )
    );
    for (const r of results) {
      if (r.error) {
        errors++;
        if (errors <= 5) console.error('[sync-eligibility] Update error:', r.error.message);
      } else {
        updated++;
      }
    }
  }
  console.log(`[sync-eligibility] Supabase exams updated: ${updated}/${dbUpdates.length} (errors: ${errors})`);

  // Write fresh exam_master.json directly from synced DB records
  const masterPath = path.join(ROOT, 'backend/engine/data/exam_master.json');
  const payload = {
    generated_at: new Date().toISOString(),
    source: 'supabase_exams_synced_from_intros',
    count: masterRows.length,
    exams: masterRows,
  };
  fs.writeFileSync(masterPath, JSON.stringify(payload, null, 2));
  console.log(`[sync-eligibility] Wrote ${masterRows.length} exams to ${masterPath}`);
}

main().catch(err => {
  console.error('[sync-eligibility] Fatal error:', err);
  process.exit(1);
});

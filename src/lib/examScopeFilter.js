/**
 * Shared exam-scope resolution & strict matching helpers for QuizCenter and PyqCenter.
 * Ensures that:
 *   1. Opening a specific exam (?exam=<id>) shows ONLY quizzes / PYQs for that exam
 *      (never falling back to generic subject tags or unrelated recommendations).
 *   2. Opening Quiz Center / PYQ Center directly shows ONLY items matching the user's
 *      explicit target exams (user_exam_targets) and profile recommendations (and
 *      compatible domicile state), rather than dumping all random papers sitewide.
 *   3. All UUID-column queries are guarded against legacy "C-xxxx" IDs via lc_exam_legacy_map.
 */

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BODY_ONLY_TOKENS = new Set([
  'ssc', 'rrb', 'ibps', 'upsc', 'apssb', 'dsssb', 'gsssb', 'jkssb', 'jkpsc', 'ossc',
  'uppsc', 'upsssc', 'wbssc', 'uksssc', 'ukpsc', 'rpsc', 'bpsc', 'mpsc',
  'hpsc', 'ppsc', 'wbpsc', 'cgpsc', 'mppsc', 'tnpsc', 'kpsc', 'appsc',
  'tspsc', 'hppsc', 'jpsc', 'opsc', 'defence', 'defense', 'police', 'bank',
  'banking', 'state', 'central', 'indian', 'exam', 'exams', 'recruitment',
  'government', 'govt', 'service', 'services', 'all', 'test', 'mock',
]);

const GENERIC_SINGLE_WORDS = new Set([
  'constable', 'constables', 'clerk', 'clerks', 'teacher', 'teachers',
  'driver', 'drivers', 'officer', 'officers', 'assistant', 'assistants',
  'principal', 'fireman', 'guard', 'guards', 'nurse', 'supervisor',
  'inspector', 'manager', 'engineer', 'attendant', 'steno', 'stenographer',
  'agniveer', 'volunteer', 'volunteers', 'security', 'pharmacist', 'pharmacists',
  'technician', 'technicians', 'tradesman', 'tradesmen', 'accountant', 'accountants',
  'translator', 'translators', 'auditor', 'auditors', 'typist', 'typists',
  'helper', 'helpers', 'watchman', 'chaprasi', 'staff', 'executive', 'executives',
  'specialist', 'specialists', 'scientific', 'junior', 'senior', 'trainee',
  'trainees', 'probationary', 'apprentice', 'pgt', 'tgt', 'prt', 'sub',
  'lecturer', 'lecturers', 'operator', 'operators', 'chemist', 'librarian',
  'forester', 'patwari', 'mts', 'ldc', 'udc', 'je', 'si', 'asi', 'gds',
]);

const BROAD_CATEGORY_TOKENS = new Set([
  'police', 'police ut', 'defence', 'defense', 'teaching education',
  'teacher recruitment', 'teacher eligibility', 'other government exams',
  'group b services', 'group c services', 'group c d posts', 'health',
  'nursing', 'banking', 'insurance', 'ssc', 'railways', 'state pcs',
  'judiciary', 'central exams', 'state exams', 'ut exams',
]);

// Generic multi-word role/post titles shared across unrelated agencies (e.g.
// Police Sub-Inspector vs RRB RPF Sub Inspector, or IB Security Assistant vs State Police)
const GENERIC_POST_PHRASES = new Set([
  'sub inspector', 'assistant sub inspector', 'head constable', 'constable gd',
  'security assistant', 'technical assistant', 'junior engineer', 'senior engineer',
  'nursing officer', 'staff nurse', 'assistant commandant', 'forest guard',
  'jail warder', 'data entry operator', 'office assistant', 'multi tasking staff',
  'junior assistant', 'senior assistant', 'lab attendant', 'medical officer',
  'post graduate teacher', 'trained graduate teacher', 'primary teacher',
]);

export function normalizeExamText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts safe normalized aliases for an exam name.
 * Example: "NDA – National Defence Academy/ Naval Academy" ->
 *   ["nda national defence academy naval academy", "nda"]
 * Example: "SSC GD Constable (General Duty)" ->
 *   ["ssc gd constable general duty", "ssc gd constable"]
 */
export function extractExamAliases(examInput) {
  const isObj = examInput && typeof examInput === 'object';
  const raw = String(isObj ? (examInput.name || examInput.exam_name || '') : (examInput || '')).trim();
  const categoryNorm = isObj ? normalizeExamText(examInput.category || examInput.conductingBody || '') : '';
  if (!raw) return [];

  const aliases = new Set();
  const fullNorm = normalizeExamText(raw);
  const fullIsGeneric =
    GENERIC_POST_PHRASES.has(fullNorm) ||
    (!fullNorm.includes(' ') &&
      (GENERIC_SINGLE_WORDS.has(fullNorm) || BODY_ONLY_TOKENS.has(fullNorm)));

  if (fullNorm.length >= 2 && !fullIsGeneric) {
    aliases.add(fullNorm);
  }

  // If the exam is an organization-scoped generic role (e.g. "Security" under "BARC"
  // or "MTS" under "India Post"), require the institutional prefix ("barc security").
  if (
    categoryNorm &&
    !BROAD_CATEGORY_TOKENS.has(categoryNorm) &&
    fullNorm.length >= 2 &&
    !fullNorm.includes(categoryNorm)
  ) {
    aliases.add(`${categoryNorm} ${fullNorm}`);
  }

  // Strip parenthetical suffix: "SSC GD Constable (General Duty)" -> "ssc gd constable"
  const noParens = normalizeExamText(raw.replace(/\([^)]*\)/g, ' '));
  if (
    noParens.length >= 3 &&
    !BODY_ONLY_TOKENS.has(noParens) &&
    !GENERIC_SINGLE_WORDS.has(noParens) &&
    !GENERIC_POST_PHRASES.has(noParens)
  ) {
    aliases.add(noParens);
  }

  // Extract prefix before spaced hyphen/en-dash/em-dash/colon: "NDA – National Defence..." -> "nda"
  // Avoid splitting hyphenated compound words like "Sub-Inspector" into "sub".
  const dashSplit = raw.split(/\s+[-–—]\s+|\s*[–—:]\s*/);
  if (dashSplit.length > 1) {
    const prefixNorm = normalizeExamText(dashSplit[0]);
    if (
      prefixNorm.length >= 2 &&
      !BODY_ONLY_TOKENS.has(prefixNorm) &&
      !GENERIC_SINGLE_WORDS.has(prefixNorm)
    ) {
      aliases.add(prefixNorm);
    }
  }

  // Also check short uppercase/code prefix before "(": e.g. "INET (Indian Navy...)" -> "inet"
  const parenPrefixMatch = raw.match(/^([A-Za-z0-9\s/]+?)\s*\(/);
  if (parenPrefixMatch) {
    const preNorm = normalizeExamText(parenPrefixMatch[1]);
    if (
      preNorm.length >= 2 &&
      !BODY_ONLY_TOKENS.has(preNorm) &&
      !GENERIC_SINGLE_WORDS.has(preNorm)
    ) {
      aliases.add(preNorm);
    }
  }

  return [...aliases];
}

/**
 * Strict matching for unlinked quizzes or PYQs (where lc_exam_id is null or unchecked).
 * Checks exam_name, title, and source_file/filename so unlinked records with missing
 * or generic exam_name tags can still be matched accurately without cross-leaking
 * items whose lc_exam_id already points to another exam UUID.
 */
export function matchesExamNameStrict(item, examNames, { allowLinkedMismatch = false } = {}) {
  if (!item) return false;
  if (!allowLinkedMismatch && item.lc_exam_id) {
    // Item is explicitly linked to some other exam UUID, so never cross-match by text.
    return false;
  }

  const namesList = Array.isArray(examNames) ? examNames : [examNames];
  const itemExamNorm = normalizeExamText(item.exam_name);
  const itemTitleNorm = normalizeExamText(item.title);
  const itemSourceNorm = normalizeExamText(String(item.source_file || '').replace(/\.(json|docx?|pdf)$/i, ' '));
  const combinedNorm = `${itemExamNorm} ${itemTitleNorm} ${itemSourceNorm}`.trim();

  if (!combinedNorm) return false;

  for (const name of namesList) {
    const aliases = extractExamAliases(name);
    for (const alias of aliases) {
      const words = alias.split(' ').filter(Boolean);
      const isSingleWord = words.length === 1;

      // Generic single words or bare post phrases never match alone without an institutional prefix
      if (
        GENERIC_POST_PHRASES.has(alias) ||
        (isSingleWord && (GENERIC_SINGLE_WORDS.has(alias) || BODY_ONLY_TOKENS.has(alias) || alias.length < 2))
      ) {
        continue;
      }

      // Exact match on item.exam_name wins (only after passing generic-word guard)
      if (itemExamNorm && itemExamNorm === alias) return true;

      // Word-boundary match (prevents "nda" matching "secondary" or "commandant")
      const re = new RegExp(`(?:^|\\s)${escapeRegExp(alias)}(?:\\s|$)`);
      if (itemExamNorm && re.test(itemExamNorm)) return true;
      if (itemTitleNorm && !itemExamNorm && re.test(itemTitleNorm)) return true;
      if (itemSourceNorm && re.test(itemSourceNorm)) return true;
      // For concise acronyms/exam codes (like NDA, AFCAT, CDS, IBPS Clerk, SSC GD),
      // also allow word-boundary match in combined text when exam_name is descriptive
      // like "DEFENCE UPSC NDA 10 YEARS PYQ ...".
      if (alias.length >= 3 && re.test(combinedNorm)) return true;
    }
  }

  return false;
}

/**
 * Batch-resolves any legacy "C-xxxx" exam IDs to lc_exams UUIDs via lc_exam_legacy_map.
 */
export async function resolveLegacyExamIds(supabase, rawIds) {
  const validUuids = new Set();
  const legacyIds = [];
  const legacyToUuid = new Map();

  for (const id of rawIds || []) {
    if (!id) continue;
    const str = String(id).trim();
    if (UUID_RE.test(str)) {
      validUuids.add(str);
    } else {
      legacyIds.push(str);
    }
  }

  if (legacyIds.length > 0) {
    try {
      const { data: legRows } = await supabase
        .from('lc_exam_legacy_map')
        .select('legacy_exam_id, lc_exam_id')
        .in('legacy_exam_id', [...new Set(legacyIds)]);

      for (const row of legRows || []) {
        if (row.lc_exam_id && UUID_RE.test(row.lc_exam_id)) {
          validUuids.add(row.lc_exam_id);
          if (row.legacy_exam_id) {
            legacyToUuid.set(row.legacy_exam_id, row.lc_exam_id);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  return { validUuids, legacyToUuid };
}

/**
 * Resolves metadata for a single exam ID (UUID or legacy ID).
 * Works whether or not a user session or profile exists.
 */
export async function fetchTargetExamMeta(supabase, examId, resolvedUuid = null) {
  if (!examId && !resolvedUuid) return null;
  const queryId = resolvedUuid || examId;

  try {
    const res = await fetch(`/api/exams?examId=${encodeURIComponent(queryId)}`);
    const json = await res.json();
    if (json?.ok && json.exam) {
      return {
        ...json.exam,
        lcExamId: UUID_RE.test(String(json.exam.id)) ? json.exam.id : resolvedUuid || null,
      };
    }
  } catch {
    /* ignore and fall back to lc_exams */
  }

  if (resolvedUuid && UUID_RE.test(resolvedUuid)) {
    try {
      const { data: lcRow } = await supabase
        .from('lc_exams')
        .select('id, name, category')
        .eq('id', resolvedUuid)
        .maybeSingle();
      if (lcRow) {
        return {
          id: lcRow.id,
          lcExamId: lcRow.id,
          name: lcRow.name,
          category: lcRow.category,
          subjects: {},
        };
      }
    } catch {
      /* ignore */
    }
  }

  return null;
}

/**
 * Loads the authenticated user's profile and explicitly defined exams:
 *   - user_exam_targets (active target exams & primary exam)
 *   - user_profiles.recommendations (profiling-defined matches)
 */
export async function loadUserDefinedExams(supabase, userId) {
  if (!userId) {
    return { profileRow: null, targetRows: [], userExams: [], uuidSet: new Set() };
  }

  const [{ data: profileRow }, targetsResult] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('subscription_tier, subscription_expires_at, free_quiz_used, recommendations, preferred_states, raw_profile_data')
      .eq('id', userId)
      .maybeSingle(),
    supabase
      .from('user_exam_targets')
      .select('exam_id, is_primary, status, exam:lc_exams(id, name, category)')
      .eq('user_id', userId)
      .eq('status', 'active')
      .then((res) => res)
      .catch(() => ({ data: [] })),
  ]);

  const targetRows = targetsResult?.data || [];
  const recs = Array.isArray(profileRow?.recommendations) ? profileRow.recommendations : [];

  const rawIds = [
    ...targetRows.map((t) => t.exam_id),
    ...recs.flatMap((r) => [r.lc_exam_id, r.exam_id]),
  ].filter(Boolean);

  const { validUuids, legacyToUuid } = await resolveLegacyExamIds(supabase, rawIds);

  const seenNames = new Set();
  const userExams = [];

  // 1. User's explicit target exams (primary first)
  const sortedTargets = [...targetRows].sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)));
  for (const t of sortedTargets) {
    const uuid = UUID_RE.test(String(t.exam_id)) ? t.exam_id : legacyToUuid.get(t.exam_id) || null;
    const name = t.exam?.name || '';
    const key = uuid || name.toLowerCase();
    if (!key || seenNames.has(key)) continue;
    seenNames.add(key);
    userExams.push({
      id: t.exam_id,
      lcExamId: uuid,
      name,
      category: t.exam?.category || '',
      isPrimary: Boolean(t.is_primary),
      source: 'target',
    });
  }

  // 2. Profiling recommendations
  for (const r of recs) {
    const rawId = r.lc_exam_id || r.exam_id;
    const uuid = UUID_RE.test(String(rawId)) ? rawId : legacyToUuid.get(rawId) || null;
    const name = r.exam_name || r.name || '';
    const key = uuid || name.toLowerCase();
    if (!key || seenNames.has(key)) continue;
    seenNames.add(key);
    userExams.push({
      id: rawId,
      lcExamId: uuid,
      name,
      category: r.category || r.career_track || '',
      isPrimary: false,
      source: 'recommendation',
    });
  }

  return {
    profileRow: profileRow || null,
    targetRows,
    userExams,
    uuidSet: validUuids,
  };
}

/**
 * Resolves a human-readable back button label for a previous route path.
 */
export function getBackButtonLabel(fromPath, hasBrowserHistory = false) {
  if (!fromPath) {
    return hasBrowserHistory ? 'Back' : 'Back to Learning Center';
  }
  const clean = String(fromPath).split('?')[0];
  if (clean === '/dashboard' || clean === '/v2/me') return 'Back to Dashboard';
  if (clean === '/profiling/results') return 'Back to Results';
  if (clean === '/learning-center' || clean.startsWith('/v2/learning')) return 'Back to Learning Center';
  if (clean === '/study-materials') return 'Back to Study Materials';
  if (clean === '/pyq-center') return 'Back to PYQ Center';
  if (clean === '/quiz-center') return 'Back to Quiz Center';
  if (clean.startsWith('/exam/')) return 'Back to Exam';
  return 'Back';
}

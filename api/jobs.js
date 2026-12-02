import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || 'https://jtcyeufhvpieyngracpo.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

// In-memory cache & in-flight deduplication to prevent concurrent requests
// from hammering Supabase and triggering Postgres statement timeouts.
const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes
const cache = {
  legacy: { data: null, timestamp: 0, promise: null },
  v2: { data: null, timestamp: 0, promise: null },
};

const THIRD_PARTY_ORGS = new Set([
  'adda247', 'adda', 'sarkari job portal', 'sarkari officer',
  'freejobalert', 'freejobalert.com', 'indiagovtexam', 'indiagovtexam.com',
  'sarkari result', 'sarkariresult'
]);

const NON_JOB_TITLE_RE = /\b(syllabus|answer\s*key|score\s*card|result\s*20\d\d|result\s+out|result\s+released|admit\s*card|cut\s*off|merit\s*list)\b/i;

function isValidJobListing(job) {
  const title = (job.title || '').trim();
  if (!title) return false;
  if (/^freejobalert(\.com)?$/i.test(title)) return false;
  if (NON_JOB_TITLE_RE.test(title)) return false;
  return true;
}

function inferCareerTrack(job) {
  const title = `${job.title || ''} ${job.conducting_body || ''}`.toLowerCase();
  if (/\b(aiims|norcet|nursing\s*officer|staff\s*nurse|medical\s*officer|pharmacist|doctor|mbbs|anm|gnm|health)\b/.test(title)) return 'NURSING';
  if (/\b(agniveervayu|agniveer|indian\s*navy|indian\s*army|indian\s*air\s*force|nda|cds|afcat)\b/.test(title)) return 'DEFENCE';
  if (/\b(itbp|bsf|crpf|cisf|ssb|assam\s*rifles|police|constable|sub[\s-]*inspector|capf)\b/.test(title)) return 'POLICE_CAPF';
  if (/\b(isro|drdo|barc|engineer|b\.?tech|gate|je\b|junior\s*engineer)\b/.test(title)) return 'ENGINEERING';
  if (/\b(rrb|railway|ntpc|alp\b|rpf)\b/.test(title)) return 'RAILWAYS';
  if (/\b(ssc|cgl|chsl|mts|cpo|stenographer)\b/.test(title)) return 'SSC';
  if (/\b(teacher|teaching|tet|ctet|ptet|pgt|tgt|prt|lecturer|professor|assistant\s*professor)\b/.test(title)) return 'TEACHING';
  if (/\b(ibps|sbi|rbi|nabard|bank|apprentice.*bank|credit\s*officer|po\b|clerk.*bank)\b/.test(title)) return 'BANKING';
  return job.career_track || null;
}

function extractCompany(job) {
  const cb = (job.conducting_body || '').trim();
  if (cb && !THIRD_PARTY_ORGS.has(cb.toLowerCase())) {
    return sanitizeBody(cb, job.title || '');
  }
  return extractBodyFromTitle(job.title || '');
}

function sanitizeBody(body, title = '') {
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (
      trimmed.length > 0 &&
      trimmed.length < 80 &&
      !trimmed.includes('\n') &&
      !trimmed.toLowerCase().includes('name of post') &&
      !THIRD_PARTY_ORGS.has(trimmed.toLowerCase())
    ) {
      return trimmed;
    }
  }
  return extractBodyFromTitle(title);
}

function extractBodyFromTitle(title = '') {
  const known = [
    ['UPSSSC', 'UPSSSC'],
    ['UPPSC', 'UPPSC'],
    ['BPSC', 'BPSC'],
    ['RPSC', 'RPSC'],
    ['MPPSC', 'MPPSC'],
    ['HSSC', 'HSSC'],
    ['JKSSB', 'JKSSB'],
    ['UKPSC', 'UKPSC'],
    ['APSC', 'APSC'],
    ['OPSC', 'OPSC'],
    ['JSSC', 'JSSC'],
    ['WBPSC', 'WBPSC'],
    ['ISRO', 'ISRO'],
    ['DRDO', 'DRDO'],
    ['BARC', 'BARC'],
    ['CSIR', 'CSIR'],
    ['RCFL', 'RCFL'],
    ['NTPC', 'NTPC'],
    ['IOCL', 'IOCL'],
    ['ONGC', 'ONGC'],
    ['BEL', 'BEL'],
    ['BHEL', 'BHEL'],
    ['GAIL', 'GAIL'],
    ['SAIL', 'SAIL'],
    ['HAL', 'HAL'],
    ['AAI', 'AAI'],
    ['Railway RRB', 'Railway (RRB)'],
    ['Railway RRC', 'Railway (RRC)'],
    ['Railway', 'Railway (RRB)'],
    ['RRB', 'Railway (RRB)'],
    ['RRC', 'Railway (RRC)'],
    ['DSSSB', 'DSSSB'],
    ['SSC', 'SSC'],
    ['UPSC', 'UPSC'],
    ['IBPS', 'IBPS'],
    ['SBI', 'SBI'],
    ['RBI', 'RBI'],
    ['Indian Airforce', 'Indian Air Force'],
    ['Indian Air Force', 'Indian Air Force'],
    ['Indian Army', 'Indian Army'],
    ['Indian Navy', 'Indian Navy'],
    ['Coast Guard', 'Indian Coast Guard'],
    ['Assam Rifles', 'Assam Rifles'],
    ['CISF', 'CISF'],
    ['CRPF', 'CRPF'],
    ['BSF', 'BSF'],
    ['ITBP', 'ITBP'],
    ['SSB', 'SSB']
  ];
  for (const [pattern, clean] of known) {
    if (new RegExp('^' + pattern + '\\b', 'i').test(title)) return clean;
  }
  const match = title.match(/^(.*?)(?=\s+(?:Recruitment|Notification|Apprentice|Online Form|Admit Card|Result|Vacancy|Various|Officer|Clerk|PO|SO|Manager|Engineer|Trainee|Intake|Staff|Assistant))/i);
  if (match && match[1].trim().length > 1 && match[1].trim().length < 40) return match[1].trim();
  const firstWord = title.split(/[\s\-_/]/)[0];
  return (firstWord && firstWord.length > 1) ? firstWord : 'Government Department';
}

async function queryLegacyJobs() {
  // Explicit column selection avoids pulling massive raw_json dumps (rawText, scraper HTML)
  // which previously triggered "canceling statement due to statement timeout" in Postgres.
  const { data, error } = await supabase
    .from('jobs')
    .select('job_id, exam_id, title, url, published_on, last_date, vacancies, age_range, lc_exam_id, career_track, created_at, detailed_markdown:raw_json->>detailed_markdown, standard_details:raw_json->standard_details, conducting_body:raw_json->>conducting_body, notes:raw_json->>notes, exams(conducting_body), lc_exams(name, lc_conducting_bodies(name))')
    .order('published_on', { ascending: false, nullsFirst: false })
    .limit(1000);

  if (error) {
    console.error('jobs API error:', error);
    throw error;
  }

  return (data || []).filter(isValidJobListing).map(job => ({
    ...job,
    id: job.job_id,
    title: job.title,
    body: sanitizeBody(job.lc_exams?.lc_conducting_bodies?.name || job.exams?.conducting_body || extractCompany(job), job.title),
    examId: job.lc_exam_id || null,
    examName: job.lc_exams?.name || null,
    careerTrack: inferCareerTrack(job),
    publishedOn: job.published_on,
    lastDate: job.last_date,
    vacancies: job.vacancies,
    ageRange: job.age_range,
    url: job.url,
    notes: job.notes || '',
    detailed_markdown: job.detailed_markdown || '',
    standard_details: job.standard_details || null,
  }));
}

async function handleLegacyJobs(req, res) {
  try {
    const isFresh = req.query?.fresh === 'true';
    const now = Date.now();

    if (!isFresh && cache.legacy.data && (now - cache.legacy.timestamp < CACHE_TTL_MS)) {
      res.setHeader('X-Cache', 'HIT');
      return res.status(200).json({ ok: true, jobs: cache.legacy.data });
    }

    if (!cache.legacy.promise) {
      cache.legacy.promise = queryLegacyJobs()
        .then(mappedJobs => {
          cache.legacy.data = mappedJobs;
          cache.legacy.timestamp = Date.now();
          cache.legacy.promise = null;
          return mappedJobs;
        })
        .catch(err => {
          cache.legacy.promise = null;
          throw err;
        });
    }

    const mappedJobs = await cache.legacy.promise;
    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=300');
    return res.status(200).json({ ok: true, jobs: mappedJobs });
  } catch (err) {
    console.error('jobs API catch:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
}

async function queryJobsV2() {
  // Specific columns avoid serializing huge raw_json dumps while extracting conducting_body
  const { data, error } = await supabase
    .from('jobs_v2')
    .select('job_id, exam_id, title, url, published_on, last_date, vacancies, age_range, created_at, lc_exam_id, career_track, tags, is_expired, updated_at, ai_description, conducting_body:raw_json->>conducting_body')
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(1000);

  if (error) {
    console.error('jobs-v2 API error:', error);
    throw error;
  }

  return (data || []).filter(isValidJobListing).map(job => ({
    ...job,
    id: job.job_id || job.id,
    title: job.title,
    body: sanitizeBody(job.conducting_body, job.title),
    examId: job.lc_exam_id || null,
    careerTrack: inferCareerTrack(job),
    publishedOn: job.published_on,
    lastDate: job.last_date,
    vacancies: job.vacancies,
    ageRange: job.age_range,
    url: job.url,
    tags: Array.isArray(job.tags) ? job.tags : [],
    aiDescription: job.ai_description || null,
    isExpired: job.is_expired || false,
    _source: 'jobs_v2',
  }));
}

async function handleJobsV2(req, res) {
  try {
    const isFresh = req.query?.fresh === 'true';
    const now = Date.now();

    if (!isFresh && cache.v2.data && (now - cache.v2.timestamp < CACHE_TTL_MS)) {
      res.setHeader('X-Cache', 'HIT');
      return res.status(200).json({ ok: true, jobs: cache.v2.data });
    }

    if (!cache.v2.promise) {
      cache.v2.promise = queryJobsV2()
        .then(mappedJobs => {
          cache.v2.data = mappedJobs;
          cache.v2.timestamp = Date.now();
          cache.v2.promise = null;
          return mappedJobs;
        })
        .catch(err => {
          cache.v2.promise = null;
          throw err;
        });
    }

    const mappedJobs = await cache.v2.promise;
    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=300');
    return res.status(200).json({ ok: true, jobs: mappedJobs });
  } catch (err) {
    console.error('jobs-v2 API catch:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
}

export default async function handler(req, res) {
  if (req.query?.source === 'v2') return handleJobsV2(req, res);
  return handleLegacyJobs(req, res);
}


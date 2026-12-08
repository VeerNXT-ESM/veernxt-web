// Fake Supabase client that behaves like the real PostgREST layer where it
// matters for catching bugs: columns typed `uuid` reject non-UUID values with
// the exact error Postgres returns (22P02), and every violation is recorded.

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// table -> columns that are `uuid` in the real schema
export const UUID_COLUMNS = {
  lc_exams: ['id'],
  lc_exam_resource_map: ['exam_id'],
  lc_exam_intro: ['exam_id'],
  lc_exam_quiz_map: ['exam_id'],
  lc_exam_legacy_map: ['lc_exam_id'],
  quizzes: ['lc_exam_id'],
};

// Tables that do not exist in the real DB. Querying them is a bug.
export const MISSING_TABLES = ['messages'];

export const log = { queries: [], violations: [], fetches: [], session: null };

export const FAKE_USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'tester@veernxt.in',
  user_metadata: { role: 'candidate' },
};

// Legacy ids on purpose (what the recommender actually returns): this is the
// shape that produced the production 400s.
export const FAKE_PROFILE = {
  id: FAKE_USER.id,
  full_name: 'Test Veteran',
  profiling_completed: true,
  veer_score: 88,
  points_balance: 400,
  subscription_tier: 'FREE',
  subscription_expires_at: null,
  avatar_url: null,
  service_branch: 'Army',
  rank: 'Havildar',
  years_of_service: 17,
  education_level: 'Graduate',
  trade: 'Signals',
  preferred_states: '["Uttarakhand"]',
  skills: '["Computer","Radio"]',
  raw_profile_data: {
    fullName: 'Test Veteran',
    serviceBranch: 'Army',
    stateOfDomicile: 'Uttarakhand',
    highestQualification: 'Graduate',
    careerPreferences: ['AGRICULTURE', 'PRIVATE'],
    specificSkills: ['Computer'],
  },
  recommendations: [
    { exam_id: 'C-12b48ae1eb', exam_name: 'SSC GD Constable (General Duty)', career_track: 'SSC', score: 95 },
    { exam_id: 'C-667d25ec64', exam_name: 'SSB Constable', career_track: 'POLICE_CAPF', score: 90 },
    { exam_id: 'C-154f08311a', exam_name: 'Constables', career_track: 'POLICE_CAPF', score: 88 },
  ],
};

export function resetLog() {
  log.queries = [];
  log.violations = [];
  log.fetches = [];
}

export function setFakeSession(loggedIn) {
  log.session = loggedIn
    ? { access_token: 'fake-token', user: FAKE_USER }
    : null;
}
setFakeSession(true);

function makeBuilder(table) {
  const state = { table, violation: null, head: false };

  const check = (col, value) => {
    const base = String(col).split('.')[0];
    if (!(UUID_COLUMNS[table] || []).includes(base)) return;
    const values = Array.isArray(value) ? value : [value];
    for (const v of values) {
      if (v == null) continue;
      if (!UUID_RE.test(String(v))) {
        state.violation = {
          code: '22P02',
          message: `invalid input syntax for type uuid: "${v}"`,
        };
        log.violations.push(`${table}.${base} <- "${v}"`);
      }
    }
  };

  const finish = (single) => {
    log.queries.push(table);
    if (MISSING_TABLES.includes(table)) {
      log.violations.push(`query to non-existent table "${table}"`);
      return { data: null, error: { code: '42P01', message: `relation "${table}" does not exist` } };
    }
    if (state.violation) return { data: null, error: state.violation };
    if (state.head) return { data: null, count: 0, error: null };
    const rows = table === 'user_profiles' ? [FAKE_PROFILE] : [];
    return single ? { data: rows[0] ?? null, error: null } : { data: rows, error: null };
  };

  const builder = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'then') return (res, rej) => Promise.resolve(finish(false)).then(res, rej);
      if (prop === 'single' || prop === 'maybeSingle') return () => Promise.resolve(finish(true));
      if (['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'contains', 'overlaps'].includes(prop)) {
        return (col, val) => { check(col, val); return builder; };
      }
      if (prop === 'in') return (col, vals) => { check(col, vals); return builder; };
      if (prop === 'select') {
        return (_cols, opts) => { if (opts?.head) state.head = true; return builder; };
      }
      return () => builder; // order, limit, range, or, insert, update, upsert, delete, ...
    },
  });
  return builder;
}

export const fakeSupabase = {
  from: (table) => makeBuilder(table),
  rpc: () => Promise.resolve({ data: null, error: null }),
  auth: {
    getSession: () => Promise.resolve({ data: { session: log.session }, error: null }),
    getUser: () => Promise.resolve({ data: { user: log.session?.user || null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: () => Promise.resolve({ error: null }),
    signInWithPassword: () => Promise.resolve({ data: {}, error: null }),
    signInWithOAuth: () => Promise.resolve({ data: {}, error: null }),
    signUp: () => Promise.resolve({ data: {}, error: null }),
    resetPasswordForEmail: () => Promise.resolve({ data: {}, error: null }),
    updateUser: () => Promise.resolve({ data: {}, error: null }),
  },
  channel: () => {
    const ch = { on: () => ch, subscribe: () => ch, unsubscribe() {} };
    return ch;
  },
  removeChannel: () => {},
  storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }), upload: () => Promise.resolve({ data: {}, error: null }) }) },
  functions: { invoke: () => Promise.resolve({ data: {}, error: null }) },
};

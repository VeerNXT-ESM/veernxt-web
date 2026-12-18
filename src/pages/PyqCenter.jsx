import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { ScrollText, Search, RefreshCw, Lock, ArrowLeft } from 'lucide-react';
import { getEffectiveTier, canAccessResource, isTesterModeActive } from '../lib/subscriptionAccess';
import { isJobStateCompatible } from '../lib/jobMatcher';
import {
  UUID_RE,
  matchesExamNameStrict,
  resolveLegacyExamIds,
  fetchTargetExamMeta,
  getBackButtonLabel,
} from '../lib/examScopeFilter';

export default function PyqCenter() {
  const location = useLocation();
  const navigate = useNavigate();
  const [papers, setPapers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [effectiveTier, setEffectiveTier] = useState(() => isTesterModeActive() ? 'TESTER' : null);
  const [profile, setProfile] = useState(null);
  const [targetExam, setTargetExam] = useState(null);
  const [activeExamUuid, setActiveExamUuid] = useState(null);
  const [userExams, setUserExams] = useState([]);
  const [selectedUserExamKey, setSelectedUserExamKey] = useState(null);
  const [searchParams] = useSearchParams();
  const activeExamId = searchParams.get('exam');
  const [showAll, setShowAll] = useState(false);

  const [backTarget, setBackTarget] = useState(() => location.state?.from || null);
  useEffect(() => {
    if (location.state?.from) {
      setBackTarget(location.state.from);
    }
  }, [location.state]);

  const hasBrowserHistory =
    typeof window !== 'undefined' &&
    window.history?.state &&
    typeof window.history.state.idx === 'number' &&
    window.history.state.idx > 0;

  const handleBack = () => {
    if (backTarget) {
      navigate(backTarget);
    } else if (hasBrowserHistory) {
      navigate(-1);
    } else {
      navigate('/learning-center');
    }
  };

  useEffect(() => {
    setShowAll(false);
    setSelectedUserExamKey(null);
    setSelectedSubject('All');
  }, [activeExamId]);

  useEffect(() => {
    const loadPapers = async () => {
      setLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        let profileRow = null;
        let targetRows = [];

        if (session?.user) {
          const [profRes, targetsRes] = await Promise.all([
            supabase
              .from('user_profiles')
              .select('subscription_tier, subscription_expires_at, recommendations, preferred_states, raw_profile_data')
              .eq('id', session.user.id)
              .maybeSingle(),
            supabase
              .from('user_exam_targets')
              .select('exam_id, is_primary, status, exam:lc_exams(id, name, category)')
              .eq('user_id', session.user.id)
              .eq('status', 'active')
              .then((r) => r)
              .catch(() => ({ data: [] })),
          ]);

          profileRow = profRes?.data || null;
          targetRows = targetsRes?.data || [];
          if (profileRow) {
            setProfile(profileRow);
            setEffectiveTier(isTesterModeActive() ? 'TESTER' : getEffectiveTier(profileRow.subscription_tier, profileRow.subscription_expires_at));
          }
        }

        const recs = Array.isArray(profileRow?.recommendations) ? profileRow.recommendations : [];
        const sortedTargets = [...targetRows].sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)));

        const rawIds = activeExamId
          ? [activeExamId]
          : [
              ...sortedTargets.map((t) => t.exam_id),
              ...recs.flatMap((r) => [r.lc_exam_id, r.exam_id]),
            ].filter(Boolean);

        const { validUuids, legacyToUuid } = await resolveLegacyExamIds(supabase, rawIds);

        if (activeExamId) {
          const resolvedUuid = UUID_RE.test(activeExamId)
            ? activeExamId
            : (legacyToUuid.get(activeExamId) || [...validUuids][0] || null);
          setActiveExamUuid(resolvedUuid);

          const examMeta = await fetchTargetExamMeta(supabase, activeExamId, resolvedUuid);
          setTargetExam(examMeta || { id: resolvedUuid || activeExamId, name: 'Selected Exam' });
        } else {
          setActiveExamUuid(null);

          const seen = new Set();
          const definedList = [];
          for (const t of sortedTargets) {
            const uuid = UUID_RE.test(String(t.exam_id)) ? t.exam_id : (legacyToUuid.get(t.exam_id) || null);
            const name = t.exam?.name || '';
            const key = uuid || name.toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            definedList.push({ id: t.exam_id, lcExamId: uuid, name, category: t.exam?.category || '', isPrimary: Boolean(t.is_primary) });
          }
          for (const r of recs) {
            const rawId = r.lc_exam_id || r.exam_id;
            const uuid = UUID_RE.test(String(rawId)) ? rawId : (legacyToUuid.get(rawId) || null);
            const name = r.exam_name || r.name || '';
            const key = uuid || name.toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            definedList.push({ id: rawId, lcExamId: uuid, name, category: r.category || r.career_track || '', isPrimary: false });
          }
          setUserExams(definedList);

          const primaryOrFirst = definedList[0];
          if (primaryOrFirst) {
            const examMeta = await fetchTargetExamMeta(supabase, primaryOrFirst.id, primaryOrFirst.lcExamId);
            setTargetExam(examMeta || { id: primaryOrFirst.lcExamId || primaryOrFirst.id, name: primaryOrFirst.name });
          } else {
            setTargetExam(null);
            setShowAll(true);
          }
        }

        const allPapers = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await supabase
            .from('pyq_papers')
            .select('*')
            .order('title')
            .range(from, from + 999);
          if (error) throw error;
          allPapers.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        setPapers(allPapers);
      } catch (err) {
        console.error('Error fetching PYQ papers:', err);
      } finally {
        setLoading(false);
      }
    };
    loadPapers();
  }, [activeExamId]);

  const access = canAccessResource(effectiveTier, 'PYQ');

  const userExamUuids = useMemo(
    () => new Set(userExams.map((e) => e.lcExamId).filter(Boolean)),
    [userExams]
  );

  const userExamNames = useMemo(
    () => userExams.map((e) => e.name).filter((n) => n && n.trim().length > 1),
    [userExams]
  );

  const matchesExamScope = useMemo(() => {
    return (p) => {
      if (showAll) return true;
      if (activeExamId) {
        if (activeExamUuid && p.lc_exam_id) {
          return p.lc_exam_id === activeExamUuid;
        }
        if (p.lc_exam_id) return false;
        return targetExam?.name ? matchesExamNameStrict(p, [targetExam]) : false;
      }

      if (profile && !isJobStateCompatible({ title: p.title, body: p.exam_name }, profile)) {
        return false;
      }

      if (selectedUserExamKey) {
        const picked = userExams.find((e) => (e.lcExamId || e.id || e.name) === selectedUserExamKey);
        if (!picked) return false;
        if (picked.lcExamId && p.lc_exam_id) return p.lc_exam_id === picked.lcExamId;
        if (p.lc_exam_id) return false;
        return picked.name ? matchesExamNameStrict(p, [picked]) : false;
      }

      if (userExams.length > 0) {
        if (p.lc_exam_id && userExamUuids.has(p.lc_exam_id)) return true;
        if (p.lc_exam_id) return false;
        return userExamNames.length > 0 && matchesExamNameStrict(p, userExams);
      }

      return true;
    };
  }, [showAll, activeExamId, activeExamUuid, targetExam, profile, selectedUserExamKey, userExams, userExamUuids, userExamNames]);

  const examScopedPapers = useMemo(
    () => papers.filter(matchesExamScope),
    [papers, matchesExamScope]
  );

  const subjects = useMemo(
    () => ['All', ...new Set(examScopedPapers.map(p => p.subject).filter(Boolean))],
    [examScopedPapers]
  );

  const filteredPapers = examScopedPapers.filter(p => {
    const matchesSearch = (p.title || '').toLowerCase().includes(searchText.toLowerCase()) ||
                          (p.exam_name || '').toLowerCase().includes(searchText.toLowerCase()) ||
                          (p.subject || '').toLowerCase().includes(searchText.toLowerCase());
    const matchesSubject = selectedSubject === 'All' || p.subject === selectedSubject;
    return matchesSearch && matchesSubject;
  });

  // Distinguishes "the exam/user filter matched nothing" from "no PYQs exist in the library"
  const examFilterZeroedOut = !showAll && (Boolean(activeExamId) || userExams.length > 0) && papers.length > 0 && examScopedPapers.length === 0;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--ios-bg, #F4F4F8)', padding: '2rem 1.5rem', fontFamily: "'Inter', sans-serif" }}>
      <div style={{ maxWidth: '1000px', margin: '0 auto' }}>

        <button
          type="button"
          onClick={handleBack}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'none', border: 'none',
            color: 'var(--c-ink-4, #64748b)', fontSize: '0.85rem', fontWeight: 700, marginBottom: '1.5rem',
            textTransform: 'uppercase', letterSpacing: '0.5px', cursor: 'pointer', padding: 0
          }}
        >
          <ArrowLeft size={14} /> {getBackButtonLabel(backTarget, hasBrowserHistory)}
        </button>

        <div style={{ marginBottom: '2.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <div style={{
              width: '40px', height: '40px', background: 'rgba(75,107,50,0.08)',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <ScrollText size={22} color="var(--ios-olive)" />
            </div>
            <h1 style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--ios-text)', margin: 0, textTransform: 'uppercase', letterSpacing: '-0.5px' }}>
              PYQ Center
            </h1>
          </div>
          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--c-ink-4, #64748b)', fontWeight: 500 }}>
            Practice with real questions from previous examinations, with answers and explanations.
          </p>

          {(targetExam || userExams.length > 0) && (
            <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.65rem', alignItems: 'flex-start' }}>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.75rem',
                background: 'var(--c-tint-green, #eef2e6)',
                border: '1px solid var(--ios-olive, #4b6b32)',
                borderRadius: '999px',
                padding: '0.4rem 1rem',
                fontSize: '0.8rem',
                color: 'var(--ios-olive, #4b6b32)',
                fontWeight: 700,
              }}>
                <span>
                  {showAll
                    ? 'Showing all past year papers'
                    : activeExamId
                      ? `📜 Past Year Papers for: ${targetExam?.name || 'Selected Exam'}`
                      : '📜 Focused for your target & recommended exams'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--c-ink-4, #64748b)',
                    cursor: 'pointer',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    padding: 0,
                  }}
                >
                  {showAll ? (activeExamId ? `Only ${targetExam?.name || 'this exam'}` : 'Only recommended papers') : 'Show All Papers'}
                </button>
              </div>

              {!activeExamId && !showAll && userExams.length > 1 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedUserExamKey(null)}
                    style={{
                      border: selectedUserExamKey === null ? '1px solid var(--ios-olive, #4b6b32)' : '1px solid #cbd5e1',
                      background: selectedUserExamKey === null ? 'var(--ios-olive, #4b6b32)' : '#ffffff',
                      color: selectedUserExamKey === null ? '#ffffff' : '#334155',
                      borderRadius: '999px',
                      padding: '0.28rem 0.7rem',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    All My Exams
                  </button>
                  {userExams.map((ex) => {
                    const key = ex.lcExamId || ex.id || ex.name;
                    const active = selectedUserExamKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedUserExamKey(key)}
                        style={{
                          border: active ? '1px solid var(--ios-olive, #4b6b32)' : '1px solid #cbd5e1',
                          background: active ? 'var(--ios-olive, #4b6b32)' : '#ffffff',
                          color: active ? '#ffffff' : '#334155',
                          borderRadius: '999px',
                          padding: '0.28rem 0.7rem',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {ex.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div style={{
          display: 'flex', flexDirection: 'column', mdDirection: 'row', gap: '1rem',
          background: 'var(--c-bg-0, white)', border: '1px solid var(--c-line-2, #e2e8f0)', padding: '1.25rem', marginBottom: '2rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', border: '1px solid var(--c-line-2, #e2e8f0)', padding: '0.5rem 0.75rem', flex: 1 }}>
            <Search size={16} color="#94a3b8" />
            <input
              type="text"
              placeholder="Search previous year papers..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ border: 'none', outline: 'none', width: '100%', fontSize: '0.85rem', fontWeight: 500 }}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.35rem', overflowX: 'auto', paddingBottom: '0.25rem' }}>
            {subjects.map(sub => (
              <button
                key={sub}
                onClick={() => setSelectedSubject(sub)}
                style={{
                  background: selectedSubject === sub ? 'var(--ios-olive)' : '#f8fafc',
                  color: selectedSubject === sub ? 'white' : 'var(--c-ink-4, #64748b)',
                  border: `1px solid ${selectedSubject === sub ? 'var(--ios-olive)' : '#e2e8f0'}`,
                  padding: '0.4rem 1rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                  textTransform: 'uppercase', letterSpacing: '0.5px', whiteSpace: 'nowrap'
                }}
              >
                {sub}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '4rem' }}>
            <RefreshCw className="animate-spin" size={24} color="var(--ios-olive)" />
          </div>
        ) : filteredPapers.length === 0 && examFilterZeroedOut ? (
          <div style={{ textAlign: 'center', padding: '4rem 2rem', background: 'var(--c-bg-0, white)', border: '1px solid var(--c-line-2, #e2e8f0)' }}>
            <ScrollText size={48} color="#cbd5e1" style={{ marginBottom: '1rem' }} />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--ios-text)' }}>
              {activeExamId && targetExam ? `No PYQs matched to ${targetExam.name} yet` : 'No PYQs matched to your target exams yet'}
            </h3>
            <p style={{ color: 'var(--c-ink-4, #64748b)', fontSize: '0.85rem', margin: '0 0 1rem' }}>
              We haven't tagged past papers for this selection yet — the library has papers for other exams though.
            </p>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              style={{
                background: 'var(--ios-olive-fill, var(--ios-olive))', color: 'white', border: 'none',
                padding: '0.6rem 1.25rem', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer',
                textTransform: 'uppercase', letterSpacing: '0.5px',
              }}
            >
              Browse Full PYQ Archive
            </button>
          </div>
        ) : filteredPapers.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '4rem 2rem', background: 'var(--c-bg-0, white)', border: '1px solid var(--c-line-2, #e2e8f0)' }}>
            <ScrollText size={48} color="#cbd5e1" style={{ marginBottom: '1rem' }} />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--ios-text)' }}>No PYQs Found</h3>
            <p style={{ color: 'var(--c-ink-4, #64748b)', fontSize: '0.85rem', margin: 0 }}>Try clearing filters or checking back later.</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1rem' }}>
            {filteredPapers.map(paper => {
              const locked = !access.allowed;
              return (
                <div
                  key={paper.id}
                  style={{
                    background: 'var(--c-bg-0, white)', border: '1px solid var(--c-line-2, #e2e8f0)', padding: '1.5rem',
                    display: 'flex', flexDirection: 'column', gap: '1rem', position: 'relative'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{
                      fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase',
                      letterSpacing: '0.5px', color: 'var(--c-ink-4, #64748b)', background: 'var(--c-bg-1, #f8fafc)',
                      padding: '0.2rem 0.5rem', border: '1px solid var(--c-line-2, #e2e8f0)'
                    }}>
                      {paper.subject || 'GENERAL'}
                    </span>
                    {locked && (
                      <span style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.7rem', fontWeight: 700 }}>
                        <Lock size={12} /> LOCKED
                      </span>
                    )}
                  </div>

                  <div style={{ flex: 1 }}>
                    <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.05rem', fontWeight: 800, color: 'var(--ios-text)', lineHeight: 1.3 }}>
                      {paper.title}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--c-ink-4, #64748b)', lineHeight: 1.4 }}>
                      {paper.exam_name || 'Previous year question paper'} {paper.total_questions ? `· ${paper.total_questions} Qs` : ''}
                    </p>
                  </div>

                  <Link
                    to={`/pyq-reader/${paper.id}`}
                    state={{ from: location.pathname + location.search }}
                    style={{
                      textDecoration: 'none', background: 'var(--ios-olive-fill, var(--ios-olive))', color: 'white',
                      textAlign: 'center', padding: '0.75rem', fontWeight: 800, fontSize: '0.85rem',
                      textTransform: 'uppercase', letterSpacing: '0.5px',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                      border: 'none', cursor: 'pointer'
                    }}
                  >
                    View Paper
                  </Link>

                </div>
              );
            })}
          </div>
        )}

      </div>
    </div>
  );
}

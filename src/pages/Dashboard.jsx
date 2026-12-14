import { useEffect, useState, useRef } from 'react';
import { useNavigate, useLocation, Link, Navigate } from 'react-router-dom';
import axios from 'axios';
import { supabase } from '../lib/supabase';
import { ShieldCheck, MapPin, Briefcase, RefreshCw, Pencil, FileText, User, ArrowRight, CheckCircle2, Compass, BarChart3, Quote, Zap, MessageSquare, Sparkles } from 'lucide-react';
import { getTransferableSkills } from '../lib/profilingInsights';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import { useExamContent, countProgress } from '../hooks/useExamContent';
import { resolveSubjectForTitle } from '../lib/thumbnailTaxonomy';
import TodayObjectiveCard from '../components/learning/TodayObjectiveCard';
import ExamThumbnail from './admin/ExamThumbnail';
import { useBanner, bannerImageStyle } from '../lib/bannerStore';

const Dashboard = () => {
  // CMS-managed banners (admin > Banners); fall back to the built-in image/text.
  const welcomeBanner = useBanner('dashboard.welcome');
  const learningPromoBanner = useBanner('dashboard.learning_promo');
  const navigate = useNavigate();
  const location = useLocation();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isEmployer, setIsEmployer] = useState(false);
  const [session, setSession] = useState(null);
  const [openedResourceIds, setOpenedResourceIds] = useState(() => new Set());

  // Top exam match — drives the "Your Next Step" module. Computed here
  // (rather than after the onboarding/loading gates further down) because
  // useExamContent below is a hook and can't follow a conditional return.
  const recommendations = profile?.recommendations || [];
  const topExam = recommendations[0] || null;
  const { byCategory: topExamByCategory, completedResourceIds: topExamCompletedIds, loading: topExamContentLoading } = useExamContent(topExam?.exam_name, topExam?.career_track, topExam?.exam_id);

  const [primaryTargetExam, setPrimaryTargetExam] = useState(null);

  // Thumbnail data (thumbnail_subject / conducting body) for the exams shown
  // in "Your Next Step" and "Top Exam Matches" — not present on the cached
  // recommendation objects from api/profile/recommend.js, so it's fetched
  // per exam via the same /api/exams endpoint ExamSyllabus.jsx already uses.
  const [examThumbnails, setExamThumbnails] = useState({});
  useEffect(() => {
    if (isEmployer) return;
    const recs = profile?.recommendations;
    if (!recs || recs.length === 0) return;
    const ids = [...new Set(recs.slice(0, 10).map((r) => r.exam_id).filter(Boolean))];
    if (ids.length === 0) return;
    let cancelled = false;
    Promise.all(
      ids.map((id) =>
        fetch(`/api/exams?examId=${encodeURIComponent(id)}`)
          .then((res) => res.json())
          .then((data) => [id, data.ok ? data.exam : null])
          .catch(() => [id, null])
      )
    ).then((pairs) => {
      if (cancelled) return;
      setExamThumbnails((prev) => ({ ...prev, ...Object.fromEntries(pairs.filter(([, exam]) => exam)) }));
    });
    return () => { cancelled = true; };
  }, [profile, isEmployer]);

  // Mission Objective progress — prefers the primary target's own content
  // over the top recommendation's when the candidate has explicitly set one.
  const { byCategory: primaryByCategory, completedResourceIds: primaryCompletedIds } =
    useExamContent(primaryTargetExam?.name, primaryTargetExam?.careerTrack, primaryTargetExam?.id);

  useEffect(() => {
    if (!session?.user || isEmployer) return;
    let cancelled = false;
    supabase
      .from('point_transactions')
      .select('ref_id')
      .eq('user_id', session.user.id)
      .eq('action_code', 'RESOURCE_OPENED')
      .then(({ data }) => {
        if (cancelled) return;
        setOpenedResourceIds(new Set((data || []).map((o) => o.ref_id).filter(Boolean)));
      });

    // Fetch primary exam target
    (async () => {
      try {
        const { data: target } = await supabase
          .from('user_exam_targets')
          .select('exam_id')
          .eq('user_id', session.user.id)
          .eq('is_primary', true)
          .maybeSingle();

        if (target?.exam_id && !cancelled) {
          const res = await fetch(`/api/exams?examId=${encodeURIComponent(target.exam_id)}`);
          const data = await res.json();
          if (data.ok && data.exam && !cancelled) {
            setPrimaryTargetExam(data.exam);
          }
        }
      } catch (e) {
        console.warn('primary target fetch in Dashboard:', e);
      }
    })();

    return () => { cancelled = true; };
  }, [session, isEmployer]);

  // Edit Profile States
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editFormData, setEditFormData] = useState({});
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const avatarInputRef = useRef(null);
  const editModalRef = useRef(null);

  // Edit Profile dialog: focus moves in, Tab stays inside, Escape closes, the page behind
  // doesn't scroll, and focus returns to whatever opened it. All undone on close.
  useEffect(() => {
    if (!showEditProfileModal) return undefined;
    const opener = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const dialog = editModalRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])'
    ) || []).filter((el) => el.offsetParent !== null);
    (dialog?.querySelector('.epm-input') || dialog)?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowEditProfileModal(false);
        return;
      }
      if (e.key !== 'Tab' || !dialog) return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
  }, [showEditProfileModal]);

  useEffect(() => {
    const fetchProfile = async () => {
      setLoading(true);
      try {
        const { data: { session: currentSession } } = await supabase.auth.getSession();
        setSession(currentSession);

        const metadataRole = currentSession?.user?.user_metadata?.role;
        if (metadataRole === 'candidate') {
          localStorage.removeItem('employer_session');
        }
        const isEmp = metadataRole === 'employer' || (metadataRole !== 'candidate' && !!localStorage.getItem('employer_session'));
        setIsEmployer(isEmp);
        // Employer sessions redirect to /employer/dashboard below (which
        // does its own profile/metrics fetch) — nothing else in this effect
        // is relevant to them.
        if (isEmp) return;

        let data = null;
        if (currentSession && currentSession.user.id !== '00000000-0000-0000-0000-000000000000') {
          const { data: profileData } = await supabase
            .from('user_profiles')
            .select('*')
            .eq('id', currentSession.user.id)
            .maybeSingle();
          data = profileData;
        }

        if (data) {
          setProfile(data);
        } else {
          // No profile row (or no session at all) — AuthGuard should already
          // have kept us from reaching this page in that state, but if that
          // invariant is ever broken, fail safe by sending the user to
          // profiling rather than fabricating a fake "completed" profile
          // (this page previously showed a hardcoded demo profile here,
          // which would have masked a real user never having onboarded).
          navigate('/profiling');
          return;
        }
      } catch (err) {
        console.error('Error fetching profile:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, [navigate]);

  const handleRecalculate = async () => {
    if (!profile?.raw_profile_data) {
      navigate('/profiling');
      return;
    }
    setLoading(true);
    try {
      const { data: { session: curSession } } = await supabase.auth.getSession();
      const token = curSession?.access_token;
      const res = await axios.post('/api/profile/recommend?topN=10', profile.raw_profile_data, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.data?.ok) {
        navigate('/profiling/results', { state: res.data });
      } else {
        navigate('/profiling');
      }
    } catch (err) {
      console.warn('Fast recalculation error, falling back to full profiling:', err);
      navigate('/profiling');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenEditModal = () => {
    if (!profile) return;
    let prefStates;
    try {
      prefStates = typeof profile.preferred_states === 'string' ? JSON.parse(profile.preferred_states) : (profile.preferred_states || []);
    } catch {
      prefStates = [];
    }
    let candSkills;
    try {
      const parsed = typeof profile.skills === 'string' ? JSON.parse(profile.skills) : (profile.skills || []);
      candSkills = Array.isArray(parsed) ? parsed : Object.keys(parsed);
    } catch {
      candSkills = [];
    }
    setEditFormData({
      full_name: profile.full_name || '',
      service_branch: profile.service_branch || '',
      rank: profile.rank || '',
      years_of_service: profile.years_of_service || 0,
      education_level: profile.education_level || '',
      preferred_states: prefStates,
      skills: candSkills,
      avatar_url: profile.avatar_url || ''
    });
    setAvatarPreview(profile.avatar_url || null);
    setShowEditProfileModal(true);
  };

  // The account menu's "Edit Profile" action deep-links here with
  // `state: { openEditProfile: true }` instead of duplicating this page's
  // edit modal elsewhere — open it once profile data is available, then
  // clear the nav state via `replace` so it doesn't reopen on re-renders.
  useEffect(() => {
    if (!profile || !location.state?.openEditProfile) return;
    // One-time deep-link consumption, not a hot-path effect — the immediate
    // setState here (opening the modal) is intentional and self-limiting,
    // since the replace navigation below clears the triggering state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    handleOpenEditModal();
    navigate('/dashboard', { replace: true, state: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, location.state]);

  const handleAvatarUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setAvatarUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${session?.user?.id}_${Date.now()}.${fileExt}`;
      const filePath = `${fileName}`;
      const { error } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, { cacheControl: '3600', overwrite: true });

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('avatars')
        .getPublicUrl(filePath);

      setAvatarPreview(publicUrl);
      setEditFormData(prev => ({ ...prev, avatar_url: publicUrl }));
    } catch (err) {
      console.error("Avatar upload failed:", err);
      alert("Failed to upload avatar: " + err.message);
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const savePayload = {
        ...editFormData,
        preferred_states: JSON.stringify(editFormData.preferred_states),
        skills: JSON.stringify(editFormData.skills),
      };

      const { error } = await supabase
        .from('user_profiles')
        .update(savePayload)
        .eq('id', session.user.id);

      if (error) throw error;

      let updatedRawData = null;
      if (profile?.raw_profile_data) {
        updatedRawData = {
          ...profile.raw_profile_data,
          fullName: editFormData.full_name,
          serviceBranch: editFormData.service_branch,
          rank: editFormData.rank,
          roleAppointment: editFormData.rank || profile.raw_profile_data.roleAppointment,
          serviceYears: editFormData.years_of_service,
          educationLevel: editFormData.education_level,
          highestQualification: editFormData.education_level || profile.raw_profile_data.highestQualification,
          stateOfDomicile: (editFormData.preferred_states && editFormData.preferred_states[0]) || profile.raw_profile_data.stateOfDomicile,
          preferredStates: editFormData.preferred_states || profile.raw_profile_data.preferredStates,
          specificSkills: editFormData.skills || profile.raw_profile_data.specificSkills,
        };
        await supabase
          .from('user_profiles')
          .update({ raw_profile_data: updatedRawData })
          .eq('id', session.user.id);

        try {
          const { data: { session: curSession } } = await supabase.auth.getSession();
          const token = curSession?.access_token;
          await axios.post('/api/profile/recommend?topN=10', {
            ...updatedRawData,
            priorityTracks: updatedRawData.careerPreferences || [],
          }, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
        } catch (recErr) {
          console.warn('Auto-recalculate after profile edit failed:', recErr);
        }
      }

      alert("Profile updated successfully!");
      setShowEditProfileModal(false);
      window.location.reload();
    } catch (err) {
      console.error("Failed to save profile:", err);
      alert("Error saving profile: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const renderEditProfileModal = () => {
    if (!showEditProfileModal) return null;
    const closeModal = () => setShowEditProfileModal(false);
    return (
      <div className="epm-overlay">
        <div
          ref={editModalRef}
          className="epm-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="epm-title"
          tabIndex={-1}
        >
          {/* Modal Header */}
          <div className="epm-head">
            <h3 id="epm-title" className="epm-title">Edit Profile Details</h3>
            <button type="button" className="epm-close" onClick={closeModal} aria-label="Close edit profile">
              &times;
            </button>
          </div>

          {/* Modal Form: scrolling body + pinned action footer */}
          <form className="epm-form" onSubmit={handleSaveProfile}>
            <div className="epm-body">

              {!isEmployer && (
                <div className="epm-notice">
                  <div className="epm-notice-text">
                    <ShieldCheck size={18} color="var(--ios-olive)" style={{ marginTop: '2px', flexShrink: 0 }} aria-hidden="true" />
                    <p>
                      Only basic identity details can be updated here. To update your physical standards, career preferences, or service details, you must recalculate your profile.
                    </p>
                  </div>
                  <Button type="button" variant="secondary" className="epm-recalc" onClick={() => navigate('/profiling')}>
                    Recalculate Full Profile
                  </Button>
                </div>
              )}

              {/* Avatar Upload block */}
              <div className="epm-avatar-row">
                <div className="epm-avatar">
                  {avatarPreview ? (
                    <img src={avatarPreview} alt="Your profile picture" />
                  ) : (
                    <User size={30} color="white" aria-hidden="true" />
                  )}
                </div>
                <div className="epm-avatar-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="epm-upload"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={avatarUploading}
                    style={{ borderColor: 'var(--c-line-3, #cbd5e1)', color: 'var(--c-ink-1, #0f172a)' }}
                  >
                    {avatarUploading ? 'Uploading...' : 'Upload Profile Picture'}
                  </Button>
                  <span className="epm-hint">JPG, PNG or WEBP. Max 2MB.</span>
                  <input
                    type="file"
                    ref={avatarInputRef}
                    onChange={handleAvatarUpload}
                    accept="image/*"
                    aria-label="Choose a profile picture file"
                    tabIndex={-1}
                    style={{ display: 'none' }}
                  />
                </div>
              </div>

              {/* Conditional Inputs */}
              <div className="epm-grid">
                <div className="epm-field">
                  <label className="epm-label" htmlFor="epm-full-name">Full Name</label>
                  <input
                    id="epm-full-name"
                    className="epm-input"
                    type="text"
                    required
                    autoComplete="name"
                    value={editFormData.full_name || ''}
                    onChange={e => setEditFormData(prev => ({ ...prev, full_name: e.target.value }))}
                  />
                </div>

                <div className="epm-field">
                  <label className="epm-label" htmlFor="epm-service-branch">Service Branch</label>
                  <select
                    id="epm-service-branch"
                    className="epm-input"
                    value={editFormData.service_branch || ''}
                    onChange={e => setEditFormData(prev => ({ ...prev, service_branch: e.target.value }))}
                  >
                    <option value="Indian Army">Indian Army</option>
                    <option value="Indian Navy">Indian Navy</option>
                    <option value="Indian Air Force">Indian Air Force</option>
                  </select>
                </div>

                <div className="epm-field">
                  <label className="epm-label" htmlFor="epm-rank">Rank</label>
                  <input
                    id="epm-rank"
                    className="epm-input"
                    type="text"
                    value={editFormData.rank || ''}
                    onChange={e => setEditFormData(prev => ({ ...prev, rank: e.target.value }))}
                  />
                </div>

                <div className="epm-field">
                  <label className="epm-label" htmlFor="epm-years">Years of Service</label>
                  <input
                    id="epm-years"
                    className="epm-input"
                    type="number"
                    required
                    min="0"
                    inputMode="numeric"
                    value={editFormData.years_of_service || 0}
                    onChange={e => setEditFormData(prev => ({ ...prev, years_of_service: parseInt(e.target.value) || 0 }))}
                  />
                </div>

                <div className="epm-field epm-full">
                  <label className="epm-label" htmlFor="epm-education">Education Level</label>
                  <select
                    id="epm-education"
                    className="epm-input"
                    value={editFormData.education_level || ''}
                    onChange={e => setEditFormData(prev => ({ ...prev, education_level: e.target.value }))}
                  >
                    <option value="Class 10">Class 10</option>
                    <option value="Class 12">Class 12</option>
                    <option value="Graduate">Graduate</option>
                    <option value="Post Graduate">Post Graduate</option>
                  </select>
                </div>

                <div className="epm-field epm-full">
                  <label className="epm-label" htmlFor="epm-states">Preferred States (comma-separated)</label>
                  <input
                    id="epm-states"
                    className="epm-input"
                    type="text"
                    value={Array.isArray(editFormData.preferred_states) ? editFormData.preferred_states.join(', ') : ''}
                    onChange={e => setEditFormData(prev => ({ ...prev, preferred_states: e.target.value.split(',').map(s => s.trim()).filter(Boolean) }))}
                  />
                </div>

                <div className="epm-field epm-full">
                  <label className="epm-label" htmlFor="epm-skills">Skills (comma-separated)</label>
                  <input
                    id="epm-skills"
                    className="epm-input"
                    type="text"
                    value={Array.isArray(editFormData.skills) ? editFormData.skills.join(', ') : ''}
                    onChange={e => setEditFormData(prev => ({ ...prev, skills: e.target.value.split(',').map(s => s.trim()).filter(Boolean) }))}
                  />
                </div>
              </div>
            </div>

            {/* Submit Buttons — pinned below the scrolling body */}
            <div className="epm-foot">
              <Button type="submit" className="epm-save">
                Save Changes
              </Button>
              <Button type="button" variant="secondary" className="epm-cancel" onClick={closeModal}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      </div>
    );
  };


  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--ios-bg)' }}>
        <div style={{ textAlign: 'center' }}>
          <RefreshCw className="animate-spin" size={32} color="var(--ios-olive)" />
          <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>Loading your profile...</p>
        </div>
      </div>
    );
  }

  // Employer sessions get their own dedicated pages now (src/pages/
  // EmployerOnboarding.jsx / EmployerDashboard.jsx) — those do their own
  // profile/onboarding-completeness check, so a blind redirect to the
  // dashboard is enough here.
  if (isEmployer) {
    return <Navigate to="/employer/dashboard" replace />;
  }

  // --- CANDIDATE ONBOARDING GATES ---
  if (profile && !profile.profiling_completed) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 'calc(100vh - 64px)', padding: '2rem' }}>
        <div className="ios-card animate-fade-in" style={{ maxWidth: '500px', textAlign: 'center' }}>
          <ShieldCheck size={64} color="var(--ios-olive)" style={{ marginBottom: '1.5rem', opacity: 0.2 }} />
          <h2 style={{ fontSize: '1.5rem' }}>Complete Your Profile</h2>
          <p style={{ marginBottom: '2rem', color: 'var(--text-secondary)' }}>We need a few details to calculate your Veer Score and find the best exam matches for you.</p>
          <Link to="/profiling" className="btn-primary ios-pill" style={{ textDecoration: 'none', display: 'inline-block' }}>Start Profiling</Link>
        </div>
      </div>
    );
  }

  const rawProfile = profile?.raw_profile_data;
  const transferableSkills = rawProfile ? getTransferableSkills(rawProfile) : [];
  const examMatchesCount = recommendations.length;
  const careerTracksCount = new Set(recommendations.map((r) => r.career_track).filter(Boolean)).size;

  // Career Analysis alignment bars — best score per career track, from the
  // same recommendations already loaded for "Top Exam Matches" (no extra query).
  const alignmentBars = (() => {
    const best = new Map();
    recommendations.forEach((r) => {
      if (!r.career_track) return;
      const score = Math.min(Math.round(r.score ?? 0), 100);
      if (!best.has(r.career_track) || best.get(r.career_track) < score) {
        best.set(r.career_track, score);
      }
    });
    return [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  })();

  const topExamResources = Object.values(topExamByCategory || {}).flat();
  const topExamTotal = topExamResources.length;
  const topExamExplored = topExamResources.filter((r) => openedResourceIds.has(r.resource_id)).length;
  const topExamProgress = topExamTotal > 0 ? Math.round((topExamExplored / topExamTotal) * 100) : null;
  const topExamSubjects = (() => {
    const seen = new Map();
    topExamResources.forEach((res) => {
      const subject = resolveSubjectForTitle(res.title, res.category);
      if (!seen.has(subject.key)) seen.set(subject.key, subject.label);
    });
    return [...seen.values()];
  })();


  return (
    <div className="dashboard-wrapper">
      <div className="dashboard-content animate-fade-in">
        {/* ─── TOP BENTO COMMAND ROW: HERO + NEXT STEP SIDE-BY-SIDE ─── */}
        <div className="dash-top-bento">
          <div className="welcome-hero animate-fade-in" style={bannerImageStyle(welcomeBanner, '--dash-welcome-img')}>
            <div className="welcome-profile-row">
              <div className="welcome-avatar">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <User size={34} color="white" />
                )}
              </div>
              <div className="welcome-identity">
                <span className="welcome-eyebrow">VETERAN COMMAND CENTER</span>
                <h1 className="welcome-name">{profile?.full_name || 'Agniveer'}</h1>
                <span className="welcome-status">
                  <span className={`welcome-status-dot ${profile?.profiling_completed ? 'ok' : 'pending'}`} />
                  {profile?.profiling_completed ? 'Profile Complete' : 'Profile Incomplete'}
                </span>
              </div>

              <div className="welcome-actions">
                <Button
                  variant="ghost"
                  onClick={handleOpenEditModal}
                  className="welcome-action-btn"
                >
                  <Pencil size={14} aria-hidden="true" />
                  Edit Profile
                </Button>
                {!isEmployer && (
                  <Button
                    variant="ghost"
                    onClick={handleRecalculate}
                    disabled={loading}
                    className="welcome-action-btn-secondary"
                    aria-label="Recalculate Matches"
                    title="Recalculate Matches"
                  >
                    {loading ? <RefreshCw className="animate-spin" size={14} /> : <RefreshCw size={14} />}
                    <span className="welcome-action-label">Recalculate</span>
                  </Button>
                )}
              </div>
            </div>

            {!isEmployer && (
              <div className="welcome-stat-row">
                <div className="welcome-stat">
                  <span className="welcome-stat-value">{profile?.veer_score != null ? Math.round(profile.veer_score) : '—'}</span>
                  <span className="welcome-stat-label">Veer Score</span>
                </div>
                <div className="welcome-stat">
                  <span className="welcome-stat-value">{careerTracksCount}</span>
                  <span className="welcome-stat-label">Career Paths</span>
                </div>
                <div className="welcome-stat">
                  <span className="welcome-stat-value">{examMatchesCount}</span>
                  <span className="welcome-stat-label">Exam Matches</span>
                </div>
                <div className="welcome-stat">
                  <span className="welcome-stat-value">{transferableSkills.length}</span>
                  <span className="welcome-stat-label">Skills</span>
                </div>
              </div>
            )}

            {!isEmployer && (primaryTargetExam || topExam) && (() => {
              const objectiveExamId = primaryTargetExam?.id || topExam?.exam_id;
              const objectiveExamName = primaryTargetExam?.name || topExam?.exam_name;
              const { completedCount, totalCount } = countProgress(
                primaryTargetExam ? primaryByCategory : topExamByCategory,
                primaryTargetExam ? primaryCompletedIds : topExamCompletedIds
              );
              const objective = totalCount > 0 && completedCount === totalCount
                ? {
                    type: 'complete',
                    title: `You've completed prep for ${objectiveExamName}`,
                    subtitle: 'Keep your edge sharp with a mock test or past-year paper.',
                    targetUrl: `/quiz-center?exam=${objectiveExamId}`,
                    completedCount,
                    totalCount,
                  }
                : {
                    type: 'read',
                    title: `Continue Preparing for ${objectiveExamName}`,
                    subtitle: 'Complete today\'s study materials, guidebooks, and mock tests for your target exam.',
                    targetUrl: `/learning-center?exam=${objectiveExamId}`,
                    completedCount,
                    totalCount,
                  };
              return (
                <div className="dash-hero-objective">
                  <TodayObjectiveCard
                    examId={objectiveExamId}
                    examName={objectiveExamName}
                    objective={objective}
                    compact
                  />
                </div>
              );
            })()}
          </div>

          {/* Top-Right Bento Slot: Your Next Step + Quick CV Card */}
          <div className="dash-bento-right-stack">
          {!isEmployer && topExam ? (
            <div className="next-step-card">
              <div className="next-step-top">
                <div className="next-step-thumb-icon">
                  <ExamThumbnail
                    label={topExam.exam_name}
                    conductingBodyName={examThumbnails[topExam.exam_id]?.conductingBody}
                    thumbnailSubject={examThumbnails[topExam.exam_id]?.thumbnailSubject}
                    categoryName={examThumbnails[topExam.exam_id]?.category || topExam.category || topExam.career_track}
                    level={examThumbnails[topExam.exam_id]?.level || (topExam.state_ut ? 'state' : 'central')}
                    stateName={topExam.state_ut || ''}
                    size="sm"
                  />
                </div>
                <div className="next-step-info">
                  <span className="next-step-eyebrow">YOUR NEXT STEP</span>
                  <h3>{topExam.exam_name}</h3>
                  {topExam.career_track && <p className="next-step-body"><Briefcase size={13} /> {topExam.career_track}</p>}
                </div>
                {topExam.score != null && (() => {
                  const pct = Math.min(Math.round(topExam.score), 100);
                  const r = 26;
                  const c = 2 * Math.PI * r;
                  return (
                    <div className="match-ring" style={{ width: 62, height: 62 }}>
                      <svg width="62" height="62" viewBox="0 0 62 62">
                        <circle cx="31" cy="31" r={r} fill="none" stroke="rgba(75,107,50,0.12)" strokeWidth="5.5" />
                        <circle
                          cx="31" cy="31" r={r} fill="none" stroke="var(--ios-olive)" strokeWidth="5.5"
                          strokeDasharray={c} strokeDashoffset={c - (pct / 100) * c}
                          strokeLinecap="round" transform="rotate(-90 31 31)"
                        />
                      </svg>
                      <div className="match-ring-label">
                        <strong style={{ fontSize: '0.85rem' }}>{pct}%</strong>
                        <span>Match</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {topExamProgress != null ? (
                <div className="next-step-progress">
                  <div className="score-bar-bg"><div className="score-bar-fill" style={{ width: `${topExamProgress}%` }}></div></div>
                  <span>{topExamProgress}% prepared — {topExamExplored} of {topExamTotal} resources explored</span>
                </div>
              ) : topExamTotal > 0 && (
                <p className="card-desc" style={{ margin: 0, fontSize: '0.82rem' }}>You have {topExamTotal} resource{topExamTotal === 1 ? '' : 's'} available.</p>
              )}

              {!topExamContentLoading && topExamSubjects.length > 0 && (
                <div className="next-step-subjects">
                  {topExamSubjects.slice(0, 4).map((label) => (
                    <span key={label} className="next-step-subject"><CheckCircle2 size={12} color="#16a34a" /> {label}</span>
                  ))}
                </div>
              )}

              {(topExam.lc_exam_id || topExam.exam_id) && (
                <Link to={`/learning-center?exam=${topExam.lc_exam_id || topExam.exam_id}`} state={{ from: '/dashboard' }} className="btn-primary ios-pill next-step-cta" style={{ width: '100%', justifyContent: 'center' }}>
                  Continue Preparation <ArrowRight size={15} />
                </Link>
              )}
            </div>
          ) : null}

          {!isEmployer && (
            <Card padding="sm" className="rail-card" style={{ borderRadius: '18px', border: '1px solid rgba(15, 23, 42, 0.08)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="rail-card-header" style={{ marginBottom: '0.25rem' }}>
                    <FileText size={15} color="var(--ios-olive)" />
                    <span className="rail-card-title" style={{ color: 'var(--ios-olive)' }}>INDUSTRY-READY CV</span>
                  </div>
                  <p className="card-desc" style={{ margin: 0, fontSize: '0.8rem' }}>
                    Your military-to-corporate ATS resume is ready to preview &amp; download.
                  </p>
                </div>
                <Link to="/cv" className="btn-primary ios-pill" style={{ textDecoration: 'none', display: 'inline-flex', whiteSpace: 'nowrap', fontSize: '0.78rem', padding: '0.55rem 1rem' }}>
                  Open CV <ArrowRight size={14} />
                </Link>
              </div>
            </Card>
          )}
          </div>
        </div>

        {/* ─── QUICK ACTION LAUNCH DOCK ─── */}
        {!isEmployer && (
          <div className="dash-action-dock">
            <button type="button" className="dash-dock-pill" onClick={handleOpenEditModal}>
              <User size={15} /> <span>Update Profile</span>
            </button>
            <button type="button" className="dash-dock-pill" onClick={() => navigate('/jobs')}>
              <Briefcase size={15} /> <span>Browse Jobs</span>
            </button>
            <button type="button" className="dash-dock-pill" onClick={() => navigate('/messaging')}>
              <MessageSquare size={15} /> <span>Messages</span>
            </button>
            <button type="button" className="dash-dock-pill" onClick={() => navigate('/cv')}>
              <FileText size={15} /> <span>ATS CV Builder</span>
            </button>
            <button type="button" className="dash-dock-pill" onClick={() => navigate('/quiz-center', { state: { from: location.pathname + location.search } })}>
              <Zap size={15} /> <span>Mock Tests</span>
            </button>
          </div>
        )}

        <div className="dashboard-body">
        <div className="dashboard-main">
          {/* ─── 3-COLUMN COMPACT HUBS BENTO (LEARNING · NETWORK · FINANCE) ─── */}
          <section>
            <div className="section-header-plain">
              <div>
                <h2>Mission Hubs</h2>
                <p>Direct access to preparation, veteran network, and financial planning</p>
              </div>
            </div>
            <div className="dash-hubs-bento">
              {/* Hub 1: Learning Center */}
              <div className="dash-hub-card">
                <div className="dash-hub-head">
                  <div>
                    <h3>Learning Center</h3>
                    <p>Your preparation resources</p>
                  </div>
                  <Link to="/learning-center" className="section-view-all" aria-label="View all: Learning Center">All <ArrowRight size={12} /></Link>
                </div>
                <div className="dash-hub-items">
                  {[
                    { id: 'study-guides', title: 'Study Guides', icon: 'S10_study_guide.png', desc: 'Guides & précis', path: '/learning-center' },
                    { id: 'pyq', title: 'PYQ Center', icon: 'S09_learning_center.png', desc: 'Previous year papers', path: '/pyq-center' },
                    { id: 'quiz', title: 'Quiz Center', icon: 'S11_mock_test.png', desc: 'Timed mock tests', path: '/quiz-center' },
                  ].map((cat) => (
                    <div key={cat.id} className="dash-hub-row" onClick={() => navigate(cat.path, { state: { from: location.pathname + location.search } })}>
                      <img src={`/veernxt_assets/icons/${cat.icon}`} alt="" loading="lazy" decoding="async" />
                      <div className="dash-hub-row-text">
                        <strong>{cat.title}</strong>
                        <span>{cat.desc}</span>
                      </div>
                      <ArrowRight size={14} className="dash-hub-arrow" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Hub 2: My Network */}
              <div className="dash-hub-card">
                <div className="dash-hub-head">
                  <div>
                    <h3>My Network</h3>
                    <p>Connections for transition</p>
                  </div>
                  <Link to="/network" className="section-view-all" aria-label="View all: My Network">All <ArrowRight size={12} /></Link>
                </div>
                <div className="dash-hub-items">
                  {[
                    { id: 'peers', title: 'Peers', icon: 'S30_peer_network.png', desc: 'Transitioning veterans', to: '/network?tab=veterans' },
                    { id: 'mentors', title: 'Mentorship', icon: 'S26_mentor.png', desc: 'Guidance from veterans', to: '/network?tab=mentors' },
                    { id: 'recruiters', title: 'Recruiters', icon: 'S29_recruiter.png', desc: 'Corporate connections', to: '/network?tab=recruiters' },
                  ].map((cat) => (
                    <div key={cat.id} className="dash-hub-row" onClick={() => navigate(cat.to)}>
                      <img src={`/veernxt_assets/icons/${cat.icon}`} alt="" loading="lazy" decoding="async" />
                      <div className="dash-hub-row-text">
                        <strong>{cat.title}</strong>
                        <span>{cat.desc}</span>
                      </div>
                      <ArrowRight size={14} className="dash-hub-arrow" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Hub 3: Financial Guidance */}
              <div className="dash-hub-card">
                <div className="dash-hub-head">
                  <div>
                    <h3>Financial Guidance</h3>
                    <p>Schemes, loans &amp; pension</p>
                  </div>
                  <Link to="/financial-guidance" className="section-view-all" aria-label="View all: Financial Guidance">All <ArrowRight size={12} /></Link>
                </div>
                <div className="dash-hub-items">
                  {[
                    { id: 'loans', title: 'Education Loans', icon: 'S32_education_loan.png', desc: 'Low-interest rates', to: '/financial-guidance?topic=loans' },
                    { id: 'seed', title: 'Start-up Funding', icon: 'S35_business_funding.png', desc: 'Seed capital schemes', to: '/financial-guidance?topic=startup' },
                    { id: 'pension', title: 'Pension Guidance', icon: 'S36_financial_readiness.png', desc: 'Maximize benefits', to: '/financial-guidance?topic=pension' },
                  ].map((cat) => (
                    <div key={cat.id} className="dash-hub-row" onClick={() => navigate(cat.to)}>
                      <img src={`/veernxt_assets/icons/${cat.icon}`} alt="" loading="lazy" decoding="async" />
                      <div className="dash-hub-row-text">
                        <strong>{cat.title}</strong>
                        <span>{cat.desc}</span>
                      </div>
                      <ArrowRight size={14} className="dash-hub-arrow" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Top 10 Exam Matches Section */}
          <section className="recommendations-section">
            <div className="section-header-plain" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem', flexWrap: 'wrap' }}>
                  <h2>Top 10 Exam Recommendations</h2>
                  <span className="rec-badge-pill">
                    <Sparkles size={13} /> Matched for You
                  </span>
                </div>
                <p>Personalised exam recommendations based on your preferences, qualifications, and active vacancies</p>
              </div>
            </div>

            {recommendations.length > 0 ? (
              <div className="recommendations-list">
                {recommendations.slice(0, 10).map((rec, idx) => (
                  <Link
                    key={rec.exam_id || idx}
                    to={(rec.lc_exam_id || rec.exam_id) ? `/learning-center?exam=${rec.lc_exam_id || rec.exam_id}` : '/learning-center'}
                    state={(rec.lc_exam_id || rec.exam_id) ? { from: '/dashboard' } : undefined}
                    className={`recommendation-item ${idx === 0 ? 'recommendation-item-top' : ''}`}
                  >
                    <div className="rec-rank">{idx + 1}</div>
                    <ExamThumbnail
                      label={rec.exam_name}
                      conductingBodyName={examThumbnails[rec.exam_id]?.conductingBody}
                      thumbnailSubject={examThumbnails[rec.exam_id]?.thumbnailSubject}
                      categoryName={examThumbnails[rec.exam_id]?.category || rec.category || rec.career_track}
                      level={examThumbnails[rec.exam_id]?.level || (rec.state_ut ? 'state' : 'central')}
                      stateName={rec.state_ut || ''}
                      size="sm"
                    />
                    <div className="rec-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: '1.02rem', margin: 0 }}>{rec.exam_name}</h3>
                        {idx === 0 && <span className="rec-top-tag">Top Fit</span>}
                        {rec.category && <span className="rec-cat-tag">{rec.category}</span>}
                      </div>
                      <div className="rec-meta" style={{ marginTop: '0.2rem' }}>
                        <span><Briefcase size={12} /> {rec.career_track}</span>
                        {rec.conducting_body && <span>{rec.conducting_body}</span>}
                        {rec.state_ut && <span><MapPin size={12} /> {rec.state_ut}</span>}
                        {rec.vacancy_count ? <span><strong>{rec.vacancy_count}</strong> Vacancies</span> : null}
                      </div>
                    </div>
                    <div className="rec-score-pill-wrap">
                      <span className="rec-score-pill">{Math.min(Math.round(rec.score), 100)}% Match</span>
                      <ArrowRight size={15} color="var(--ios-olive)" />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="empty-matches">
                <p>No matches found yet.</p>
                <Link to="/profiling" className="btn-primary ios-pill" style={{ textDecoration: 'none' }}>Complete Profiling</Link>
              </div>
            )}
          </section>
        </div>

        {/* Right utility rail */}
        <aside className="dashboard-rail">
          {!isEmployer && alignmentBars.length > 0 && (
            <Card padding="sm" className="rail-card">
              <div className="rail-card-header">
                <span className="rail-card-title"><BarChart3 size={15} /> Career Analysis</span>
              </div>
              <p className="rail-card-desc">
                Your profile shows strong alignment with {alignmentBars.slice(0, 3).map((b) => b[0]).join(', ')} roles.
              </p>
              <div className="rail-bars">
                {alignmentBars.map(([track, score]) => (
                  <div className="rail-bar-row" key={track}>
                    <span className="rail-bar-label">{track}</span>
                    <div className="score-bar-bg"><div className="score-bar-fill" style={{ width: `${score}%` }}></div></div>
                    <span className="rail-bar-value">{score}%</span>
                  </div>
                ))}
              </div>
              <Link to="/profiling/results" className="rail-card-link">View Details <ArrowRight size={12} /></Link>
            </Card>
          )}

          {!isEmployer && (
            <Card padding="sm" className="rail-card">
              <div className="rail-card-header">
                <FileText size={16} color="var(--ios-olive)" />
                <span className="rail-card-title" style={{ color: 'var(--ios-olive)' }}>INDUSTRY-READY CV</span>
              </div>
              <p className="card-desc" style={{ marginBottom: '1rem' }}>Your personalised CV is ready. Download it, or update your profile to refresh it.</p>
              <Link to="/cv" className="btn-primary ios-pill" style={{ textDecoration: 'none', display: 'inline-flex', width: 'fit-content' }}>
                Preview &amp; Download CV
              </Link>
            </Card>
          )}

          <Link to="/learning-center" className="rail-card rail-promo" style={bannerImageStyle(learningPromoBanner, '--dash-learning-promo-img')}>
            <h3>{learningPromoBanner.title}<br />{learningPromoBanner.title_highlight}</h3>
            <p>{learningPromoBanner.subtitle}</p>
            <span className="rail-promo-cta">{learningPromoBanner.cta_label} <ArrowRight size={14} /></span>
          </Link>

          <Card padding="sm" className="rail-card rail-quote">
            <Quote size={18} />
            <p className="rail-quote-text">Same discipline.<br />New horizons.</p>
            <p className="rail-quote-sub">Opportunities don't end with service. They evolve.</p>
          </Card>
        </aside>
        </div>
      </div>

      {renderEditProfileModal()}

      <style dangerouslySetInnerHTML={{ __html: `
        .dashboard-wrapper {
          width: 100%;
          max-width: 1600px;
          margin: 0 auto;
          padding: 2rem clamp(1.25rem, 3vw, 2.5rem) 3rem;
          box-sizing: border-box;
        }
        .dash-top-bento {
          display: grid;
          grid-template-columns: 1.55fr 1fr;
          gap: 1.25rem;
          margin-bottom: 1.25rem;
          align-items: stretch;
        }
        .dash-bento-right-stack {
          display: flex;
          flex-direction: column;
          gap: 1rem;
          justify-content: space-between;
        }
        .dash-bento-right-stack .next-step-card {
          flex: 1;
          justify-content: space-between;
        }
        .next-step-thumb-icon {
          flex-shrink: 0;
        }
        .next-step-thumb-icon .lc-thumb-sm {
          width: 48px;
          height: 48px;
          border-radius: 12px;
          font-size: 0.8rem;
        }
        .welcome-eyebrow {
          font-size: 0.65rem;
          font-weight: 800;
          letter-spacing: 0.16em;
          color: #C9A84C;
          text-transform: uppercase;
        }
        .dash-hero-objective {
          position: relative;
          z-index: 2;
          margin-top: 0.25rem;
        }
        .dash-action-dock {
          display: flex;
          flex-wrap: wrap;
          gap: 0.65rem;
          margin-bottom: 1.75rem;
          padding: 0.75rem;
          border-radius: 16px;
          background: var(--ios-card, #ffffff);
          border: 1px solid rgba(15, 23, 42, 0.08);
          box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
        }
        .dash-dock-pill {
          flex: 1 1 140px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
          padding: 0.65rem 1rem;
          border-radius: 12px;
          border: 1px solid rgba(75, 107, 50, 0.16);
          background: rgba(75, 107, 50, 0.06);
          color: var(--ios-text);
          font-size: 0.8rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .dash-dock-pill svg {
          color: var(--ios-olive);
        }
        .dash-dock-pill:hover {
          background: var(--ios-olive);
          border-color: var(--ios-olive);
          color: #ffffff;
          transform: translateY(-1px);
        }
        .dash-dock-pill:hover svg {
          color: #ffffff;
        }
        .dash-hubs-bento {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 1rem;
        }
        .dash-hub-card {
          background: var(--ios-card, #ffffff);
          border: 1px solid rgba(15, 23, 42, 0.08);
          border-radius: 18px;
          padding: 1.15rem;
          box-shadow: 0 4px 16px -6px rgba(15, 23, 42, 0.06);
          display: flex;
          flex-direction: column;
          gap: 0.9rem;
        }
        .dash-hub-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 0.5rem;
          padding-bottom: 0.7rem;
          border-bottom: 1px solid rgba(15, 23, 42, 0.06);
        }
        .dash-hub-head h3 {
          margin: 0;
          font-size: 1rem;
          font-weight: 800;
          color: var(--ios-text);
        }
        .dash-hub-head p {
          margin: 0.15rem 0 0;
          font-size: 0.74rem;
          color: var(--c-ink-4, #64748b);
        }
        .dash-hub-items {
          display: flex;
          flex-direction: column;
          gap: 0.55rem;
        }
        .dash-hub-row {
          display: flex;
          align-items: center;
          gap: 0.7rem;
          padding: 0.55rem 0.65rem;
          border-radius: 12px;
          background: var(--ios-secondary, #f8fafc);
          border: 1px solid transparent;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .dash-hub-row:hover {
          border-color: var(--ios-olive);
          background: rgba(75, 107, 50, 0.06);
          transform: translateX(2px);
        }
        .dash-hub-row img {
          width: 38px;
          height: 38px;
          border-radius: 9px;
          object-fit: cover;
          flex-shrink: 0;
        }
        .dash-hub-row-text {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
        }
        .dash-hub-row-text strong {
          font-size: 0.82rem;
          font-weight: 700;
          color: var(--ios-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .dash-hub-row-text span {
          font-size: 0.71rem;
          color: var(--c-ink-4, #64748b);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .dash-hub-arrow {
          color: var(--ios-olive);
          flex-shrink: 0;
        }
        .recommendation-item-top {
          border-color: rgba(75, 107, 50, 0.35);
          background: linear-gradient(90deg, rgba(75, 107, 50, 0.04) 0%, var(--ios-card, #ffffff) 40%);
        }
        @media (max-width: 1120px) {
          .dash-top-bento {
            grid-template-columns: 1fr;
          }
          .dash-hubs-bento {
            grid-template-columns: 1fr;
          }
        }
        .welcome-hero {
          margin-bottom: 0;
          background-image: linear-gradient(125deg, rgba(7, 20, 12, 0.93) 0%, rgba(13, 35, 21, 0.86) 58%, rgba(46, 74, 31, 0.72) 100%), var(--dash-welcome-img, url("/veernxt_assets/banners/B14_next_chapter.png"));
          background-size: cover;
          background-position: center;
          padding: 1.75rem 2rem;
          border-radius: 22px;
          border: 1px solid rgba(201, 168, 76, 0.28);
          position: relative;
          overflow: hidden;
          box-shadow: 0 18px 42px -12px rgba(7, 20, 12, 0.35);
          display: flex;
          flex-direction: column;
          gap: 1.35rem;
        }
        .welcome-avatar {
          width: 68px;
          height: 68px;
          flex-shrink: 0;
          border-radius: 50%;
          background: rgba(255,255,255,0.12);
          display: flex;
          align-items: center;
          justify-content: center;
          border: 2.5px solid rgba(201, 168, 76, 0.7);
          overflow: hidden;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
        }
        .welcome-identity {
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
          min-width: 140px;
          margin-right: auto;
          flex: 1;
        }
        .welcome-name {
          font-size: 1.9rem;
          font-weight: 800;
          letter-spacing: -0.02em;
          color: white;
          margin: 0;
          line-height: 1.2;
          word-break: break-word;
        }
        .welcome-status {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          font-size: 0.85rem;
          font-weight: 600;
          color: rgba(255,255,255,0.85);
          width: fit-content;
        }
        .welcome-status-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .welcome-status-dot.ok {
          background: #8BD17C;
        }
        .welcome-status-dot.pending {
          background: #fbbf24;
        }
        .welcome-actions {
          position: relative;
          z-index: 2;
          display: flex;
          gap: 0.75rem;
          flex-wrap: wrap;
        }
        .welcome-action-btn {
          background: rgba(255,255,255,0.22) !important;
          color: white !important;
          border: 1px solid rgba(255,255,255,0.4) !important;
          backdrop-filter: blur(6px);
          white-space: nowrap;
          transition: all 0.15s ease;
        }
        .welcome-action-btn:hover {
          background: rgba(255,255,255,0.32) !important;
          transform: translateY(-1px);
        }
        .welcome-action-btn-secondary {
          background: rgba(255,255,255,0.12) !important;
          color: white !important;
          border: 1px solid rgba(255,255,255,0.3) !important;
          backdrop-filter: blur(6px);
          white-space: nowrap;
          transition: all 0.15s ease;
        }
        .welcome-action-btn-secondary:hover {
          background: rgba(255,255,255,0.22) !important;
          transform: translateY(-1px);
        }
        .welcome-stat-row {
          position: relative;
          z-index: 2;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
          gap: 0.85rem;
          padding-top: 1.15rem;
          border-top: 1px solid rgba(255,255,255,0.14);
        }
        .welcome-stat {
          display: flex;
          flex-direction: column;
          gap: 0.2rem;
          padding: 0.75rem 1rem;
          border-radius: 14px;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.1);
          backdrop-filter: blur(8px);
        }
        .welcome-stat-value {
          font-size: 1.65rem;
          font-weight: 850;
          color: #9fd372;
          line-height: 1.05;
          letter-spacing: -0.03em;
        }
        .welcome-stat-label {
          font-size: 0.7rem;
          font-weight: 700;
          color: rgba(255,255,255,0.78);
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }
        .card-illustration {
          position: absolute;
          bottom: -10px;
          right: -10px;
          width: 180px;
          height: 180px;
          object-fit: contain;
          object-position: bottom right;
          opacity: 0.9;
          pointer-events: none;
          z-index: 0;
        }
        .dashboard-body {
          display: grid;
          grid-template-columns: 1fr 300px;
          gap: 2rem;
          align-items: start;
        }
        .dashboard-main {
          display: flex;
          flex-direction: column;
          gap: 2.5rem;
          min-width: 0;
        }
        .dashboard-rail {
          display: flex;
          flex-direction: column;
          gap: 1.25rem;
          min-width: 0;
        }

        .rail-card {
          display: flex;
          flex-direction: column;
        }
        .rail-card-header {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          margin-bottom: 0.75rem;
        }
        .rail-card-title {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          font-weight: 700;
          font-size: 0.85rem;
          color: var(--ios-text);
        }
        .rail-card-desc {
          font-size: 0.8rem;
          color: var(--c-ink-4, #64748b);
          line-height: 1.5;
          margin: 0 0 1rem;
        }
        .rail-card-link {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          margin-top: 0.9rem;
          color: var(--ios-olive);
          font-size: 0.78rem;
          font-weight: 700;
          text-decoration: none;
        }
        .rail-card-link:hover {
          text-decoration: underline;
        }
        .rail-quote {
          background: linear-gradient(135deg, #09180f 0%, #153320 100%) !important;
          border: 1px solid rgba(201, 168, 76, 0.32) !important;
          color: #ffffff;
        }
        .rail-quote svg {
          color: #C9A84C !important;
        }
        .rail-quote-text {
          font-size: 1.15rem;
          font-weight: 800;
          color: #ffffff;
          margin: 0.6rem 0 0.4rem;
          line-height: 1.28;
          letter-spacing: -0.01em;
        }
        .rail-quote-sub {
          font-size: 0.78rem;
          color: rgba(255, 255, 255, 0.76);
          margin: 0;
          line-height: 1.45;
        }
        .rail-bars {
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }
        .rail-bar-row {
          display: grid;
          grid-template-columns: 85px 1fr 34px;
          align-items: center;
          gap: 0.5rem;
        }
        .rail-bar-label {
          font-size: 0.72rem;
          font-weight: 600;
          color: var(--ios-text);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .rail-bar-value {
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--ios-olive);
          text-align: right;
        }
        .rail-promo {
          background-image: linear-gradient(rgba(10,30,10,0.75), rgba(10,30,10,0.75)), var(--dash-learning-promo-img, url("/veernxt_assets/banners/B08_learning_path.png"));
          background-size: cover;
          background-position: center;
          color: #fff;
          border-radius: var(--radius-lg, 16px);
          padding: 1.25rem;
          text-decoration: none;
          box-shadow: var(--shadow-2);
          display: block;
        }
        .rail-promo h3 {
          margin: 0 0 0.4rem;
          font-size: 1.05rem;
          font-weight: 800;
          line-height: 1.25;
        }
        .rail-promo p {
          margin: 0 0 0.9rem;
          font-size: 0.8rem;
          color: rgba(255,255,255,0.75);
        }
        .rail-promo-cta {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          background: #fbbf24;
          color: #1b2e1b;
          padding: 0.45rem 0.9rem;
          border-radius: 999px;
          font-size: 0.78rem;
          font-weight: 700;
        }
        .quick-actions-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 0.6rem;
        }
        .quick-action-btn {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 0.4rem;
          background: var(--ios-secondary, #f8fafc);
          border: 1px solid rgba(0,0,0,0.05);
          border-radius: var(--radius-md, 10px);
          padding: 0.75rem;
          font-size: 0.75rem;
          font-weight: 600;
          color: var(--ios-text);
          cursor: pointer;
          text-align: left;
          transition: transform 0.15s, box-shadow 0.15s;
        }
        .quick-action-btn:hover {
          transform: translateY(-2px);
          box-shadow: var(--shadow-1);
          color: var(--ios-olive);
        }
        .match-ring {
          position: relative;
          width: 72px;
          height: 72px;
          flex-shrink: 0;
        }
        .match-ring svg {
          transition: stroke-dashoffset 0.4s ease;
        }
        .match-ring-label {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          line-height: 1;
        }
        .match-ring-label strong {
          font-size: 0.95rem;
          font-weight: 800;
          color: var(--ios-text);
        }
        .match-ring-label span {
          font-size: 0.6rem;
          color: var(--c-ink-4, #64748b);
          font-weight: 600;
        }

        .section-header-plain {
          margin-bottom: 1rem;
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 0.75rem;
        }
        .section-header-plain > div {
          min-width: 0;
        }
        .section-header-plain h2 {
          font-size: 1.25rem;
          font-weight: 800;
          letter-spacing: -0.02em;
          color: var(--ios-text);
          margin: 0 0 0.2rem;
        }
        .section-header-plain p {
          font-size: 0.85rem;
          color: var(--c-ink-4, #64748b);
          margin: 0;
        }

        .next-step-card {
          background: var(--ios-card);
          border: 1px solid rgba(15, 23, 42, 0.08);
          border-top: 3px solid var(--ios-olive);
          border-radius: 18px;
          padding: 1.5rem;
          box-shadow: 0 8px 24px -10px rgba(15, 23, 42, 0.08);
          display: flex;
          flex-direction: column;
          gap: 1.15rem;
        }
        .next-step-top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 1.15rem;
        }
        .next-step-thumb {
          width: 160px;
          flex-shrink: 0;
        }
        .next-step-info {
          flex: 1;
          min-width: 0;
        }

        .lc-thumb-sm { width: 34px; height: 34px; border-radius: 7px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 0.65rem; font-weight: 800; color: rgba(255,255,255,0.92); }
        .lc-thumb-lg { width: 100%; aspect-ratio: 3 / 4; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0.75rem; gap: 0.5rem; }
        .lc-thumb-lg-subject { font-size: 0.62rem; font-weight: 700; letter-spacing: 0.08em; color: rgba(255,255,255,0.9); text-transform: uppercase; text-shadow: 0 1px 4px rgba(0,0,0,0.65); }
        .lc-thumb-lg-label { font-weight: 800; font-size: 0.8rem; line-height: 1.25; color: #fff; white-space: pre-line; text-shadow: 0 1px 4px rgba(0,0,0,0.65); }
        .lc-thumb-lg-badge { font-size: 0.65rem; font-weight: 800; letter-spacing: 0.04em; background: rgba(0,0,0,0.28); color: white; padding: 0.2rem 0.5rem; border-radius: 999px; }

        .next-step-eyebrow {
          display: block;
          font-size: 0.72rem;
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--ios-olive);
          margin-bottom: 0.2rem;
        }
        .next-step-top h3 {
          font-size: 1.3rem;
          font-weight: 800;
          color: var(--ios-text);
          margin: 0;
          line-height: 1.25;
        }
        .next-step-body {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          color: var(--c-ink-4, #64748b);
          font-size: 0.85rem;
          margin: 0.3rem 0 0;
        }
        .next-step-progress {
          display: flex;
          flex-direction: column;
          gap: 0.4rem;
        }
        .next-step-progress span {
          font-size: 0.78rem;
          color: var(--c-ink-4, #64748b);
          font-weight: 600;
        }
        .next-step-subjects {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem 1rem;
        }
        .next-step-subject {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          font-size: 0.82rem;
          color: var(--ios-text);
          font-weight: 600;
          background: var(--ios-secondary, #f8fafc);
          padding: 0.25rem 0.6rem;
          border-radius: 6px;
          border: 1px solid rgba(0,0,0,0.04);
        }
        .next-step-cta {
          align-self: flex-start;
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
        }

        .nav-card-cta {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          margin-top: 0.35rem;
          color: var(--ios-olive);
          font-size: 0.78rem;
          font-weight: 700;
        }

        .section-view-all {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          flex-shrink: 0;
          padding: 0.35rem 0.85rem;
          border-radius: 999px;
          background: rgba(75, 107, 50, 0.08);
          border: 1px solid rgba(75, 107, 50, 0.18);
          color: var(--ios-olive);
          font-size: 0.78rem;
          font-weight: 700;
          text-decoration: none;
          white-space: nowrap;
          transition: background 0.15s ease, transform 0.15s ease;
        }
        .section-view-all:hover {
          background: rgba(75, 107, 50, 0.15);
          transform: translateX(1px);
        }
        .section-view-all:focus-visible,
        .category-card:focus-visible {
          outline: 2px solid var(--ios-olive);
          outline-offset: 2px;
        }

        .category-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
          gap: 1rem;
        }
        .category-card {
          background: var(--ios-card, #ffffff);
          border-radius: 16px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
          cursor: pointer;
          border: 1px solid rgba(15, 23, 42, 0.08);
          box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
        }
        .category-card:hover {
          transform: translateY(-3px);
          border-color: var(--ios-olive);
          box-shadow: 0 12px 28px -8px rgba(75, 107, 50, 0.2);
        }
        .category-card img {
          width: 100%;
          height: 138px;
          object-fit: cover;
          display: block;
          transition: transform 0.4s ease;
        }
        .category-card:hover img {
          transform: scale(1.04);
        }
        .category-card-content {
          padding: 0.95rem 1.1rem 1.1rem;
          display: flex;
          flex-direction: column;
          flex: 1;
        }
        .category-card-content h3 {
          font-size: 0.98rem;
          font-weight: 700;
          margin: 0 0 0.25rem;
          color: var(--ios-text);
        }
        .category-card-content p {
          font-size: 0.8rem;
          color: var(--c-ink-4, #64748b);
          margin: 0 0 0.5rem;
          line-height: 1.35;
        }
        
        .card-top {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          margin-bottom: 1.25rem;
        }
        .score-card .score-display {
          font-size: 5rem;
          font-weight: 800;
          letter-spacing: -0.05em;
          line-height: 1;
          margin-bottom: 1rem;
          color: var(--ios-olive);
        }
        .card-desc {
          color: var(--c-ink-4, #777);
          font-size: 0.95rem;
          line-height: 1.5;
        }
        .library-card {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .offer-card {
          background: linear-gradient(135deg, rgba(75,107,50,0.08) 0%, rgba(75,107,50,0.03) 100%);
          border: 1px dashed var(--ios-olive);
          border-radius: var(--radius-md);
          padding: 1.5rem;
          box-shadow: var(--shadow-1);
        }
        .recommendations-list {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0.75rem;
        }
        .recommendation-item {
          display: flex;
          align-items: center;
          gap: 0.85rem;
          padding: 0.85rem 1rem;
          background: var(--ios-card, #ffffff);
          border: 1px solid rgba(15, 23, 42, 0.08);
          border-radius: 14px;
          box-shadow: 0 2px 8px rgba(15, 23, 42, 0.03);
          transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
          text-decoration: none;
          color: inherit;
          min-width: 0;
        }
        .recommendation-item:hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 24px -8px rgba(75, 107, 50, 0.18);
          border-color: var(--ios-olive);
        }
        .rec-score-pill-wrap {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          flex-shrink: 0;
          margin-left: auto;
        }
        .rec-score-pill {
          font-size: 0.72rem;
          font-weight: 800;
          color: var(--ios-olive);
          background: rgba(75, 107, 50, 0.1);
          border: 1px solid rgba(75, 107, 50, 0.22);
          padding: 0.25rem 0.55rem;
          border-radius: 999px;
          white-space: nowrap;
        }
        @media (max-width: 900px) {
          .recommendations-list {
            grid-template-columns: 1fr;
          }
        }
        .rec-rank {
          width: 32px;
          height: 32px;
          background: var(--c-bg-0, white);
          border-radius: var(--radius-sm, 8px);
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 800;
          color: var(--ios-olive);
          font-size: 0.88rem;
          flex-shrink: 0;
          box-shadow: 0 1px 4px rgba(0,0,0,0.06);
        }
        .rec-info {
          flex: 1;
          min-width: 0;
        }
        .rec-info h3 {
          font-size: 1.05rem;
          font-weight: 700;
          margin-bottom: 0.2rem;
          color: var(--ios-text);
        }
        .rec-meta {
          display: flex;
          gap: 0.85rem;
          font-size: 0.75rem;
          color: var(--c-ink-4, #64748b);
          flex-wrap: wrap;
        }
        .rec-meta span {
          display: flex;
          align-items: center;
          gap: 0.25rem;
        }
        .rec-score-section {
          width: 130px;
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
          flex-shrink: 0;
        }
        .score-bar-bg {
          height: 6px;
          background: rgba(0,0,0,0.07);
          border-radius: 999px;
          overflow: hidden;
        }
        .score-bar-fill {
          height: 100%;
          background: var(--ios-olive-fill, var(--ios-olive));
          border-radius: 999px;
        }
        .score-text {
          font-size: 0.72rem;
          font-weight: 700;
          color: var(--ios-olive);
          text-align: right;
        }
        .rec-badge-pill {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          background: rgba(75, 107, 50, 0.12);
          color: var(--ios-olive);
          font-size: 0.72rem;
          font-weight: 700;
          padding: 0.2rem 0.6rem;
          border-radius: 999px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .rec-explore-lc-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          color: var(--ios-olive);
          font-size: 0.82rem;
          font-weight: 700;
          text-decoration: none;
          padding: 0.45rem 0.85rem;
          background: var(--ios-card);
          border: 1px solid rgba(75, 107, 50, 0.25);
          border-radius: 999px;
          transition: all 0.2s;
        }
        .rec-explore-lc-badge:hover {
          background: var(--ios-olive-fill, var(--ios-olive));
          color: white;
        }
        .recommendations-guidance-card {
          background: linear-gradient(135deg, rgba(75, 107, 50, 0.07) 0%, rgba(248, 250, 252, 0.98) 100%);
          border: 1px solid rgba(75, 107, 50, 0.22);
          border-radius: var(--radius-md, 12px);
          padding: 1.15rem 1.35rem;
          margin-bottom: 1.15rem;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1.25rem;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.02);
        }
        .guidance-card-left {
          display: flex;
          align-items: flex-start;
          gap: 1rem;
          flex: 1;
        }
        .guidance-icon-circle {
          width: 42px;
          height: 42px;
          border-radius: 50%;
          background: var(--c-bg-0, #ffffff);
          border: 1px solid rgba(75, 107, 50, 0.25);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
        }
        .guidance-text h4 {
          font-size: 0.98rem;
          font-weight: 700;
          color: var(--ios-text);
          margin: 0 0 0.25rem;
        }
        .guidance-text p {
          font-size: 0.84rem;
          color: var(--c-ink-3, #475569);
          margin: 0 0 0.35rem;
          line-height: 1.45;
        }
        .guidance-secondary-note {
          font-size: 0.81rem;
          color: var(--c-ink-4, #64748b);
          margin: 0;
          line-height: 1.45;
        }
        .guidance-inline-link {
          color: var(--ios-olive);
          font-weight: 700;
          text-decoration: underline;
          display: inline-flex;
          align-items: center;
          gap: 0.2rem;
        }
        .btn-guidance-lc {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          background: var(--ios-olive-fill, var(--ios-olive));
          color: #ffffff;
          padding: 0.65rem 1.15rem;
          border-radius: 999px;
          font-size: 0.82rem;
          font-weight: 700;
          text-decoration: none;
          white-space: nowrap;
          box-shadow: 0 2px 6px rgba(75, 107, 50, 0.2);
          transition: transform 0.2s, box-shadow 0.2s;
        }
        .btn-guidance-lc:hover {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(75, 107, 50, 0.3);
        }
        .rec-top-tag {
          background: rgba(75, 107, 50, 0.15);
          color: var(--ios-olive);
          font-size: 0.68rem;
          font-weight: 800;
          padding: 0.15rem 0.45rem;
          border-radius: 4px;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }
        .rec-cat-tag {
          background: rgba(0, 0, 0, 0.05);
          color: var(--c-ink-4, #64748b);
          font-size: 0.7rem;
          font-weight: 600;
          padding: 0.15rem 0.45rem;
          border-radius: 4px;
        }
        .recommendations-footer-cta {
          margin-top: 1.15rem;
          padding: 1.15rem 1.35rem;
          background: var(--ios-secondary, #f8fafc);
          border: 1px dashed rgba(75, 107, 50, 0.35);
          border-radius: var(--radius-md, 12px);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          flex-wrap: wrap;
        }
        .footer-cta-title {
          font-size: 0.92rem;
          font-weight: 700;
          color: var(--ios-text);
          display: block;
        }
        .footer-cta-sub {
          font-size: 0.8rem;
          color: var(--c-ink-4, #64748b);
          margin: 0.2rem 0 0;
        }

        .animate-spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        /* ── Responsive breakpoints ──
           >1200     desktop: content + 300px rail (base styles above)
           993-1200  small desktop: narrower rail
           <=992     tablet: single column, rail widgets in a 2-column grid below
           <=767     phone: compact hero, 3-up compact cards, compact match rows
           <=480     small phone; <=359 very narrow (2x2 stats, list-style cards) */
        @media (max-width: 1200px) {
          .dashboard-body {
            grid-template-columns: minmax(0, 1fr) 260px;
            gap: 1.5rem;
          }
        }

        @media (max-width: 992px) {
          .dashboard-wrapper {
            padding: 1.5rem 20px 2rem;
          }
          .dashboard-body {
            grid-template-columns: minmax(0, 1fr);
            gap: 2rem;
          }
          .dashboard-rail {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 1rem;
            align-items: start;
          }
          .category-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
          .category-card img {
            height: 120px;
          }
        }

        @media (max-width: 767px) {
          .dashboard-wrapper {
            padding: 0.85rem 14px 2rem;
          }
          .dashboard-main {
            gap: 1.75rem;
          }

          /* Profile hero: avatar + name + compact actions on one row */
          .welcome-hero {
            padding: 1.1rem 1rem;
            margin-bottom: 1rem;
            border-radius: 14px;
            gap: 0.9rem;
          }
          .welcome-profile-row {
            gap: 0.75rem;
          }
          .welcome-avatar {
            width: 56px;
            height: 56px;
            border-width: 2px;
          }
          .welcome-avatar svg {
            width: 28px;
            height: 28px;
          }
          .welcome-name {
            font-size: clamp(1.15rem, 5vw, 1.45rem);
          }
          .welcome-status {
            font-size: 0.8rem;
          }
          .welcome-actions {
            gap: 0.4rem;
            flex-shrink: 0;
            flex-wrap: nowrap;
          }
          .welcome-actions button {
            min-height: 40px;
            padding: 0.45rem 0.75rem !important;
            font-size: 0.8rem !important;
            gap: 0.4rem !important;
          }
          .welcome-action-btn-secondary {
            min-width: 40px;
          }

          /* Stats: four compact columns with dividers */
          .welcome-stat-row {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 0;
            padding-top: 0.85rem;
          }
          .welcome-stat {
            padding: 0 0.5rem;
            border-left: 1px solid rgba(255,255,255,0.18);
            min-width: 0;
          }
          .welcome-stat:first-child {
            border-left: none;
            padding-left: 0;
          }
          .welcome-stat-value {
            font-size: 1.45rem;
          }
          .welcome-stat-label {
            font-size: 0.66rem;
            letter-spacing: 0.02em;
            line-height: 1.25;
          }
          .card-illustration {
            display: none;
          }
          .recommendations-guidance-card {
            flex-direction: column;
            align-items: stretch;
            padding: 1rem;
            gap: 0.85rem;
          }
          .btn-guidance-lc {
            width: 100%;
            justify-content: center;
            min-height: 44px;
          }
          .recommendations-footer-cta {
            flex-direction: column;
            align-items: stretch;
            padding: 1rem;
          }
          .recommendations-footer-cta a {
            width: 100%;
            justify-content: center;
          }

          .section-header-plain {
            align-items: center;
            margin-bottom: 0.75rem;
          }
          .section-header-plain h2 {
            font-size: 1.1rem;
            margin: 0;
          }
          .section-header-plain p {
            display: none;
          }

          /* Your Next Step: thumbnail, title and ring stay on one row */
          .next-step-card {
            padding: 1rem;
            gap: 0.9rem;
          }
          .next-step-top {
            gap: 0.75rem;
            align-items: center;
          }
          .next-step-thumb {
            width: 120px;
          }
          /* ExamThumbnail sets its text sizes inline; scale them to the smaller card */
          .next-step-thumb > div > div {
            font-size: 0.72rem !important;
            padding: 16px 6px 0 !important;
          }
          .next-step-thumb > div > span {
            top: 4px !important;
            left: 4px !important;
            font-size: 0.5rem !important;
            padding: 0.1rem 0.4rem !important;
          }
          .next-step-top h3 {
            font-size: 1.05rem;
            overflow-wrap: anywhere;
          }
          .match-ring,
          .match-ring svg {
            width: 56px;
            height: 56px;
          }
          .match-ring-label strong {
            font-size: 0.82rem;
          }
          .next-step-subjects {
            gap: 0.4rem;
          }
          .next-step-subject {
            font-size: 0.8rem;
            min-height: 32px;
            box-sizing: border-box;
          }
          .next-step-cta {
            width: 100%;
            justify-content: center;
            min-height: 44px;
            box-sizing: border-box;
          }

          /* Content cards: three compact cards across */
          .category-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 0.6rem;
          }
          .category-card img {
            height: auto;
            aspect-ratio: 16 / 10;
          }
          .category-card-content {
            padding: 0.6rem 0.65rem 0.7rem;
          }
          .category-card-content h3 {
            font-size: 0.85rem;
            line-height: 1.25;
          }
          .category-card-content p {
            font-size: 0.74rem;
            margin-bottom: 0.35rem;
          }
          .nav-card-cta {
            margin-top: auto;
            min-height: 28px;
          }

          /* Top Exam Matches: rank, badge, title and score on one row */
          .recommendation-item {
            padding: 0.7rem 0.75rem;
            gap: 0.6rem;
            min-height: 56px;
          }
          .rec-rank {
            width: 28px;
            height: 28px;
            font-size: 0.8rem;
          }
          .rec-info h3 {
            font-size: 0.92rem !important;
            line-height: 1.3;
            overflow-wrap: anywhere;
          }
          .rec-meta {
            gap: 0.2rem 0.6rem;
            font-size: 0.72rem;
          }
          .rec-score-section {
            width: 76px;
          }

          .dashboard-rail {
            gap: 0.85rem;
          }
          .quick-action-btn {
            min-height: 64px;
            font-size: 0.78rem;
          }
        }

        @media (max-width: 600px) {
          .dashboard-rail {
            grid-template-columns: minmax(0, 1fr);
          }
        }

        @media (max-width: 480px) {
          .dashboard-wrapper {
            padding: 0.75rem 12px 1.5rem;
          }
          /* Recalculate becomes icon-only (accessible name via aria-label) */
          .welcome-action-label {
            display: none;
          }
          .rec-score-section {
            width: 64px;
          }
          .score-text {
            font-size: 0.7rem;
          }
        }

        @media (max-width: 400px) {
          .next-step-thumb {
            width: 96px;
          }
          /* No room for the level badge on the smallest thumbnail */
          .next-step-thumb > div > span {
            display: none;
          }
          .next-step-thumb > div > div {
            font-size: 0.66rem !important;
            padding: 0 5px !important;
          }
        }

        @media (max-width: 359px) {
          /* Stats: 2x2 once four columns get cramped */
          .welcome-stat-row {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            row-gap: 0.75rem;
          }
          .welcome-stat:nth-child(3) {
            border-left: none;
            padding-left: 0;
          }

          /* Content cards: one per row, image beside the text */
          .category-grid {
            grid-template-columns: minmax(0, 1fr);
            gap: 0.5rem;
          }
          .category-card {
            flex-direction: row;
          }
          .category-card img {
            width: 104px;
            height: auto;
            aspect-ratio: auto;
            min-height: 88px;
            flex-shrink: 0;
          }
          .category-card-content {
            justify-content: center;
          }

          /* Match score moves under the title instead of squeezing it */
          .recommendation-item {
            flex-wrap: wrap;
          }
          .rec-info {
            flex-basis: calc(100% - 120px);
          }
          .rec-score-section {
            order: 3;
            width: 100%;
            padding-left: 34px;
            box-sizing: border-box;
          }
          .quick-actions-grid {
            grid-template-columns: minmax(0, 1fr);
          }
          .quick-action-btn {
            flex-direction: row;
            align-items: center;
            min-height: 48px;
          }
        }

        /* ── Edit Profile dialog ──
           >=1024 desktop: centred ~520px dialog; 768-1023 tablet: ~660px, short fields share rows;
           <768 phone: full-screen sheet, single column, pinned stacked actions. */
        .epm-overlay {
          position: fixed;
          inset: 0;
          z-index: 9999;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          box-sizing: border-box;
          background: rgba(15, 23, 42, 0.6);
          -webkit-backdrop-filter: blur(8px);
          backdrop-filter: blur(8px);
          overscroll-behavior: contain;
        }
        .epm-dialog {
          display: flex;
          flex-direction: column;
          width: min(520px, calc(100vw - 24px));
          max-height: calc(100dvh - 24px);
          box-sizing: border-box;
          background: var(--c-bg-0, #ffffff);
          border-radius: var(--radius-lg, 16px);
          box-shadow: var(--shadow-3);
          overflow: hidden;
          outline: none;
          animation: epmIn 0.2s ease-out;
        }
        .epm-head {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          padding: 1.25rem 1.5rem;
          border-bottom: 1px solid var(--c-line-1, #f1f5f9);
        }
        .epm-title {
          margin: 0;
          min-width: 0;
          font-size: 1.25rem;
          font-weight: 800;
          color: var(--c-ink-1, #0f172a);
          overflow-wrap: anywhere;
        }
        .epm-close {
          flex-shrink: 0;
          width: 44px;
          height: 44px;
          margin: -8px -10px -8px 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: none;
          border: none;
          border-radius: 10px;
          font-size: 1.75rem;
          line-height: 1;
          font-weight: 700;
          color: var(--c-ink-4, #64748b);
          cursor: pointer;
        }
        .epm-close:hover { background: var(--c-bg-2, #f1f5f9); color: var(--c-ink-1, #0f172a); }
        .epm-form {
          display: flex;
          flex-direction: column;
          flex: 1 1 auto;
          min-height: 0;
        }
        .epm-body {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          padding: 1.5rem;
          display: flex;
          flex-direction: column;
          gap: 1.25rem;
        }
        .epm-foot {
          flex: 0 0 auto;
          display: flex;
          gap: 1rem;
          padding: 1rem 1.5rem;
          border-top: 1px solid var(--c-line-1, #f1f5f9);
          background: var(--c-bg-0, #ffffff);
        }
        .epm-foot button {
          flex: 1;
          min-width: 0;
          padding: 0.75rem !important;
          font-size: 0.95rem !important;
        }
        .epm-cancel { border-color: var(--c-line-3, #cbd5e1) !important; color: var(--c-ink-1, #0f172a) !important; }
        .epm-notice {
          background: var(--c-bg-1, #f8fafc);
          border: 1px solid var(--c-line-2, #e2e8f0);
          border-radius: var(--radius-md);
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }
        .epm-notice-text { display: flex; gap: 0.5rem; align-items: flex-start; }
        .epm-notice-text p { margin: 0; font-size: 0.85rem; color: var(--c-ink-3, #475569); line-height: 1.5; }
        .epm-recalc { width: 100%; }
        .epm-avatar-row {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 1rem 1.25rem;
          background: var(--c-bg-1, #f8fafc);
          padding: 1rem;
          border-radius: var(--radius-md);
          border: 1px solid var(--c-line-2, #e2e8f0);
        }
        .epm-avatar {
          width: 64px;
          height: 64px;
          flex: none;
          border-radius: 50%;
          background: #cbd5e1;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 2px solid var(--ios-olive);
        }
        .epm-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .epm-avatar-actions {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 0.35rem;
          min-width: 0;
          flex: 1 1 180px;
        }
        .epm-hint { font-size: 0.75rem; color: var(--c-ink-4, #64748b); line-height: 1.4; }
        .epm-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 1.25rem;
        }
        .epm-field {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
          min-width: 0;
          text-align: left;
        }
        .epm-label {
          font-size: 0.75rem;
          font-weight: 800;
          color: var(--c-ink-3, #475569);
          text-transform: uppercase;
          line-height: 1.3;
        }
        .epm-input {
          width: 100%;
          min-width: 0;
          box-sizing: border-box;
          border: 1px solid var(--c-line-2, #e2e8f0);
          border-radius: var(--radius-sm);
          padding: 0.6rem 0.75rem;
          font-size: 0.9rem;
          background: var(--c-bg-0, #ffffff);
        }
        .epm-dialog button:focus-visible,
        .epm-dialog input:focus-visible,
        .epm-dialog select:focus-visible {
          outline: 2px solid var(--ios-olive);
          outline-offset: 2px;
        }
        @keyframes epmIn {
          from { opacity: 0; transform: translateY(10px) scale(0.985); }
          to { opacity: 1; transform: none; }
        }
        @keyframes epmUp {
          from { transform: translateY(24px); opacity: 0; }
          to { transform: none; opacity: 1; }
        }

        @media (min-width: 768px) and (max-width: 1023px) {
          .epm-dialog { width: min(660px, calc(100vw - 48px)); }
          .epm-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .epm-full { grid-column: 1 / -1; }
          .epm-input { min-height: 44px; }
        }
        @media (max-width: 767px) {
          .epm-overlay { padding: 0; align-items: stretch; }
          .epm-dialog {
            width: 100%;
            max-height: none;
            height: 100dvh;
            border-radius: 0;
            animation: epmUp 0.24s ease-out;
          }
          .epm-head { padding: calc(0.85rem + env(safe-area-inset-top, 0px)) 1rem 0.85rem; }
          .epm-body { padding: 1rem; gap: 1rem; }
          .epm-grid { gap: 1rem; }
          .epm-input { min-height: 48px; font-size: 1rem; } /* 16px: iOS won't zoom on focus */
          .epm-label { font-size: 0.78rem; }
          .epm-foot {
            flex-direction: column;
            gap: 0.6rem;
            padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom, 0px));
            box-shadow: 0 -6px 16px rgba(15, 23, 42, 0.06);
          }
          .epm-foot button { flex: 0 0 auto; width: 100%; min-height: 48px; font-size: 1rem !important; }
          .epm-recalc, .epm-upload { min-height: 44px; }
          .epm-hint { font-size: 0.8rem; }
        }
        @media (prefers-reduced-motion: reduce) {
          .epm-dialog { animation: none; }
        }
      `}} />
    </div>
  );
};

export default Dashboard;

import './jobBoardPhone.css';
import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  Briefcase, ExternalLink, RefreshCw, Search, AlertCircle, Clock,
  MapPin, X, Sliders, Award, ChevronDown, ChevronUp, Sparkles, BookOpen,
  Building2, ShieldCheck, ArrowLeft, Tag, Zap, Landmark
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { getEffectiveTier } from '../lib/subscriptionAccess';
import ExamContentPreview from './ExamContentPreview';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CAREER_TRACK_META, CAREER_TRACK_ORDER, hexToRgba } from '../lib/careerTrack';
import { scoreJobsForProfile, isPersonalizationActive } from '../lib/jobMatcher';
import { useTheme } from '../context/ThemeContext';
import PrivateSectorOpportunities from '../pages/PrivateSectorOpportunities';
import PrivateSectorHome from '../pages/PrivateSectorHome';
import PrivateSectorProfile from '../pages/PrivateSectorProfile';
import { useBanner, bannerImageStyle } from '../lib/bannerStore';

const RESULTS_PER_PAGE = 10;

const VETERAN_KEYWORDS_RE = /\b(ex-?servicemen|esm|agniveer|veteran|ex-?capf|armed forces|defence quota|army|navy|air force)\b/i;
const getVeteranReason = (job) => {
  if (!job) return null;
  const hay = `${job.title || ''} ${job.notes || ''} ${job.aiDescription || ''} ${(job.tags || []).join(' ')}`;
  if (job.careerTrack === 'DEFENCE') return 'Defence recruitment — direct alignment for Ex-Servicemen, ex-CAPF & Agniveers.';
  if (job.careerTrack === 'POLICE_CAPF') return 'Police & CAPF recruitment — eligible for ESM / ex-CAPF horizontal quota & age relaxation.';
  if (VETERAN_KEYWORDS_RE.test(hay)) return 'Notification explicitly mentions Ex-Servicemen / Veteran / Agniveer / CAPF eligibility.';
  return null;
};
const isVeteranFriendly = (job) => Boolean(getVeteranReason(job));

const CategoryTag = ({ track, style }) => {
  const { isDark } = useTheme();
  const meta = CAREER_TRACK_META[track];
  if (!meta) return null;
  const hue = isDark ? meta.hueDark : meta.hue;
  return (
    <span
      className="category-tag"
      style={{ background: hexToRgba(hue, isDark ? 0.16 : 0.08), color: hue, borderColor: hexToRgba(hue, isDark ? 0.35 : 0.2), ...style }}
    >
      {meta.label}
    </span>
  );
};

const FilterSection = ({ title, children, defaultOpen = false, disabled = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`jobs-filter-section ${disabled ? 'disabled' : ''}`}>
      <button
        type="button"
        className="jobs-filter-section-header"
        onClick={() => !disabled && setOpen((o) => !o)}
      >
        <span>{title}</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && <div className="jobs-filter-section-body">{children}</div>}
    </div>
  );
};

function getCleanBody(job) {
  const b = job?.body;
  if (typeof b === 'string' && b.trim().length > 0 && b.trim().length < 80 && !b.includes('\n') && !b.toLowerCase().includes('name of post')) {
    return b.trim();
  }
  const title = job?.title || '';
  const firstWord = title.split(/[\s\-_/]/)[0];
  return (firstWord && firstWord.length > 1) ? firstWord : 'Government Department';
}

const JobCard = ({ job, idx, isActive, onSelect, onDismiss, getAvatarColor, calculateDaysAgo }) => {
  const isClosed = job.isExpired || (job.lastDate && new Date(job.lastDate).getTime() < Date.now());
  const dateSource = job.publishedOn || job.created_at;
  const deadlineLabel = isClosed ? 'Closed' : (dateSource ? calculateDaysAgo(dateSource) : 'Open');
  const isV2 = job._source === 'jobs_v2';
  const displayTags = isV2 && Array.isArray(job.tags) ? job.tags.slice(0, 4) : [];
  const extraTagCount = isV2 && Array.isArray(job.tags) ? Math.max(0, job.tags.length - 4) : 0;
  const cleanBody = getCleanBody(job);
  return (
    <div className={`job-card ${isActive ? 'active' : ''}`} onClick={onSelect}>
      <div className="job-card-logo" style={{ backgroundColor: getAvatarColor(cleanBody) }}>
        {cleanBody ? cleanBody.substring(0, 2).toUpperCase() : 'JO'}
      </div>
      <div className="job-card-body">
        <div className="job-card-top-row">
          <h4 className="job-card-title">{job.title}</h4>
          <button type="button" className="job-card-dismiss" onClick={(e) => { e.stopPropagation(); onDismiss(); }} aria-label={`Dismiss ${job.title}`}>
            <X size={14} />
          </button>
        </div>
        <p className="job-card-company">{cleanBody}</p>

        <div className="job-card-tags">
          {job.careerTrack && <CategoryTag track={job.careerTrack} />}
          {isVeteranFriendly(job) && (
            <span className="job-veteran-badge"><ShieldCheck size={11} /> Veteran Friendly</span>
          )}
          {isV2 && <span className="job-v2-badge"><Zap size={10} /> Enhanced</span>}
          {job._matchScore > 0 && (
            <span className="job-match-score-badge">
              <Sparkles size={10} /> {job._matchScore}% match
            </span>
          )}
          {!isV2 && !job._matchScore && idx % 3 === 0 && (
            <span className="job-card-insight-badge"><Award size={11} /> Actively reviewing</span>
          )}
        </div>

        {/* Personalization match reasons — shown when profile-based scoring active */}
        {Array.isArray(job._matchReasons) && job._matchReasons.length > 0 && (
          <div className="job-match-reasons">
            {job._matchReasons.slice(0, 2).map((reason, i) => (
              <span key={i} className="job-match-reason-chip">{reason}</span>
            ))}
          </div>
        )}

        {/* V2-only: hashtag chips */}
        {displayTags.length > 0 && (
          <div className="job-card-hashtags">
            {displayTags.map(tag => (
              <span key={tag} className="job-hashtag">#{tag}</span>
            ))}
            {extraTagCount > 0 && <span className="job-hashtag job-hashtag-more">+{extraTagCount}</span>}
          </div>
        )}

        <div className="job-card-footer">
          <span className="job-card-deadline"><Clock size={12} /> {deadlineLabel}</span>
          <div className="job-card-actions">
            <button type="button" className="btn-secondary job-card-view-btn" onClick={(e) => { e.stopPropagation(); onSelect(); }}>
              View Details
            </button>
            {job.url ? (
              <a
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary job-card-apply-btn"
                onClick={(e) => e.stopPropagation()}
              >
                Apply <ExternalLink size={12} />
              </a>
            ) : (
              <button
                type="button"
                className="btn-primary job-card-apply-btn"
                onClick={(e) => { e.stopPropagation(); alert('Application successfully submitted!'); }}
              >
                Easy Apply
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const JobDetailPanel = ({
  job, profileData, detailTab, setDetailTab, examAccordionOpen, setExamAccordionOpen,
  fitPanel, setFitPanel,
  getAvatarColor, calculateDaysAgo, navigate, onBack
}) => {
  if (!job) {
    return (
      <aside className="job-detail-panel">
        <div className="job-detail-empty">
          <Briefcase size={40} />
          <h3>No Job Selected</h3>
          <p>Select any vacancy card from the list to review comprehensive job details.</p>
        </div>
      </aside>
    );
  }

  const veteranReason = getVeteranReason(job);
  const veteranFriendly = Boolean(veteranReason);
  const hasStandardDetails = !!job.standard_details;
  const isV2 = job._source === 'jobs_v2';
  const v2Tags = isV2 && Array.isArray(job.tags) ? job.tags : [];

  const cleanBody = getCleanBody(job);

  return (
    <aside className="job-detail-panel" id="job-detail-panel">
      {onBack && (
        <button type="button" className="job-detail-back" onClick={onBack}>
          <ArrowLeft size={18} /> Back to jobs
        </button>
      )}
      <div className="job-detail-header">
        <div className="job-detail-logo" style={{ backgroundColor: getAvatarColor(cleanBody) }}>
          {cleanBody ? cleanBody.substring(0, 2).toUpperCase() : 'JO'}
        </div>
        <div className="job-detail-heading">
          <h2>{job.title}</h2>
          <p className="job-detail-subline">
            {cleanBody}{(job.publishedOn || job.created_at) ? ` • ${calculateDaysAgo(job.publishedOn || job.created_at)}` : ''}
          </p>
          <div className="job-detail-tags">
            {job.careerTrack && <CategoryTag track={job.careerTrack} />}
            {veteranFriendly && <span className="job-veteran-badge"><ShieldCheck size={11} /> Veteran Friendly</span>}
            {isV2 && <span className="job-v2-badge"><Zap size={10} /> Enhanced</span>}
          </div>
          {job.examId && (
            <button
              type="button"
              onClick={() => setExamAccordionOpen((open) => !open)}
              className="job-detail-exam-toggle"
            >
              <BookOpen size={13} /> Associated exam: {job.examName || 'View syllabus'}
              {examAccordionOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
          {examAccordionOpen && job.examId && (
            <ExamContentPreview
              examId={job.examId}
              examName={job.examName}
              tier={getEffectiveTier(profileData?.subscription_tier, profileData?.subscription_expires_at)}
              freeQuizUsed={!!profileData?.free_quiz_used}
            />
          )}
        </div>
      </div>

      {/* V2-only: tags section */}
      {isV2 && v2Tags.length > 0 && (
        <div className="job-detail-v2-tags">
          <span className="job-detail-v2-tags-label"><Tag size={12} /> Tags</span>
          <div className="job-detail-hashtags">
            {v2Tags.map(tag => (
              <span key={tag} className="job-hashtag"># {tag}</span>
            ))}
          </div>
        </div>
      )}

      <div className="job-detail-actions">
        {job.url ? (
          <a href={job.url} target="_blank" rel="noopener noreferrer" className="btn-primary job-detail-apply-btn">
            Apply <ExternalLink size={14} />
          </a>
        ) : (
          <button type="button" className="btn-primary job-detail-apply-btn" onClick={() => alert('Application successfully submitted!')}>
            Easy Apply
          </button>
        )}
      </div>

      {veteranFriendly && (
        <div className="job-veteran-highlight">
          <ShieldCheck size={20} />
          <div>
            <h4>Veteran Friendly Opportunity</h4>
            <p>
              <strong>Why:</strong> {veteranReason}{' '}
              Ex-servicemen, ex-CAPF personnel, and transitioning Agniveers are encouraged to apply — your discipline, leadership and service experience are relevant to this recruitment.
            </p>
          </div>
        </div>
      )}

      <div className="job-match-block">
        {profileData ? (
          <>
            <h4>Determine your fit and how to stand out</h4>
            <div className="job-match-chips">
              <button
                type="button"
                className={`job-match-chip ${fitPanel === 'match' ? 'active' : ''}`}
                onClick={() => setFitPanel((p) => (p === 'match' ? null : 'match'))}
              >
                <Sparkles size={14} /> Show match details
              </button>
              <button
                type="button"
                className="job-match-chip"
                onClick={() => navigate('/cv', { state: { targetJob: { title: job.title, body: cleanBody } } })}
              >
                <Sliders size={14} /> Tailor my resume
              </button>
              <button
                type="button"
                className={`job-match-chip ${fitPanel === 'standout' ? 'active' : ''}`}
                onClick={() => setFitPanel((p) => (p === 'standout' ? null : 'standout'))}
              >
                <Award size={14} /> Help me stand out
              </button>
            </div>
            {fitPanel === 'match' && (
              <div style={{ marginTop: '0.75rem', padding: '0.75rem 0.9rem', background: 'var(--c-bg-1, #f8fafc)', borderRadius: '8px', fontSize: '0.82rem', border: '1px solid var(--c-line-2, #e2e8f0)' }}>
                <strong>Match Breakdown ({job._matchScore ? `${job._matchScore}%` : 'Profile Fit'}):</strong>
                <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem', lineHeight: 1.55 }}>
                  {(job._matchReasons && job._matchReasons.length > 0)
                    ? job._matchReasons.map((r, i) => <li key={i}>{r}</li>)
                    : <li>Aligned with your qualification ({profileData.highest_qualification || 'Verified'}) and career preferences.</li>}
                </ul>
              </div>
            )}
            {fitPanel === 'standout' && (
              <div style={{ marginTop: '0.75rem', padding: '0.75rem 0.9rem', background: 'var(--c-bg-1, #f8fafc)', borderRadius: '8px', fontSize: '0.82rem', border: '1px solid var(--c-line-2, #e2e8f0)' }}>
                <strong>How to Stand Out for {cleanBody}:</strong>
                <ul style={{ margin: '0.4rem 0 0.5rem', paddingLeft: '1.1rem', lineHeight: 1.55 }}>
                  <li>Keep your Discharge Book / Service Certificate &amp; ESM/CAPF quota documents ready.</li>
                  <li>Highlight leadership, discipline, and trade-specific skills in your ATS CV.</li>
                  <li>Review syllabus &amp; previous papers in the Learning Center before applying.</li>
                </ul>
                <button type="button" className="job-match-chip" onClick={() => navigate('/learning-center')}>
                  <BookOpen size={13} /> Open Learning Center
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <h4>Find out if you are a match</h4>
            <div className="job-match-chips">
              <button type="button" className="job-match-chip" onClick={() => navigate('/profiling')}><Sparkles size={14} /> Go to Profiling Engine</button>
            </div>
          </>
        )}
      </div>

      <div className="job-detail-tabs">
        <button className={detailTab === 'overview' ? 'active' : ''} onClick={() => setDetailTab('overview')}>Overview</button>
        <button className={detailTab === 'eligibility' ? 'active' : ''} onClick={() => setDetailTab('eligibility')}>Eligibility</button>
        <button className={detailTab === 'selection' ? 'active' : ''} onClick={() => setDetailTab('selection')}>Selection Process</button>
        <button className={detailTab === 'dates' ? 'active' : ''} onClick={() => setDetailTab('dates')}>Important Dates</button>
      </div>

      <div className="job-detail-tab-body">
        {detailTab === 'overview' && (
          <div className="job-detail-section">
            <h3>About the role</h3>
            {/* V2: AI description rendered as markdown */}
            {isV2 && job.aiDescription ? (
              <div className="job-detail-ai-desc">
                <div className="markdown-body">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{job.aiDescription}</ReactMarkdown>
                </div>
              </div>
            ) : (
              <>
                <p className="job-detail-notes">
                  {job.notes || 'No additional overview was provided for this listing.'}
                </p>
                {!hasStandardDetails && job.detailed_markdown && (
                  <div className="markdown-body">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{job.detailed_markdown}</ReactMarkdown>
                  </div>
                )}
              </>
            )}
            <div className="job-fact-grid">
              {job.id && <div className="job-fact"><span>Requisition ID</span><strong>{job.id}</strong></div>}
              {job.standard_details?.exam_centers && <div className="job-fact"><span>Location</span><strong>{job.standard_details.exam_centers}</strong></div>}
              {job.vacancies != null && <div className="job-fact"><span>Vacancies</span><strong>{job.vacancies}</strong></div>}
              {job.ageRange && <div className="job-fact"><span>Age Range</span><strong>{job.ageRange}</strong></div>}
              {job.lastDate && <div className="job-fact"><span>Last Date</span><strong>{new Date(job.lastDate).toLocaleDateString('en-IN')}</strong></div>}
            </div>
          </div>
        )}

        {detailTab === 'eligibility' && (
          <div className="job-detail-section">
            <h3>Eligibility &amp; Documents</h3>
            {Array.isArray(job.standard_details?.documents_needed) && job.standard_details.documents_needed.length > 0 ? (
              <ul className="job-detail-list">
                {job.standard_details.documents_needed.map((doc, i) => <li key={i}>{doc}</li>)}
              </ul>
            ) : (
              <div className="job-fact-grid">
                <div className="job-fact"><span>Conducting Body</span><strong>{cleanBody}</strong></div>
                {job.ageRange && <div className="job-fact"><span>Age Limit</span><strong>{job.ageRange}</strong></div>}
                {job.vacancies != null && <div className="job-fact"><span>Vacancies</span><strong>{job.vacancies}</strong></div>}
                <div className="job-fact"><span>Documents</span><strong>ID Proof, Educational Certificates, ESM / Service Certificate (if applicable)</strong></div>
              </div>
            )}
          </div>
        )}

        {detailTab === 'selection' && (
          <div className="job-detail-section">
            <h3>Selection Process</h3>
            {job.examId ? (
              <ExamContentPreview
                examId={job.examId}
                examName={job.examName}
                tier={getEffectiveTier(profileData?.subscription_tier, profileData?.subscription_expires_at)}
                freeQuizUsed={!!profileData?.free_quiz_used}
              />
            ) : (
              <div className="job-detail-notes">
                <p>Selection typically includes Written Examination / CBT, Skill or Physical Test (where applicable), and Document Verification as per {cleanBody} notification guidelines.</p>
                {job.url && (
                  <p style={{ marginTop: '0.5rem' }}>
                    <a href={job.url} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700, color: 'var(--ios-olive)' }}>
                      View Official Notification Details ↗
                    </a>
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {detailTab === 'dates' && (
          <div className="job-detail-section">
            <h3>Important Dates</h3>
            <div className="job-fact-grid">
              <div className="job-fact"><span>Exam Dates</span><strong>{job.standard_details?.exam_dates || 'Not specified'}</strong></div>
              <div className="job-fact"><span>Last Date to Apply</span><strong>{job.standard_details?.last_date_for_application || 'Not specified'}</strong></div>
              <div className="job-fact"><span>Exam Fees</span><strong>{job.standard_details?.exam_fees || 'Not specified'}</strong></div>
              {job.lastDate && <div className="job-fact"><span>Deadline (recorded)</span><strong>{new Date(job.lastDate).toLocaleDateString('en-IN')}</strong></div>}
            </div>
          </div>
        )}
      </div>

      <div className="job-detail-company">
        <h3>About the organization</h3>
        <div className="job-detail-company-header">
          <div className="job-detail-company-logo" style={{ backgroundColor: getAvatarColor(cleanBody) }}>
            {cleanBody ? cleanBody.substring(0, 2).toUpperCase() : 'JO'}
          </div>
          <div>
            <h4>{cleanBody}</h4>
            {job.careerTrack && <p>{CAREER_TRACK_META[job.careerTrack]?.label}</p>}
          </div>
        </div>
        <p className="job-detail-company-notes">
          {job.notes || `Recruitment listing sourced and tracked by VeerNXT for ${cleanBody}.`}
        </p>
      </div>
    </aside>
  );
};

const JobBoard = () => {
  // CMS-managed hero banner (admin > Banners); falls back to the built-in image/text.
  const heroBanner = useBanner('jobs.hero');
  const navigate = useNavigate();
  const [jobSource, setJobSource] = useState('v2'); // 'legacy' | 'v2' | 'private'
  const [psView, setPsView] = useState('home'); // Private Sector tab: 'home' | 'opportunities' | 'profile'
  const [jobs, setJobs] = useState([]);
  const [jobsV2, setJobsV2] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingV2, setLoadingV2] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [bodySearch, setBodySearch] = useState('');
  const [errorLegacy, setErrorLegacy] = useState(null);
  const [errorV2, setErrorV2] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedJob, setSelectedJob] = useState(null);
  const [profileData, setProfileData] = useState(null);
  const [dismissedJobIds, setDismissedJobIds] = useState([]);
  const [examAccordionOpen, setExamAccordionOpen] = useState(false);
  const [detailTab, setDetailTab] = useState('overview');
  const [fitPanel, setFitPanel] = useState(null);
  const [stateFilter, setStateFilter] = useState('ALL');
  const [resultTab, setResultTab] = useState('recommended');
  const [sortBy, setSortBy] = useState('relevance');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const filterToggleRef = useRef(null);
  const filterSheetRef = useRef(null);

  const fetchJobs = async () => {
    setLoading(true);
    setErrorLegacy(null);
    try {
      const response = await axios.get('/api/jobs');
      if (response.data.ok) {
        const sortedJobs = (response.data.jobs || []).sort((a, b) => {
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        });
        setJobs(sortedJobs);
        if (jobSource === 'legacy' && sortedJobs.length > 0) setSelectedJob(sortedJobs[0]);
      }
    } catch (err) {
      console.error('Failed to fetch jobs:', err);
      setErrorLegacy('Could not load legacy jobs. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const fetchJobsV2 = async () => {
    setLoadingV2(true);
    setErrorV2(null);
    try {
      const response = await axios.get('/api/jobs-v2');
      if (response.data.ok) {
        const sorted = (response.data.jobs || []).sort((a, b) => {
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        });
        setJobsV2(sorted);
        if (jobSource === 'v2' && sorted.length > 0) setSelectedJob(sorted[0]);
      }
    } catch (err) {
      console.error('Failed to fetch jobs_v2:', err);
      // Graceful fallback: don't leave user with a broken empty jobs screen if legacy jobs exist
      setErrorV2('Could not load enriched jobs. Please try again.');
    } finally {
      setLoadingV2(false);
    }
  };

  // Active job list / loading / error depending on source tab (fallback to legacy if v2 fails)
  const activeJobs = jobSource === 'v2' ? (jobsV2.length > 0 ? jobsV2 : jobs) : jobs;
  const isLoading = jobSource === 'v2' ? (loadingV2 && jobs.length === 0) : loading;
  const activeError = jobSource === 'v2' ? (jobs.length > 0 ? null : errorV2) : errorLegacy;
  const activeRefetch = jobSource === 'v2' ? fetchJobsV2 : fetchJobs;

  useEffect(() => {
    fetchJobs();
    fetchJobsV2();

    // Fetch profile dynamically from Supabase
    const fetchProfile = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session && session.user.id !== '00000000-0000-0000-0000-000000000000') {
          const { data } = await supabase
            .from('user_profiles')
            .select('*')
            .eq('id', session.user.id)
            .single();
          if (data) {
            setProfileData(data);
          }
        }
      } catch (e) {
        console.warn("Could not load user profile for job board details");
      }
    };
    fetchProfile();
  }, []);
  // Reset page + selected job when switching source tabs
  useEffect(() => {
    setCurrentPage(1);
    setSelectedJob(null);
    setSearch('');
    setCategoryFilter('ALL');
    setBodySearch('');
    const list = jobSource === 'v2' ? jobsV2 : jobs;
    if (list.length > 0) setSelectedJob(list[0]);
  }, [jobSource]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setCurrentPage(1); }, [search, categoryFilter, bodySearch, resultTab, sortBy]);

  useEffect(() => {
    setExamAccordionOpen(false);
    setDetailTab('overview');
  }, [selectedJob?.id]);

  // Filter sheet (phones / tablets): Escape closes it and returns focus to the
  // Filters button, focus moves into the sheet when it opens, and the page behind
  // it doesn't scroll. Everything is undone when it closes or the page unmounts,
  // so the page is never left locked.
  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('jobs-sheet-open');
    filterSheetRef.current?.querySelector('button, input')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        filterToggleRef.current?.focus();
      }
    };
    const mq = window.matchMedia('(min-width: 993px)');
    const onChange = () => { if (mq.matches) setSidebarOpen(false); };
    document.addEventListener('keydown', onKey);
    mq.addEventListener?.('change', onChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove('jobs-sheet-open');
      document.removeEventListener('keydown', onKey);
      mq.removeEventListener?.('change', onChange);
    };
  }, [sidebarOpen]);

  // While a job's details fill the screen, lift the floating assistant clear of the Apply bar.
  useEffect(() => {
    document.body.classList.toggle('jobs-detail-open', mobileDetailOpen);
    return () => document.body.classList.remove('jobs-detail-open');
  }, [mobileDetailOpen]);

  const dismissJob = (jobId) => {
    setDismissedJobIds(prev => [...prev, jobId]);
  };

  const calculateDaysAgo = (publishedOn) => {
    if (!publishedOn) return 'Recent';
    const now = new Date();
    const date = new Date(publishedOn);
    const diffMs = date - now; // positive = future, negative = past
    const diffDays = Math.ceil(Math.abs(diffMs) / (1000 * 60 * 60 * 24));

    // Future date = application deadline
    if (diffMs > 0) {
      if (diffDays <= 1) return 'Closes today';
      if (diffDays <= 7) return `Closes in ${diffDays} days`;
      const weeks = Math.ceil(diffDays / 7);
      return weeks === 1 ? 'Closes in 1 week' : `Closes in ${weeks} weeks`;
    }

    // Past date = when it was posted
    if (diffDays <= 1) return 'Today';
    if (diffDays < 30) return `${diffDays} days ago`;
    const months = Math.floor(diffDays / 30);
    return months === 1 ? '1 month ago' : `${months} months ago`;
  };

  const getAvatarColor = (name) => {
    if (!name) return '#1F3A2E';
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colors = [
      '#1F3A2E', '#2b5c43', '#0a66c2', '#b24020', '#6f7e58',
      '#3f3f46', '#0369a1', '#b45309', '#0d9488', '#4f46e5'
    ];
    return colors[Math.abs(hash) % colors.length];
  };

  const searchMatchedJobs = activeJobs.filter(job => {
    if (!job) return false;
    const jobId = job.id || job._id || job.title || 'unknown';
    const q = search.trim().toLowerCase();
    const matchesSearch = !q ||
      job.title?.toLowerCase().includes(q) ||
      job.body?.toLowerCase().includes(q);
    const matchesState = stateFilter === 'ALL' ||
      `${job.title || ''} ${job.body || ''} ${job.aiDescription || ''} ${job.notes || ''}`.toLowerCase().includes(stateFilter.toLowerCase());
    return !dismissedJobIds.includes(jobId) && matchesSearch && matchesState;
  });

  // Category counts reflect the active search but not the active category
  // pill itself, so switching categories doesn't make the other counts vanish.
  const categoryCounts = searchMatchedJobs.reduce((acc, job) => {
    const track = job.careerTrack || 'STATE_GOVT';
    acc[track] = (acc[track] || 0) + 1;
    return acc;
  }, {});

  const filteredJobs = searchMatchedJobs.filter(job =>
    categoryFilter === 'ALL' || (job.careerTrack || 'STATE_GOVT') === categoryFilter
  );

  const visibleJobs = filteredJobs.filter(job =>
    !bodySearch.trim() || (job.body || '').toLowerCase().includes(bodySearch.trim().toLowerCase())
  );

  // Dynamic profile-based job scoring — replaces the hardcoded keyword filter.
  // Uses the candidate's trade, qualifications, domicile and preferences to score every job.
  const profileMatchedList = React.useMemo(() => {
    if (!profileData) {
      // No profile loaded yet — return by recency
      return [...visibleJobs];
    }
    const scored = scoreJobsForProfile(visibleJobs, profileData);
    return scored;
  }, [visibleJobs, profileData]);

  const personalizationActive = isPersonalizationActive(profileMatchedList);

  const closingSoonJobs = visibleJobs.filter(job => /^Closes/.test(calculateDaysAgo(job.publishedOn)));
  const veteranFriendlyJobs = visibleJobs.filter(isVeteranFriendly);
  const veteranFriendlyEmployerCount = new Set(veteranFriendlyJobs.map(j => j.body)).size;

  const resultTabJobs =
    resultTab === 'recommended' ? profileMatchedList :
    resultTab === 'closing' ? closingSoonJobs :
    resultTab === 'veteran' ? veteranFriendlyJobs :
    visibleJobs;

  const sortedResultJobs = [...resultTabJobs].sort((a, b) => {
    if (sortBy === 'newest') {
      const da = new Date(a.publishedOn || a.created_at || 0).getTime();
      const db = new Date(b.publishedOn || b.created_at || 0).getTime();
      return db - da;
    }
    if (sortBy === 'closing') {
      const da = a.publishedOn ? new Date(a.publishedOn).getTime() : Infinity;
      const db = b.publishedOn ? new Date(b.publishedOn).getTime() : Infinity;
      return da - db;
    }
    // relevance = keep score order when personalization is active (Recommended tab),
    // otherwise keep incoming order (already newest-scraped-first)
    if (sortBy === 'relevance' && resultTab === 'recommended' && personalizationActive) {
      return (b._matchScore || 0) - (a._matchScore || 0);
    }
    return 0;
  });

  const totalPages = Math.ceil(sortedResultJobs.length / RESULTS_PER_PAGE) || 1;
  const pageStartIndex = (currentPage - 1) * RESULTS_PER_PAGE;
  const paginatedResultJobs = sortedResultJobs.slice(pageStartIndex, pageStartIndex + RESULTS_PER_PAGE);

  const clearFilters = () => {
    setSearch('');
    setStateFilter('ALL');
    setCategoryFilter('ALL');
    setBodySearch('');
  };

  const activeFilterCount = (categoryFilter !== 'ALL' ? 1 : 0) + (stateFilter !== 'ALL' ? 1 : 0) + (bodySearch.trim() ? 1 : 0);

  const selectJob = (job) => {
    setSelectedJob(job);
    setFitPanel(null);
    if (window.matchMedia('(max-width: 992px)').matches) {
      setMobileDetailOpen(true);
      window.scrollTo({ top: 0 });
    } else {
      document.getElementById('job-detail-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  return (
    <div className={`jobs-page ${mobileDetailOpen ? 'mobile-job-detail-open' : ''} ${jobSource === 'private' ? 'jobs-src-private' : ''}`}>
      <section className="jobs-hero" style={bannerImageStyle(heroBanner, '--jobs-hero-img')}>
        <div className="jobs-hero-content">
          <span className="jobs-hero-eyebrow">{heroBanner.eyebrow}</span>
          <h1 className="jobs-hero-title">{heroBanner.title}</h1>
          <p className="jobs-hero-subtitle">{heroBanner.description}</p>

          <div className="jobs-search-panel">
            <div className="jobs-search-field">
              <Search size={16} className="jobs-search-icon" />
              <input
                type="text"
                placeholder="Search by role, department or exam..."
                value={search}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearch(val);
                  if (val.trim()) setResultTab('all');
                }}
              />
            </div>
            <div className="jobs-search-static" style={{ padding: 0 }}>
              <MapPin size={14} style={{ marginLeft: '0.75rem', flexShrink: 0 }} />
              <select
                aria-label="Filter by state"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                style={{ border: 'none', background: 'transparent', padding: '0.65rem 0.75rem 0.65rem 0.35rem', fontSize: '0.88rem', fontWeight: 600, color: 'inherit', outline: 'none', cursor: 'pointer', width: '100%' }}
              >
                <option value="ALL">All India</option>
                {['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal'].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
            <div className="jobs-search-static">All Types</div>
            <button
              type="button"
              className="btn-primary jobs-search-btn"
              onClick={() => {
                if (search.trim()) setResultTab('all');
                document.getElementById('jobs-results-anchor')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              Search Jobs
            </button>
          </div>
        </div>
      </section>

      {/* ── Source Tabs ── */}
      <div className="jobs-source-tabs">
        <button
          className={`jobs-source-tab ${jobSource === 'v2' ? 'active' : ''}`}
          onClick={() => setJobSource('v2')}
        >
          <Zap size={14} />
          New Jobs
          {loadingV2 ? <span className="jobs-source-count">…</span> : <span className="jobs-source-count">{jobsV2.length}</span>}
        </button>
        <button
          className={`jobs-source-tab ${jobSource === 'legacy' ? 'active' : ''}`}
          onClick={() => setJobSource('legacy')}
        >
          <Briefcase size={14} />
          Legacy Jobs
          {loading ? <span className="jobs-source-count">…</span> : <span className="jobs-source-count">{jobs.length}</span>}
        </button>
        <button
          className={`jobs-source-tab ${jobSource === 'private' ? 'active' : ''}`}
          onClick={() => setJobSource('private')}
        >
          <Landmark size={14} />
          Private Sector
        </button>
      </div>

      {jobSource === 'private' && (
        <div className="jobs-private-embed">
          {psView === 'home' && (
            <PrivateSectorHome embedded onViewOpportunities={() => setPsView('opportunities')} onEditProfile={() => setPsView('profile')} />
          )}
          {psView !== 'home' && (
            <button type="button" className="jobs-private-back" onClick={() => setPsView('home')}>
              <ArrowLeft size={15} /> Back to Private Sector
            </button>
          )}
          {psView === 'opportunities' && <PrivateSectorOpportunities onEditProfile={() => setPsView('profile')} />}
          {psView === 'profile' && <PrivateSectorProfile onDone={() => setPsView('opportunities')} />}
        </div>
      )}

      {jobSource !== 'private' && (isLoading ? (
        <div className="jobs-skeleton-wrap">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="jobs-skeleton-card">
              <div className="jobs-skeleton-line jobs-skeleton-line-wide" />
              <div className="jobs-skeleton-line jobs-skeleton-line-mid" />
              <div className="jobs-skeleton-line jobs-skeleton-line-narrow" />
            </div>
          ))}
        </div>
      ) : activeError ? (
        <div className="jobs-error-state">
          <AlertCircle size={40} />
          <h3>Unable to load {jobSource === 'v2' ? 'enriched' : 'legacy'} jobs</h3>
          <p>{activeError}</p>
          <button type="button" className="btn-primary" onClick={activeRefetch}>
            <RefreshCw size={14} /> Try Again
          </button>
        </div>
      ) : (
        <>
          <div className="jobs-stats">
            <div className="jobs-stat-card">
              <Briefcase size={20} className="jobs-stat-icon" />
              <div className="jobs-stat-value">{filteredJobs.length}</div>
              <div className="jobs-stat-label">Active Opportunities</div>
            </div>
            <div className="jobs-stat-card">
              <Sparkles size={20} className="jobs-stat-icon" />
              <div className="jobs-stat-value">{profileMatchedList.length}</div>
              <div className="jobs-stat-label">Recommended for You</div>
            </div>
            <div className="jobs-stat-card">
              <Clock size={20} className="jobs-stat-icon" />
              <div className="jobs-stat-value">{closingSoonJobs.length}</div>
              <div className="jobs-stat-label">Closing Soon</div>
            </div>
            <div className="jobs-stat-card jobs-stat-card-veteran">
              <ShieldCheck size={20} className="jobs-stat-icon" />
              <div className="jobs-stat-value">{veteranFriendlyEmployerCount}</div>
              <div className="jobs-stat-label">Veteran Friendly Employers</div>
            </div>
          </div>

          <div className="jobs-discovery-shell">
            <button
              type="button"
              ref={filterToggleRef}
              className="jobs-filter-toggle"
              onClick={() => setSidebarOpen(o => !o)}
              aria-expanded={sidebarOpen}
              aria-controls="jobs-filter-sheet"
            >
              <Sliders size={16} /> Filters
              {activeFilterCount > 0 && <span className="jobs-filter-count" aria-label={`${activeFilterCount} filters applied`}>{activeFilterCount}</span>}
            </button>

            {sidebarOpen && <div className="jobs-filter-backdrop" onClick={() => setSidebarOpen(false)} />}

            <aside
              id="jobs-filter-sheet"
              ref={filterSheetRef}
              className={`jobs-filter-sidebar ${sidebarOpen ? 'open' : ''}`}
              role={sidebarOpen ? 'dialog' : undefined}
              aria-modal={sidebarOpen ? 'true' : undefined}
              aria-label="Filter jobs"
            >
              <div className="jobs-filter-sidebar-header">
                <h3>Filter Results</h3>
                <div className="jobs-filter-sidebar-header-actions">
                  <button type="button" className="jobs-filter-clear" onClick={clearFilters}>Clear All</button>
                  <button type="button" className="jobs-filter-close" onClick={() => setSidebarOpen(false)} aria-label="Close filters">
                    <X size={16} />
                  </button>
                </div>
              </div>

              <FilterSection title="Category" defaultOpen>
                <label className="jobs-filter-checkbox">
                  <input type="checkbox" checked={categoryFilter === 'ALL'} onChange={() => setCategoryFilter('ALL')} />
                  All Categories <span>{searchMatchedJobs.length}</span>
                </label>
                {CAREER_TRACK_ORDER.filter(track => categoryCounts[track] > 0).map(track => (
                  <label key={track} className="jobs-filter-checkbox">
                    <input
                      type="checkbox"
                      checked={categoryFilter === track}
                      onChange={() => setCategoryFilter(categoryFilter === track ? 'ALL' : track)}
                    />
                    {CAREER_TRACK_META[track].label} <span>{categoryCounts[track]}</span>
                  </label>
                ))}
              </FilterSection>

              <FilterSection title="Conducting Body">
                <div className="jobs-filter-search">
                  <Building2 size={14} />
                  <input
                    type="text"
                    placeholder="Search organization..."
                    value={bodySearch}
                    onChange={(e) => setBodySearch(e.target.value)}
                  />
                </div>
              </FilterSection>

              {/* Sheet footer — hidden on desktop. Filters apply immediately; Apply just closes the sheet. */}
              <div className="jobs-filter-footer">
                <button type="button" className="btn-secondary jobs-filter-reset" onClick={clearFilters}>Reset</button>
                <button type="button" className="btn-primary jobs-filter-apply" onClick={() => setSidebarOpen(false)}>
                  Apply Filters{sortedResultJobs.length ? ` (${sortedResultJobs.length})` : ''}
                </button>
              </div>
            </aside>

            <main className="jobs-results" id="jobs-results-anchor">
              <div className="jobs-results-toolbar">
                <div className="jobs-result-tabs" role="tablist" aria-label="Job lists">
                  <button role="tab" aria-selected={resultTab === 'recommended'} className={resultTab === 'recommended' ? 'active' : ''} onClick={() => setResultTab('recommended')}>Recommended for You</button>
                  <button role="tab" aria-selected={resultTab === 'all'} className={resultTab === 'all' ? 'active' : ''} onClick={() => setResultTab('all')}>All Opportunities</button>
                  <button role="tab" aria-selected={resultTab === 'closing'} className={resultTab === 'closing' ? 'active' : ''} onClick={() => setResultTab('closing')}>Closing Soon</button>
                  <button role="tab" aria-selected={resultTab === 'veteran'} className={resultTab === 'veteran' ? 'active' : ''} onClick={() => setResultTab('veteran')}>Veteran Friendly</button>
                </div>
                <div className="jobs-sort">
                  <label htmlFor="jobs-sort-select">Sort by</label>
                  <select id="jobs-sort-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                    <option value="relevance">Relevance</option>
                    <option value="newest">Newest</option>
                    <option value="closing">Closing Soon</option>
                  </select>
                </div>
              </div>

              <p className="jobs-results-subtitle">
                {resultTab === 'recommended' && 'Jobs that match your profile, skills and career preferences'}
                {resultTab === 'all' && `${visibleJobs.length} opportunities across government, PSU and state sector`}
                {resultTab === 'closing' && 'Apply before the deadline'}
                {resultTab === 'veteran' && 'Employers recognized for hiring veterans'}
              </p>

              <div className="jobs-card-list">
                {paginatedResultJobs.length > 0 ? paginatedResultJobs.map((job, idx) => {
                  const jobId = job.id || job._id || job.title || 'unknown';
                  const isActive = (selectedJob?.id || selectedJob?._id || selectedJob?.title) === jobId;
                  return (
                    <JobCard
                      key={jobId}
                      job={job}
                      idx={idx}
                      isActive={isActive}
                      onSelect={() => selectJob(job)}
                      onDismiss={() => dismissJob(jobId)}
                      getAvatarColor={getAvatarColor}
                      calculateDaysAgo={calculateDaysAgo}
                    />
                  );
                }) : (
                  <div className="jobs-empty-state">
                    <Briefcase size={40} />
                    <h3>No opportunities found</h3>
                    <p>Try changing the search term or filters.</p>
                    <button type="button" className="btn-secondary" onClick={clearFilters}>Clear Filters</button>
                  </div>
                )}
              </div>

              {sortedResultJobs.length > RESULTS_PER_PAGE && (
                <nav className="jobs-pagination" aria-label="Job results pages">
                  <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}>Previous</button>
                  <span>Page {currentPage} of {totalPages}</span>
                  <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}>Next</button>
                </nav>
              )}
            </main>

            <JobDetailPanel
              job={selectedJob}
              profileData={profileData}
              detailTab={detailTab}
              setDetailTab={setDetailTab}
              examAccordionOpen={examAccordionOpen}
              setExamAccordionOpen={setExamAccordionOpen}
              fitPanel={fitPanel}
              setFitPanel={setFitPanel}
              getAvatarColor={getAvatarColor}
              calculateDaysAgo={calculateDaysAgo}
              navigate={navigate}
              onBack={mobileDetailOpen ? () => setMobileDetailOpen(false) : undefined}
            />
          </div>
        </>
      ))}

      <style dangerouslySetInnerHTML={{ __html: `
        .jobs-page {
          width: 100%;
          max-width: 1800px;
          margin: 0 auto;
          padding: 2rem clamp(1.25rem, 3vw, 2.5rem) 4rem;
        }

        /* Hero */
        .jobs-hero {
          position: relative;
          background: linear-gradient(120deg, rgba(11, 33, 24, 0.88) 0%, rgba(31, 58, 46, 0.82) 45%, rgba(75, 107, 50, 0.55) 100%),
            var(--jobs-hero-img, url('/veernxt_assets/banners/B13_next_mission.png'));
          background-size: cover;
          background-position: right center;
          padding: 1.8rem 2rem;
          box-shadow: var(--shadow-3);
        }
        .jobs-hero-content {
          max-width: 760px;
        }
        .jobs-hero-eyebrow {
          display: inline-block;
          font-size: 0.72rem;
          font-weight: 800;
          letter-spacing: 0.12em;
          text-transform: uppercase;
          color: var(--accent-gold, #fbbf24);
          margin-bottom: 0.45rem;
        }
        .jobs-hero-title {
          margin: 0 0 0.45rem 0;
          font-size: clamp(1.65rem, 3vw, 2.45rem);
          line-height: 1.08;
          font-weight: 800;
          letter-spacing: -0.02em;
          color: #ffffff;
        }
        .jobs-hero-subtitle {
          margin: 0 0 1rem 0;
          font-size: 0.9rem;
          line-height: 1.45;
          color: rgba(255, 255, 255, 0.82);
          max-width: 560px;
        }
        .jobs-search-panel {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 150px 130px auto;
          gap: 2px;
          background: rgba(255, 255, 255, 0.14);
          padding: 4px;
        }
        .jobs-search-field {
          position: relative;
          display: flex;
          align-items: center;
          background: var(--surface, #fff);
        }
        .jobs-search-icon {
          position: absolute;
          left: 0.9rem;
          color: var(--text-secondary, #64748b);
        }
        .jobs-search-field input {
          width: 100%;
          border: none;
          background: transparent;
          padding: 0.7rem 0.8rem 0.7rem 2.4rem;
          font-size: 0.84rem;
          color: var(--ios-text, #1f2937);
        }
        .jobs-search-field input:focus {
          outline: none;
        }
        .jobs-search-static {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.35rem;
          background: var(--surface, #fff);
          font-size: 0.82rem;
          font-weight: 600;
          color: var(--text-secondary, #64748b);
          padding: 0.7rem 0.5rem;
        }
        .jobs-search-btn {
          padding: 0.7rem 1.15rem;
          font-size: 0.82rem;
          font-weight: 700;
          border: none;
          cursor: pointer;
        }

        /* Stats */
        .jobs-stats {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 1rem;
          margin-top: 1.75rem;
        }
        .jobs-stat-card {
          background: var(--surface, #fff);
          border: 1px solid var(--border);
          padding: 1.1rem 1rem;
          box-shadow: var(--shadow-1);
          transition: box-shadow 0.15s, transform 0.15s;
        }
        .jobs-stat-card:hover {
          box-shadow: var(--shadow-2);
          transform: translateY(-2px);
        }
        .jobs-stat-icon {
          color: var(--ios-olive);
          margin-bottom: 0.5rem;
        }
        .jobs-stat-card-veteran .jobs-stat-icon {
          color: var(--accent-gold, #fbbf24);
        }
        .jobs-stat-value {
          font-size: 1.5rem;
          font-weight: 800;
          color: var(--ios-text);
          letter-spacing: -0.02em;
        }
        .jobs-stat-label {
          font-size: 0.76rem;
          color: var(--text-secondary, #64748b);
          font-weight: 600;
          margin-top: 0.2rem;
        }
        @media (max-width: 900px) {
          .jobs-stats { grid-template-columns: repeat(3, 1fr); }
        }
        @media (max-width: 600px) {
          .jobs-stats { grid-template-columns: repeat(2, 1fr); }
        }

        /* Discovery shell */
        .jobs-discovery-shell {
          display: grid;
          grid-template-columns: 260px minmax(0, 1fr) 420px;
          gap: 1.5rem;
          align-items: start;
          margin-top: 1.75rem;
        }
        .jobs-filter-toggle {
          display: none;
          align-items: center;
          gap: 0.4rem;
          background: var(--surface, #fff);
          border: 1px solid var(--border-strong);
          padding: 0.6rem 1rem;
          font-weight: 700;
          font-size: 0.85rem;
          cursor: pointer;
          margin-bottom: 1rem;
          grid-column: 1 / -1;
        }
        .jobs-filter-backdrop {
          display: none;
        }

        /* Filter sidebar */
        .jobs-filter-sidebar {
          background: var(--surface, #fff);
          border: 1px solid var(--border);
          padding: 1.25rem;
          position: sticky;
          top: 1rem;
        }
        .jobs-filter-sidebar-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 0.75rem;
        }
        .jobs-filter-sidebar-header h3 {
          margin: 0;
          font-size: 0.8rem;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--ios-text);
        }
        .jobs-filter-sidebar-header-actions {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .jobs-filter-clear {
          background: none;
          border: none;
          color: var(--ios-olive);
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
          padding: 0;
        }
        .jobs-filter-close {
          display: none;
          background: none;
          border: none;
          cursor: pointer;
          color: var(--text-secondary);
        }
        .jobs-filter-section {
          border-top: 1px solid var(--border);
          padding: 0.85rem 0;
        }
        .jobs-filter-section:first-of-type {
          border-top: none;
          padding-top: 0;
        }
        .jobs-filter-section-header {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: none;
          border: none;
          font-size: 0.85rem;
          font-weight: 700;
          color: var(--ios-text);
          cursor: pointer;
          padding: 0;
        }
        .jobs-filter-section.disabled .jobs-filter-section-header {
          color: var(--text-secondary);
          cursor: default;
        }
        .jobs-filter-section-body {
          margin-top: 0.75rem;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }
        .jobs-filter-checkbox {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.83rem;
          color: var(--ios-text);
          cursor: pointer;
        }
        .jobs-filter-checkbox span {
          margin-left: auto;
          color: var(--text-secondary);
          font-size: 0.76rem;
          font-weight: 700;
        }
        .jobs-filter-search {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          border: 1px solid var(--border-strong);
          padding: 0.5rem 0.7rem;
          color: var(--text-secondary);
        }
        .jobs-filter-search input {
          border: none;
          outline: none;
          background: transparent;
          font-size: 0.82rem;
          width: 100%;
          color: var(--ios-text);
        }
        .jobs-filter-soon {
          font-size: 0.78rem;
          color: var(--text-secondary);
          margin: 0;
          font-style: italic;
        }

        /* Results toolbar */
        .jobs-results-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 0.75rem;
          margin-bottom: 0.5rem;
        }
        .jobs-result-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 0.4rem;
        }
        .jobs-result-tabs button {
          background: var(--surface-alt);
          border: 1px solid var(--border);
          color: var(--text-secondary);
          font-size: 0.78rem;
          font-weight: 700;
          padding: 0.5rem 0.85rem;
          cursor: pointer;
        }
        .jobs-result-tabs button.active {
          background: var(--ios-olive-fill, var(--ios-olive));
          border-color: var(--ios-olive);
          color: #fff;
        }
        .jobs-sort {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.8rem;
          color: var(--text-secondary);
          font-weight: 600;
        }
        .jobs-sort select {
          border: 1px solid var(--border-strong);
          padding: 0.4rem 0.6rem;
          font-size: 0.8rem;
          background: var(--surface, #fff);
          color: var(--ios-text);
        }
        .jobs-results-subtitle {
          font-size: 0.82rem;
          color: var(--text-secondary);
          margin: 0 0 1rem 0;
        }

        /* Job cards */
        .jobs-card-list {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }
        .job-card {
          display: flex;
          gap: 1rem;
          background: var(--surface, #fff);
          border: 1px solid var(--border);
          padding: 1.1rem;
          cursor: pointer;
          transition: box-shadow 0.15s, border-color 0.15s;
        }
        .job-card:hover {
          box-shadow: var(--shadow-2);
          border-color: var(--border-strong);
        }
        .job-card.active {
          border-color: var(--ios-olive);
          box-shadow: 0 0 0 1px var(--ios-olive);
        }
        .job-card-logo {
          width: 46px;
          height: 46px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          font-weight: 800;
          font-size: 0.85rem;
        }
        .job-card-body {
          flex: 1;
          min-width: 0;
        }
        .job-card-top-row {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 0.5rem;
        }
        .job-card-title {
          margin: 0;
          font-size: 0.95rem;
          font-weight: 750;
          color: var(--ios-text);
          line-height: 1.35;
        }
        .job-card-dismiss {
          background: none;
          border: none;
          color: var(--text-secondary);
          cursor: pointer;
          flex-shrink: 0;
          padding: 2px;
        }
        .job-card-dismiss:hover {
          color: var(--danger);
        }
        .job-card-company {
          margin: 0.2rem 0 0.55rem 0;
          font-size: 0.8rem;
          color: var(--text-secondary);
          font-weight: 600;
        }
        .job-card-tags {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 0.4rem;
          margin-bottom: 0.75rem;
        }
        .job-veteran-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          background: var(--success-bg);
          color: var(--success);
          font-size: 0.68rem;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.02em;
          padding: 0.2rem 0.5rem;
          border: 1px solid var(--success);
        }
        .job-card-insight-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          background: var(--warning-bg);
          color: var(--warning);
          font-size: 0.68rem;
          font-weight: 800;
          padding: 0.2rem 0.5rem;
        }
        .job-match-score-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          background: linear-gradient(135deg, #1a472a, #2d6a4f);
          color: #fff;
          font-size: 0.68rem;
          font-weight: 800;
          padding: 0.2rem 0.55rem;
          border-radius: 20px;
          letter-spacing: 0.01em;
        }
        .job-match-reasons {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          margin-top: 0.4rem;
          margin-bottom: 0.3rem;
        }
        .job-match-reason-chip {
          font-size: 0.68rem;
          padding: 0.15rem 0.5rem;
          border-radius: 4px;
          background: var(--c-tint-green, #f0fdf4);
          color: var(--c-green, #166534);
          border: 1px solid #bbf7d0;
          font-weight: 600;
        }
        .job-card-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 0.6rem;
        }
        .job-card-deadline {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          font-size: 0.76rem;
          color: var(--warning);
          font-weight: 700;
        }
        .job-card-actions {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .job-card-save-btn {
          background: none;
          border: 1px solid var(--border-strong);
          color: var(--text-secondary);
          padding: 0.45rem;
          cursor: pointer;
          display: flex;
        }
        .job-card-save-btn.saved {
          color: var(--accent-gold, #fbbf24);
          border-color: var(--accent-gold, #fbbf24);
        }
        .job-card-view-btn, .job-card-apply-btn {
          font-size: 0.78rem;
          font-weight: 700;
          padding: 0.5rem 0.9rem;
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          text-decoration: none;
          cursor: pointer;
        }

        /* Empty / error / skeleton states */
        .jobs-empty-state, .jobs-error-state {
          padding: 4rem 1.5rem;
          text-align: center;
          background: var(--surface, #fff);
          border: 1px solid var(--border);
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0.85rem;
          color: var(--text-secondary);
        }
        .jobs-error-state {
          color: var(--danger);
        }
        .jobs-error-state h3, .jobs-empty-state h3 {
          margin: 0;
          color: var(--ios-text);
        }
        .jobs-error-state button, .jobs-empty-state button {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          cursor: pointer;
        }

        /* ── Source Tabs ── */
        .jobs-source-tabs {
          display: flex;
          gap: 0;
          border-bottom: 2px solid var(--border);
          margin-top: 1.5rem;
          margin-bottom: 0;
        }
        .jobs-source-tab {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          padding: 0.7rem 1.4rem;
          font-size: 0.84rem;
          font-weight: 600;
          border: none;
          border-bottom: 2px solid transparent;
          margin-bottom: -2px;
          background: transparent;
          color: var(--text-secondary, #64748b);
          cursor: pointer;
          transition: color 0.15s, border-color 0.15s;
        }
        .jobs-source-tab:hover { color: var(--text-primary, #1f2937); }
        .jobs-source-tab.active {
          color: var(--accent-green, #22c55e);
          border-bottom-color: var(--accent-green, #22c55e);
        }
        .jobs-source-count {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 22px;
          padding: 1px 6px;
          border-radius: 99px;
          font-size: 0.72rem;
          font-weight: 700;
          background: var(--surface-alt, #f1f5f9);
          color: var(--text-secondary, #64748b);
        }
        .jobs-source-tab.active .jobs-source-count {
          background: rgba(34, 197, 94, 0.12);
          color: var(--accent-green, #22c55e);
        }

        /* ── AI Enhanced badge ── */
        .job-v2-badge {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          padding: 2px 7px;
          border-radius: 4px;
          font-size: 0.67rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          background: rgba(99, 102, 241, 0.1);
          color: #6366f1;
          border: 1px solid rgba(99, 102, 241, 0.2);
        }

        /* ── Hashtag chips ── */
        .job-card-hashtags {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          margin-top: 4px;
          margin-bottom: 2px;
        }
        .job-detail-hashtags {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: 0.4rem;
        }
        .job-hashtag {
          display: inline-block;
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 0.7rem;
          font-weight: 600;
          background: rgba(100, 116, 139, 0.08);
          color: var(--text-secondary, #64748b);
          border: 1px solid var(--border);
          cursor: default;
          transition: background 0.12s, color 0.12s;
        }
        .job-hashtag:hover {
          background: rgba(34, 197, 94, 0.08);
          color: var(--accent-green, #22c55e);
          border-color: rgba(34, 197, 94, 0.25);
        }
        .job-hashtag-more {
          background: rgba(99, 102, 241, 0.07);
          color: #6366f1;
          border-color: rgba(99, 102, 241, 0.15);
        }

        /* ── V2 detail tags section ── */
        .job-detail-v2-tags {
          padding: 0.75rem 1.5rem;
          border-bottom: 1px solid var(--border);
        }
        .job-detail-v2-tags-label {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 0.72rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.07em;
          color: var(--text-secondary, #64748b);
          margin-bottom: 0.4rem;
        }

        /* ── AI description block in detail ── */
        .job-detail-ai-desc {
          margin-bottom: 1rem;
        }
        .job-detail-ai-desc-badge {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 3px 9px;
          border-radius: 4px;
          font-size: 0.69rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          background: rgba(99, 102, 241, 0.09);
          color: #6366f1;
          border: 1px solid rgba(99, 102, 241, 0.18);
          margin-bottom: 0.75rem;
        }
        .job-detail-ai-desc .markdown-body {
          font-size: 0.87rem;
          line-height: 1.65;
          color: var(--text-primary, #1f2937);
        }
        .job-detail-ai-desc .markdown-body h2,
        .job-detail-ai-desc .markdown-body h3,
        .job-detail-ai-desc .markdown-body strong {
          color: var(--text-primary, #1f2937);
        }
        .job-detail-ai-desc .markdown-body ul,
        .job-detail-ai-desc .markdown-body ol {
          padding-left: 1.2rem;
        }

        .jobs-skeleton-wrap {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }
        .jobs-skeleton-card {
          background: var(--surface, #fff);
          border: 1px solid var(--border);
          padding: 1.1rem;
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }
        .jobs-skeleton-line {
          height: 12px;
          background: linear-gradient(90deg, var(--surface-alt) 25%, var(--border) 50%, var(--surface-alt) 75%);
          background-size: 200% 100%;
          animation: jobs-shimmer 1.4s ease-in-out infinite;
        }
        .jobs-skeleton-line-wide { width: 55%; }
        .jobs-skeleton-line-mid { width: 35%; }
        .jobs-skeleton-line-narrow { width: 20%; }
        @keyframes jobs-shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
        .animate-spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

        /* Pagination */
        .jobs-pagination {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 1rem;
          margin-top: 1.25rem;
          font-size: 0.82rem;
          color: var(--text-secondary);
        }
        .jobs-pagination button {
          background: var(--surface, #fff);
          border: 1px solid var(--border-strong);
          padding: 0.45rem 1rem;
          cursor: pointer;
          font-weight: 700;
        }
        .jobs-pagination button:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        /* Job detail panel */
        .job-detail-panel {
          background: var(--surface, #fff);
          border: 1px solid var(--border);
          padding: 1.75rem;
          position: sticky;
          top: 1rem;
          max-height: calc(100vh - 2rem);
          overflow-y: auto;
        }
        .job-detail-back {
          display: none;
          align-items: center;
          gap: 0.4rem;
          background: none;
          border: none;
          color: var(--ios-text);
          font-size: 0.88rem;
          font-weight: 750;
          padding: 0;
          margin: 0 0 1rem;
          cursor: pointer;
        }
        .job-detail-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 4rem 1.5rem;
          color: var(--text-secondary);
        }
        .job-detail-empty h3 {
          margin: 1rem 0 0.4rem 0;
          color: var(--ios-text);
        }
        .job-detail-header {
          display: flex;
          gap: 1rem;
          border-bottom: 1px solid var(--border);
          padding-bottom: 1.25rem;
        }
        .job-detail-logo {
          width: 56px;
          height: 56px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          font-weight: 800;
          font-size: 1.1rem;
        }
        .job-detail-heading { min-width: 0; }
        .job-detail-heading h2 {
          margin: 0;
          font-size: 1.25rem;
          font-weight: 800;
          color: var(--ios-text);
          letter-spacing: -0.01em;
        }
        .job-detail-subline {
          margin: 0.25rem 0 0.6rem 0;
          font-size: 0.82rem;
          color: var(--text-secondary);
          font-weight: 600;
        }
        .job-detail-tags {
          display: flex;
          flex-wrap: wrap;
          gap: 0.4rem;
          margin-bottom: 0.5rem;
        }
        .job-detail-exam-toggle {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          background: none;
          border: none;
          color: var(--ios-olive);
          font-size: 0.8rem;
          font-weight: 700;
          cursor: pointer;
          padding: 0;
        }
        .job-detail-actions {
          display: flex;
          gap: 0.6rem;
          margin-top: 1.25rem;
        }
        .job-detail-apply-btn, .job-detail-save-btn {
          flex: 1;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.4rem;
          padding: 0.7rem 1rem;
          font-size: 0.86rem;
          font-weight: 700;
          text-decoration: none;
          cursor: pointer;
        }
        .job-veteran-highlight {
          display: flex;
          gap: 0.75rem;
          background: var(--success-bg);
          border: 1px solid var(--success);
          padding: 1rem;
          margin-top: 1.25rem;
          color: var(--success);
        }
        .job-veteran-highlight h4 {
          margin: 0 0 0.25rem 0;
          font-size: 0.85rem;
        }
        .job-veteran-highlight p {
          margin: 0;
          font-size: 0.8rem;
          line-height: 1.5;
          color: var(--ios-text);
        }
        .job-match-block {
          background: var(--surface-alt);
          border: 1px solid var(--border);
          padding: 1.1rem;
          margin-top: 1.25rem;
        }
        .job-match-block h4 {
          margin: 0 0 0.65rem 0;
          font-size: 0.82rem;
          font-weight: 800;
          color: var(--ios-text);
        }
        .job-match-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
        }
        .job-match-chip {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          background: var(--surface, #fff);
          border: 1px solid var(--border-strong);
          color: var(--ios-text);
          font-size: 0.76rem;
          font-weight: 700;
          padding: 0.45rem 0.8rem;
          cursor: pointer;
        }
        .job-detail-tabs {
          display: flex;
          gap: 0.25rem;
          border-bottom: 1px solid var(--border);
          margin-top: 1.5rem;
          overflow-x: auto;
        }
        .job-detail-tabs button {
          background: none;
          border: none;
          border-bottom: 2px solid transparent;
          padding: 0.65rem 0.15rem;
          margin-right: 0.9rem;
          font-size: 0.78rem;
          font-weight: 700;
          color: var(--text-secondary);
          cursor: pointer;
          white-space: nowrap;
        }
        .job-detail-tabs button.active {
          color: var(--ios-olive);
          border-bottom-color: var(--ios-olive);
        }
        .job-detail-tab-body {
          padding-top: 1.25rem;
        }
        .job-detail-section h3 {
          margin: 0 0 0.75rem 0;
          font-size: 0.95rem;
          font-weight: 800;
          color: var(--ios-text);
        }
        .job-detail-notes {
          font-size: 0.86rem;
          line-height: 1.6;
          color: var(--ios-text);
          margin: 0 0 1rem 0;
        }
        .job-detail-empty-text {
          font-size: 0.84rem;
          color: var(--text-secondary);
          font-style: italic;
        }
        .job-detail-list {
          margin: 0;
          padding-left: 1.25rem;
          font-size: 0.84rem;
          color: var(--ios-text);
          line-height: 1.7;
        }
        .job-fact-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 0.75rem;
          margin-top: 1rem;
        }
        .job-fact {
          background: var(--surface-alt);
          border: 1px solid var(--border);
          padding: 0.75rem 0.9rem;
        }
        .job-fact span {
          display: block;
          font-size: 0.68rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-secondary);
          font-weight: 700;
          margin-bottom: 0.2rem;
        }
        .job-fact strong {
          font-size: 0.86rem;
          color: var(--ios-text);
          font-weight: 700;
        }
        .job-detail-company {
          border-top: 1px solid var(--border);
          margin-top: 1.5rem;
          padding-top: 1.25rem;
        }
        .job-detail-company-header {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          margin-bottom: 0.75rem;
        }
        .job-detail-company-logo {
          width: 42px;
          height: 42px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          font-weight: 800;
          font-size: 0.9rem;
        }
        .job-detail-company-header h4 {
          margin: 0;
          font-size: 0.9rem;
          font-weight: 800;
          color: var(--ios-text);
        }
        .job-detail-company-header p {
          margin: 0.1rem 0 0 0;
          font-size: 0.76rem;
          color: var(--text-secondary);
        }
        .job-detail-company-notes {
          font-size: 0.84rem;
          line-height: 1.6;
          color: var(--ios-text);
          margin: 0;
        }

        .category-tag {
          display: inline-flex;
          align-items: center;
          padding: 0.2rem 0.55rem;
          border: 1px solid;
          font-size: 0.68rem;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          white-space: nowrap;
        }

        /* Count badge on the Filters button + the filter sheet footer (only shown when the sidebar is a sheet) */
        .jobs-filter-count {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 20px;
          height: 20px;
          padding: 0 6px;
          margin-left: 0.15rem;
          border-radius: 999px;
          background: var(--ios-olive-fill, var(--ios-olive));
          color: #fff;
          font-size: 0.72rem;
          font-weight: 800;
        }
        .jobs-filter-footer {
          display: none;
        }

        /* Responsive collapse of the three-column shell.
           >1200 desktop: filters | results | details
           993-1200: narrower columns
           <=992 tablet/phone: one column; filters become a sheet, details a full page
           <=767 phone: compact hero, 2x2 metrics, chip-strip tabs, stacked card actions */
        @media (max-width: 1200px) {
          .jobs-discovery-shell {
            grid-template-columns: 220px minmax(0, 1fr) 380px;
          }
        }
        @media (max-width: 992px) {
          .jobs-discovery-shell {
            grid-template-columns: minmax(0, 1fr);
          }
          .jobs-filter-toggle {
            display: inline-flex;
            min-height: 44px;
            border-radius: 12px;
          }

          /* Filter sheet: slides in from the left on tablets (bottom sheet on phones, below).
             Sits above the global header and bottom bar; the list scrolls inside it. */
          .jobs-filter-sidebar {
            display: none;
          }
          .jobs-filter-sidebar.open {
            display: flex;
            flex-direction: column;
            position: fixed;
            top: 0;
            left: 0;
            bottom: 0;
            width: min(360px, 88vw);
            height: 100dvh;
            z-index: 1001;
            padding: 0;
            overflow-y: auto;
            overscroll-behavior: contain;
            box-shadow: 12px 0 36px rgba(15, 23, 42, 0.22);
            animation: jobsSheetInLeft 0.22s ease-out;
          }
          .jobs-filter-sidebar.open .jobs-filter-sidebar-header {
            position: sticky;
            top: 0;
            z-index: 2;
            flex-shrink: 0;
            margin: 0;
            padding: 0.9rem 1rem;
            background: var(--surface, #fff);
            border-bottom: 1px solid var(--border);
          }
          .jobs-filter-sidebar.open .jobs-filter-sidebar-header h3 {
            font-size: 1rem;
            text-transform: none;
            letter-spacing: 0;
          }
          .jobs-filter-sidebar.open .jobs-filter-section {
            padding: 0.9rem 1rem;
          }
          .jobs-filter-sidebar.open .jobs-filter-section:first-of-type {
            padding-top: 0.9rem;
          }
          .jobs-filter-sidebar.open .jobs-filter-section-header {
            min-height: 44px;
            font-size: 0.95rem;
          }
          .jobs-filter-sidebar.open .jobs-filter-checkbox {
            min-height: 44px;
            font-size: 0.95rem;
            gap: 0.7rem;
          }
          .jobs-filter-sidebar.open .jobs-filter-checkbox input {
            width: 20px;
            height: 20px;
            flex-shrink: 0;
            accent-color: var(--ios-olive);
          }
          .jobs-filter-sidebar.open .jobs-filter-search {
            min-height: 46px;
          }
          .jobs-filter-sidebar.open .jobs-filter-search input {
            font-size: 1rem;
          }
          .jobs-filter-sidebar.open .jobs-filter-footer {
            display: grid;
            grid-template-columns: 1fr 1.6fr;
            gap: 0.6rem;
            position: sticky;
            bottom: 0;
            margin-top: auto;
            padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom, 0px));
            background: var(--surface, #fff);
            border-top: 1px solid var(--border);
          }
          .jobs-filter-footer button {
            min-height: 46px;
            font-size: 0.95rem;
            font-weight: 700;
            border-radius: 10px;
            cursor: pointer;
          }
          .jobs-filter-close {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 44px;
            height: 44px;
            margin: -6px -8px -6px 0;
          }
          .jobs-filter-clear {
            min-height: 44px;
            font-size: 0.9rem;
          }
          .jobs-filter-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            background: rgba(15, 23, 42, 0.5);
            z-index: 1000;
          }
          /* The floating assistant would sit on top of the sheet's buttons */
          body.jobs-sheet-open .chatbot-fab {
            display: none !important;
          }

          /* Job details: a full page instead of a long panel under the list */
          .jobs-page:not(.mobile-job-detail-open) .job-detail-panel {
            display: none;
          }
          .job-detail-panel {
            position: static;
            max-height: none;
          }
          .mobile-job-detail-open {
            padding: 0 0 8rem;
          }
          .mobile-job-detail-open .jobs-hero,
          .mobile-job-detail-open .jobs-stats,
          .mobile-job-detail-open .jobs-source-tabs,
          .mobile-job-detail-open .jobs-filter-toggle,
          .mobile-job-detail-open .jobs-filter-sidebar,
          .mobile-job-detail-open .jobs-results {
            display: none;
          }
          .mobile-job-detail-open .jobs-discovery-shell {
            display: block;
            margin-top: 0;
          }
          .mobile-job-detail-open .job-detail-panel {
            border: none;
            padding: 0.75rem 1rem 1rem;
          }
          .mobile-job-detail-open .job-detail-back {
            display: inline-flex;
            min-height: 44px;
            margin-bottom: 0.5rem;
          }
          .mobile-job-detail-open .job-detail-heading h2 {
            font-size: 1.15rem;
            line-height: 1.25;
            overflow-wrap: anywhere;
          }
          .mobile-job-detail-open .job-detail-tabs button {
            min-height: 44px;
          }
          /* Apply stays reachable while reading: pinned above the bottom bar (tablets: bottom of screen) */
          .mobile-job-detail-open .job-detail-actions {
            position: fixed;
            left: 0;
            right: 0;
            bottom: env(safe-area-inset-bottom, 0px);
            z-index: 85;
            margin: 0;
            padding: 0.7rem 1rem;
            background: var(--surface, #fff);
            border-top: 1px solid var(--border);
            box-shadow: 0 -6px 18px rgba(15, 23, 42, 0.08);
          }
          .mobile-job-detail-open .job-detail-apply-btn {
            min-height: 48px;
            border-radius: 10px;
          }
          body.jobs-detail-open .chatbot-fab {
            bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px));
          }
          .job-fact-grid {
            grid-template-columns: 1fr;
          }
        }
        @keyframes jobsSheetInLeft {
          from { transform: translateX(-24px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
        @keyframes jobsSheetInUp {
          from { transform: translateY(32px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }

        @media (max-width: 767px) {
          .jobs-page {
            padding: 0.75rem 14px calc(5.5rem + env(safe-area-inset-bottom, 0px));
          }
          .mobile-job-detail-open {
            padding: 0 0 calc(9rem + env(safe-area-inset-bottom, 0px));
          }
          /* Bottom bar (~64px) sits under the pinned Apply bar */
          .mobile-job-detail-open .job-detail-actions {
            bottom: calc(64px + env(safe-area-inset-bottom, 0px));
          }
          body.jobs-detail-open .chatbot-fab {
            bottom: calc(150px + env(safe-area-inset-bottom, 0px));
          }

          /* Hero: title + copy, then a search row and a selectors row */
          .jobs-hero {
            padding: 1.1rem 1rem;
            border-radius: 14px;
          }
          .jobs-hero-eyebrow {
            font-size: 0.7rem;
            margin-bottom: 0.3rem;
          }
          .jobs-hero-title {
            font-size: clamp(1.55rem, 7vw, 1.95rem);
            line-height: 1.1;
            margin-bottom: 0.4rem;
          }
          .jobs-hero-subtitle {
            display: block;
            max-width: none;
            margin-bottom: 0.85rem;
            font-size: 0.88rem;
            line-height: 1.4;
          }
          .jobs-search-panel {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5rem;
            padding: 0;
            background: transparent;
            box-shadow: none;
            min-height: 0;
            border-radius: 0;
          }
          .jobs-search-field {
            order: 1;
            flex: 1 1 calc(100% - 9rem);
            min-width: 0;
            min-height: 48px;
            background: var(--c-bg-0, #ffffff);
            border-radius: 12px;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);
            padding-left: 0.85rem;
          }
          .jobs-search-icon {
            position: static;
            margin-right: 0.5rem;
            flex-shrink: 0;
          }
          .jobs-search-field input {
            padding: 0.5rem 0.5rem 0.5rem 0;
            font-size: 1rem; /* 16px keeps iOS from zooming the page on focus */
          }
          .jobs-search-btn {
            order: 2;
            flex: 0 0 8.5rem;
            min-height: 48px;
            border-radius: 12px;
            font-size: 0.9rem;
            white-space: nowrap;
          }
          .jobs-search-static {
            display: flex;
            order: 3;
            flex: 1 1 calc(50% - 0.25rem);
            min-height: 44px;
            justify-content: flex-start;
            padding: 0 0.85rem;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.94);
            color: var(--ios-text, #0f172a);
          }

          /* New Jobs / Legacy Jobs */
          /* Two tabs share the row equally (no scroll container, so the active underline isn't clipped) */
          .jobs-source-tabs {
            margin-top: 1rem;
          }
          .jobs-source-tab {
            flex: 1 1 0;
            min-width: 0;
            justify-content: center;
            min-height: 48px;
            padding: 0.7rem 0.5rem;
            font-size: 0.92rem;
          }

          /* Summary metrics: 2x2, icon beside the number */
          .jobs-stats {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 0.6rem;
            margin-top: 1rem;
          }
          .jobs-stat-card {
            display: grid;
            grid-template-columns: auto minmax(0, 1fr);
            grid-template-rows: auto auto;
            column-gap: 0.65rem;
            align-items: center;
            padding: 0.7rem 0.75rem;
            border-radius: 12px;
          }
          .jobs-stat-icon {
            grid-row: 1 / 3;
            margin-bottom: 0;
          }
          .jobs-stat-value {
            font-size: 1.4rem;
            line-height: 1.1;
          }
          .jobs-stat-label {
            margin-top: 0;
            font-size: 0.76rem;
            line-height: 1.25;
          }

          .jobs-discovery-shell {
            margin-top: 1rem;
          }
          .jobs-filter-toggle {
            width: 100%;
            justify-content: flex-start;
            margin-bottom: 0.75rem;
            font-size: 0.95rem;
          }

          /* Filters become a bottom sheet */
          .jobs-filter-sidebar.open {
            top: auto;
            left: 0;
            right: 0;
            bottom: 0;
            width: auto;
            height: auto;
            max-height: 88dvh;
            border-radius: 18px 18px 0 0;
            animation: jobsSheetInUp 0.24s ease-out;
          }

          /* Results toolbar: swipeable chip strip, sort on its own row */
          .jobs-results-toolbar {
            flex-direction: column;
            flex-wrap: nowrap; /* wrap would size the column to the widest child (the tab strip) */
            align-items: stretch;
            gap: 0.6rem;
          }
          .jobs-result-tabs {
            flex-wrap: nowrap;
            overflow-x: auto;
            margin: 0 -14px;
            padding: 2px 14px;
            scrollbar-width: none;
            -webkit-overflow-scrolling: touch;
          }
          .jobs-result-tabs::-webkit-scrollbar {
            display: none;
          }
          .jobs-result-tabs button {
            flex: 0 0 auto;
            min-height: 40px;
            padding: 0.5rem 1rem;
            border-radius: 999px;
            font-size: 0.85rem;
            white-space: nowrap;
          }
          .jobs-sort {
            width: 100%;
            justify-content: space-between;
            font-size: 0.88rem;
          }
          .jobs-sort select {
            flex: 1;
            min-height: 44px;
            max-width: 62%;
            border-radius: 10px;
            font-size: 1rem;
          }
          .jobs-results-subtitle {
            font-size: 0.88rem;
          }

          /* Job cards: full width, wrapping text, tags on several lines */
          .jobs-card-list {
            gap: 0.65rem;
          }
          .job-card {
            gap: 0.75rem;
            padding: 0.85rem;
            border-radius: 14px;
            box-shadow: var(--shadow-1);
          }
          .job-card-logo {
            width: 44px;
            height: 44px;
            border-radius: 10px;
            font-size: 0.8rem;
          }
          .job-card-title {
            font-size: 1rem;
            line-height: 1.3;
            overflow-wrap: anywhere;
          }
          .job-card-dismiss {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 40px;
            height: 40px;
            margin: -8px -8px 0 0;
          }
          .job-card-company {
            font-size: 0.86rem;
            overflow-wrap: anywhere;
          }
          .job-card-tags {
            gap: 0.35rem;
          }
          .category-tag,
          .job-veteran-badge,
          .job-v2-badge,
          .job-match-score-badge {
            font-size: 0.7rem;
          }
          .job-match-reason-chip,
          .job-hashtag {
            font-size: 0.74rem;
          }
          .job-card-footer {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 0.6rem;
          }
          .job-card-deadline {
            font-size: 0.82rem;
          }
          .job-card-actions {
            display: grid;
            grid-template-columns: 1fr 1.2fr;
            gap: 0.5rem;
          }
          .job-card-view-btn,
          .job-card-apply-btn {
            min-height: 44px;
            justify-content: center;
            font-size: 0.9rem;
            border-radius: 10px;
          }

          /* Pagination */
          .jobs-pagination {
            flex-wrap: wrap;
            gap: 0.6rem;
          }
          .jobs-pagination button {
            min-height: 44px;
            min-width: 96px;
            border-radius: 10px;
          }
          .jobs-pagination > span {
            order: -1;
            flex: 1 1 100%;
            text-align: center;
          }
          .jobs-pagination button:first-of-type,
          .jobs-pagination button:last-of-type {
            flex: 1 1 0;
          }

          .jobs-empty-state,
          .jobs-error-state {
            padding: 2.5rem 1rem;
            border-radius: 14px;
          }
          .jobs-skeleton-card {
            border-radius: 14px;
          }
        }
        @media (min-width: 480px) and (max-width: 767px) {
          .job-card-footer {
            grid-template-columns: minmax(0, 1fr) auto;
            align-items: center;
          }
          .job-card-actions {
            grid-template-columns: auto auto;
          }
          .job-card-view-btn,
          .job-card-apply-btn {
            padding-inline: 1.1rem;
          }
        }
        @media (min-width: 768px) and (max-width: 992px) {
          .jobs-stats {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }
          .jobs-search-panel {
            grid-template-columns: minmax(0, 1fr) 140px 120px auto;
          }
        }
        @media (max-width: 359px) {
          .jobs-source-tab {
            white-space: nowrap;
            gap: 0.3rem;
            padding-inline: 0.25rem;
            font-size: 0.86rem;
          }
          .jobs-search-field {
            flex-basis: 100%;
          }
          .jobs-search-btn {
            flex: 1 1 100%;
          }
          .jobs-stats {
            grid-template-columns: minmax(0, 1fr);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .jobs-filter-sidebar.open {
            animation: none;
          }
        }
      `}} />
    </div>
  );
};

export default JobBoard;

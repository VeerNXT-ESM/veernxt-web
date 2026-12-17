import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { supabase } from '../lib/supabase';
import { STATE_DISTRICTS } from '../lib/districts';
import designationsData from '../data/designations.json';
import {
  CAPF_FORCES,
  ICG_FORCE,
  getCapfBranches,
  getCapfTrades,
  getCapfBranchCategory,
} from '../data/capfHierarchy';
import { RANK_OPTIONS } from '../lib/militaryTaxonomy';
import GuidedStep from '../components/ui/GuidedStep';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import Sheet from '../components/ui/Sheet';
import { ChoiceGroup, MultiChoiceGroup } from '../components/ui/ChoiceGroup';
import { getProfilingInsights } from '../lib/profilingInsights';
import { useLocalDraft } from '../lib/useLocalDraft';

const STAGES = [
  { id: 'identity', label: 'Identity' },
  { id: 'service', label: 'Service' },
  { id: 'academics', label: 'Academics' },
  { id: 'physical', label: 'Physical' },
  { id: 'career', label: 'Career' },
  { id: 'interests', label: 'Interests' },
  { id: 'review', label: 'Review' },
];

// One entry per question — index in this array IS the step number.
// stageId drives the progress-rail highlight; everything else about
// rendering/validating that question lives in renderQuestion()/
// validateQuestion() below, keyed by the same index.
//
// Step layout:
//  0-8  Identity  (name, dob, category, disability, marital, domicile, district, email, mobile)
//  9-13 Service   (branch, arm/corps, role/appointment, duration, discharge)
//  14   Service   (specific skills — needed for trade→track mapping)
//  15-16 Academics (qualification, NCC)
//  17   Academics (sports achievement)
//  18   Physical  (height/weight/chest)
//  19   Career    (preferences)
//  20   Career    (relocation)
//  21   Interests (sewaNidhi)
//  22   Review
const QUESTION_STAGE = [
  'identity', 'identity', 'identity', 'identity', 'identity', 'identity', 'identity', 'identity', 'identity', // 0-8
  'service', 'service', 'service', 'service', 'service',                                                        // 9-13
  'service',                                                                                                      // 14 — specific skills
  'academics', 'academics', 'academics', 'academics',                                                           // 15-18 — qual, NCC, math(NEW), sports
  'physical',                                                                                                     // 19
  'career', 'career', 'career',                                                                                  // 20-22 — prefs, relocation, english(NEW)
  'interests',                                                                                                    // 23
  'review',                                                                                                       // 24
];
const TOTAL_STEPS = QUESTION_STAGE.length;

const TRI_SERVICE_SKILLS = [
  { value: 'Security, Weapons and Operational Duties', label: '1. Security, Weapons and Operational Duties' },
  { value: 'Leadership and Team Supervision', label: '2. Leadership and Team Supervision' },
  { value: 'Driving, Transport and Fleet Operations', label: '3. Driving, Transport and Fleet Operations' },
  { value: 'Logistics, Stores and Supply Management', label: '4. Logistics, Stores and Supply Management' },
  { value: 'Office Administration, HR and Accounts', label: '5. Office Administration, HR and Accounts' },
  { value: 'Computers, IT, Networks and Cyber', label: '6. Computers, IT, Networks and Cyber' },
  { value: 'Radio, Signals and Communications', label: '7. Radio, Signals and Communications' },
  { value: 'Electrical, Electronics and Instrumentation', label: '8. Electrical, Electronics and Instrumentation' },
  { value: 'Mechanical, Vehicle and Machinery Maintenance', label: '9. Mechanical, Vehicle and Machinery Maintenance' },
  { value: 'Radar, Sonar, Navigation and Surveillance', label: '10. Radar, Sonar, Navigation and Surveillance' },
  { value: 'Aviation and Airfield Support', label: '11. Aviation and Airfield Support' },
  { value: 'Marine and Shipboard Operations', label: '12. Marine and Shipboard Operations' },
  { value: 'Engineering Works, Construction and Utilities', label: '13. Engineering Works, Construction and Utilities' },
  { value: 'Firefighting, Safety and Emergency Response', label: '14. Firefighting, Safety and Emergency Response' },
  { value: 'Medical, Nursing and First Aid', label: '15. Medical, Nursing and First Aid' },
  { value: 'Training and Instruction', label: '16. Training and Instruction' },
  { value: 'Catering, Hospitality and Facility Services', label: '17. Catering, Hospitality and Facility Services' },
  { value: 'Other', label: '18. Other Skills (Please specify)' },
];

const CAREER_TRACK_OPTIONS = [
  { value: 'POLICE_CAPF', label: 'Police & CAPF' },
  { value: 'SSC', label: 'Staff Selection Commission (SSC)' },
  { value: 'BANKING', label: 'Banking and Finance' },
  { value: 'RAILWAYS', label: 'Railways' },
  { value: 'CIVIL_SERVICES', label: 'Civil Services & State PSC' },
  { value: 'DEFENCE', label: 'Defence & Security Forces' },
  { value: 'PSU', label: 'Public Sector Undertakings (PSU)' },
  { value: 'ENGINEERING', label: 'Engineering & Technical Services' },
  { value: 'TEACHING', label: 'Teaching & Education' },
  { value: 'NURSING', label: 'Healthcare & Medical' },
  { value: 'GROUP_C', label: 'State Govt Services (Group C & D)' },
  { value: 'AGRICULTURE', label: 'Agriculture & Forest Services' },
  { value: 'JUDICIARY', label: 'Judiciary' },
  { value: 'METRO', label: 'Metro' },
  { value: 'OTHER_GOVT', label: 'Other Government Exams' },
  { value: 'PRIVATE', label: 'Corporate & Private Sector' },
  { value: 'ENTREPRENEURSHIP', label: 'Business & Entrepreneurship' },
];

const FINANCIAL_GOALS_OPTIONS = [
  { value: 'Keep My Money Safe', label: '1. Keep My Money Safe' },
  { value: 'Build an Emergency Fund', label: '2. Build an Emergency Fund' },
  { value: 'Generate Regular Monthly Income', label: '3. Generate Regular Monthly Income' },
  { value: 'Grow My Money for the Long Term', label: '4. Grow My Money for the Long Term' },
  { value: 'Plan My Retirement and Pension', label: '5. Plan My Retirement and Pension' },
  { value: 'Children’s Education or Family Goals', label: '6. Children’s Education or Family Goals' },
  { value: 'Buy, Build or Improve a Home', label: '7. Buy, Build or Improve a Home' },
  { value: 'Start or Expand a Business', label: '8. Start or Expand a Business' },
  { value: 'Agriculture or Allied Livelihood', label: '9. Agriculture or Allied Livelihood' },
  { value: 'Education, Reskilling or Certification', label: '10. Education, Reskilling or Certification' },
  { value: 'Manage or Repay Loans', label: '11. Manage or Repay Loans' },
  { value: 'Health and Family Protection', label: '12. Health and Family Protection' },
  { value: 'I Am Not Sure, Guide Me', label: '13. I Am Not Sure, Guide Me' },
];

const DRAFT_KEY = 'veernxt_profiling_draft_v1';

const isSyntheticPhoneEmail = (val) => {
  const s = String(val || '').trim().toLowerCase();
  if (!s) return true;
  if (/^\+?\d{10,15}(\+employer)?@(veernxt\.in|gmail\.com)$/i.test(s)) return true;
  if (s.endsWith('@veernxt.in') && /^\+?\d{7,}/.test(s)) return true;
  return false;
};

const Profiling = () => {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [showFullApplication, setShowFullApplication] = useState(false);
  const [sessionUserId, setSessionUserId] = useState(null);
  const [userChecked, setUserChecked] = useState(false);
  const { loadDraft, saveDraft, clearDraft } = useLocalDraft(DRAFT_KEY);
  const [draftPrompt, setDraftPrompt] = useState(null); // null | 'pending'

  const [formData, setFormData] = useState({
    fullName: '',
    dobDay: '',
    dobMonth: '',
    dobYear: '',
    gender: '',
    category: '',
    disabilityStatus: '',
    disabilityType: '',
    disabilityPercentage: '',
    stateOfDomicile: '',
    district: '',
    maritalStatus: '',
    email: '',
    mobile: '',
    servicePhase: 'Ex-Servicemen (ESM)',
    serviceBranch: '',
    rank: '',
    capfForce: '',
    armCorpsTrade: '',
    roleAppointment: '',
    totalServiceDuration: '',
    serviceYears: '',
    serviceMonths: '',
    militaryCourses: [],
    characterOnDischarge: '',
    specificSkills: [],
    otherSkill: '',
    highestQualification: '',
    completedDuringService: false,
    nccCertification: 'None',
    sportsAchievement: 'None',
    mathInClass12: false,
    heightCm: '',
    weightKg: '',
    chestCm: '',
    chestExpansion: '',
    vision: '',
    colourBlind: false,
    medicalCategory: 'SHAPE-1',
    physicalProficiency: 'Good',
    careerPreferences: [],
    relocation: 'Home State',
    englishComfort: 'Basic',
    financialGoals: [],
    sewaNidhiInterests: [],
    consent: false,
  });

  useEffect(() => {
    const fetchUser = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || null;
      setSessionUserId(userId);

      // Only offer to resume a saved draft if it explicitly belongs to this signed-in user.
      const existingDraft = loadDraft();
      if (existingDraft) {
        if (userId && existingDraft.userId === userId) {
          setDraftPrompt('pending');
        } else {
          // Stale or different user's draft — clear so a new user never inherits old data.
          clearDraft();
          setDraftPrompt(null);
        }
      }

      if (session?.user) {
        const safeEmail = isSyntheticPhoneEmail(session.user.email) ? '' : session.user.email;
        setFormData(prev => ({
          ...prev,
          fullName: session.user.user_metadata?.full_name || prev.fullName,
          email: safeEmail || prev.email,
        }));
      }

      if (userId && userId !== '00000000-0000-0000-0000-000000000000') {
        const { data: profile } = await supabase
          .from('user_profiles')
          .select('*')
          .eq('id', userId)
          .single();

        if (profile && profile.raw_profile_data) {
          const cleanData = Object.fromEntries(
            Object.entries(profile.raw_profile_data).map(([k, v]) => [k, v === null || v === undefined ? '' : v])
          );
          if (isSyntheticPhoneEmail(cleanData.email)) {
            cleanData.email = '';
          }
          if (cleanData.stateOfDomicile === 'J&K' || cleanData.stateOfDomicile === 'Jammu and Kashmir') {
            cleanData.stateOfDomicile = 'Jammu & Kashmir';
          }

          // Parse dateOfBirth into dobYear, dobMonth, dobDay if not present
          if (cleanData.dateOfBirth && (!cleanData.dobYear || !cleanData.dobMonth || !cleanData.dobDay)) {
            const dt = new Date(cleanData.dateOfBirth);
            if (!isNaN(dt.getTime())) {
              cleanData.dobYear = String(dt.getFullYear());
              cleanData.dobMonth = String(dt.getMonth() + 1).padStart(2, '0');
              cleanData.dobDay = String(dt.getDate()).padStart(2, '0');
            }
          }

          // Parse totalServiceDuration into serviceYears, serviceMonths if not present
          if (cleanData.totalServiceDuration && (!cleanData.serviceYears || !cleanData.serviceMonths)) {
            const mY = cleanData.totalServiceDuration.match(/(\d+)\s*y/i);
            const mM = cleanData.totalServiceDuration.match(/(\d+)\s*m/i);
            if (mY) cleanData.serviceYears = mY[1];
            if (mM) cleanData.serviceMonths = mM[1];
          }

          setFormData(prev => ({
            ...prev,
            ...cleanData,
            fullName: profile.full_name || cleanData.fullName || prev.fullName,
          }));
        }
      }
      setUserChecked(true);
    };
    fetchUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave whenever an answer changes, once the user & draft prompt are resolved.
  useEffect(() => {
    if (!userChecked || draftPrompt === 'pending' || !sessionUserId) return;
    saveDraft({ userId: sessionUserId, formData, currentStep });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, currentStep, draftPrompt, userChecked, sessionUserId]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => {
      const updates = { [name]: type === 'checkbox' ? checked : value };
      if (name === 'stateOfDomicile' && value !== prev.stateOfDomicile) {
        updates.district = '';
      }
      if (name === 'servicePhase' && value !== prev.servicePhase) {
        const wasCapf = prev.servicePhase === 'Paramilitary / CAPF';
        const isCapf = value === 'Paramilitary / CAPF';
        if (wasCapf !== isCapf) {
          updates.serviceBranch = '';
          updates.armCorpsTrade = '';
          updates.roleAppointment = '';
        }
      }
      if (name === 'serviceBranch' && value !== prev.serviceBranch) {
        updates.armCorpsTrade = '';
        updates.roleAppointment = '';
      }
      if (name === 'armCorpsTrade' && value !== prev.armCorpsTrade) {
        updates.roleAppointment = '';
      }
      return { ...prev, ...updates };
    });
  };

  const setField = (name, value) => handleChange({ target: { name, value, type: 'text' } });

  const handleMultiSelect = (name, val) => {
    setFormData(prev => {
      const current = prev[name];
      return current.includes(val)
        ? { ...prev, [name]: current.filter(i => i !== val) }
        : { ...prev, [name]: [...current, val] };
    });
  };

  const validateQuestion = (step) => {
    const d = formData;
    switch (step) {
      case 0: return !!d.fullName;
      case 1: return !!(d.dobDay && d.dobMonth && d.dobYear);
      case 2: return !!d.category;
      case 3: return !!d.disabilityStatus && (d.disabilityStatus === 'No' || (!!d.disabilityType && !!d.disabilityPercentage));
      case 4: return !!d.maritalStatus && !!d.gender;
      case 5: return !!d.stateOfDomicile;
      case 6: return true; // district — optional
      case 7: return !!d.email;
      case 8: return !!d.mobile;
      case 9: return !!d.serviceBranch && !!d.servicePhase;
      case 10: return !!d.armCorpsTrade;
      case 11: return !!d.roleAppointment;
      case 12: return d.serviceYears !== '' && d.serviceMonths !== '';
      case 13: return !!d.characterOnDischarge;
      case 14: return true; // specificSkills — optional but valuable
      case 15: return !!d.highestQualification;
      case 16: return true; // NCC — optional
      case 17: return true; // math/computer in class 12 — optional (always has a default boolean)
      case 18: return true; // sportsAchievement — optional
      case 19: return !!(d.heightCm && d.weightKg && d.chestCm && d.chestExpansion);
      case 20: return d.careerPreferences.length > 0;
      case 21: return !!d.relocation; // always has a default
      case 22: return !!d.englishComfort; // always has a default
      case 23: return true; // interests — optional
      case 24: return d.consent;
      default: return true;
    }
  };

  const goNext = () => {
    if (!validateQuestion(currentStep)) return;
    if (currentStep === TOTAL_STEPS - 1) {
      handleSubmit();
      return;
    }
    setCurrentStep(s => s + 1);
    window.scrollTo(0, 0);
  };

  const goBack = () => {
    if (currentStep === 0) return;
    setCurrentStep(s => s - 1);
    window.scrollTo(0, 0);
  };

  const handleSubmit = async () => {
    if (!formData.consent) return;

    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      const dob = (formData.dobYear && formData.dobMonth && formData.dobDay)
        ? `${formData.dobYear}-${String(formData.dobMonth).padStart(2, '0')}-${String(formData.dobDay).padStart(2, '0')}`
        : (formData.dateOfBirth ? formData.dateOfBirth.split('T')[0] : null);

      const dur = (formData.serviceYears !== '' || formData.serviceMonths !== '')
        ? `${formData.serviceYears || 0} years ${formData.serviceMonths || 0} months`
        : (formData.totalServiceDuration || '4 years 0 months');

      const recommendResponse = await axios.post('/api/profile/recommend?topN=10', {
        ...formData,
        dateOfBirth: dob,
        totalServiceDuration: dur,
        priorityTracks: formData.careerPreferences || [],
        heightCm: parseInt(formData.heightCm) || 170,
        weightKg: formData.weightKg ? parseInt(formData.weightKg) : null,
        chestCm: formData.chestCm ? parseInt(formData.chestCm) : null,
        chestExpansion: formData.chestExpansion ? parseInt(formData.chestExpansion) : null,
      }, {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      });

      if (!recommendResponse.data.ok) throw new Error(recommendResponse.data.error || 'Failed to get recommendations');

      clearDraft();
      if (session?.user?.id) {
        try {
          localStorage.removeItem(`veernxt_cv_draft_${session.user.id}`);
        } catch (_) {}
      }
      navigate('/profiling/results', { state: recommendResponse.data });
    } catch (error) {
      console.error('Error submitting profile:', error);
      alert('Error: ' + (error.response?.data?.error || error.message));
    } finally {
      setLoading(false);
    }
  };

  const insights = getProfilingInsights(formData);

  const renderQuestion = () => {
    const d = formData;

    switch (currentStep) {
      case 0:
        return (
          <input className="vx-field" type="text" name="fullName" value={d.fullName} onChange={handleChange}
            placeholder="Your full name" autoComplete="name" autoFocus />
        );

      case 1: {
        const currentYear = new Date().getFullYear();
        const yearOptions = [];
        for (let y = currentYear - 18; y >= currentYear - 50; y--) yearOptions.push({ value: String(y), label: String(y) });
        const monthOptions = [
          { value: '01', label: 'January' }, { value: '02', label: 'February' }, { value: '03', label: 'March' },
          { value: '04', label: 'April' }, { value: '05', label: 'May' }, { value: '06', label: 'June' },
          { value: '07', label: 'July' }, { value: '08', label: 'August' }, { value: '09', label: 'September' },
          { value: '10', label: 'October' }, { value: '11', label: 'November' }, { value: '12', label: 'December' },
        ];
        const dayOptions = [...Array(31).keys()].map(i => ({ value: String(i + 1).padStart(2, '0'), label: String(i + 1) }));
        return (
          <div className="pf-inline-3">
            <Select name="dobDay" value={d.dobDay} onChange={handleChange} placeholder="Day" options={dayOptions} />
            <Select name="dobMonth" value={d.dobMonth} onChange={handleChange} placeholder="Month" options={monthOptions} />
            <Select name="dobYear" value={d.dobYear} onChange={handleChange} placeholder="Year" options={yearOptions} />
          </div>
        );
      }

      case 2:
        return (
          <ChoiceGroup columns={3} value={d.category} onChange={(v) => setField('category', v)}
            options={['General', 'OBC', 'SC', 'ST', 'EWS'].map(c => ({ value: c, label: c }))} />
        );

      case 3:
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <ChoiceGroup columns={2} value={d.disabilityStatus} onChange={(v) => setField('disabilityStatus', v)}
              options={['No', 'Yes'].map(o => ({ value: o, label: o }))} />
            {d.disabilityStatus === 'Yes' && (
              <>
                <div>
                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Type of disability</p>
                  <ChoiceGroup columns={2} value={d.disabilityType} onChange={(v) => setField('disabilityType', v)}
                    options={['Locomotor', 'Visual', 'Hearing', 'Intellectual', 'Multiple', 'Other'].map(t => ({ value: t, label: t }))} />
                </div>
                <div>
                  <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Certified disability percentage</p>
                  <ChoiceGroup columns={3} value={d.disabilityPercentage} onChange={(v) => setField('disabilityPercentage', v)}
                    options={['40-49%', '50-69%', '70-100%'].map(p => ({ value: p, label: p }))} />
                </div>
              </>
            )}
          </div>
        );

      case 4:
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Gender</p>
              <ChoiceGroup columns={3} value={d.gender} onChange={(v) => setField('gender', v)}
                options={['Male', 'Female', 'Other'].map(g => ({ value: g, label: g }))} />
            </div>
            <div>
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Marital Status</p>
              <ChoiceGroup columns={2} value={d.maritalStatus} onChange={(v) => setField('maritalStatus', v)}
                options={['Single', 'Married'].map(m => ({ value: m, label: m }))} />
            </div>
          </div>
        );

      case 5:
        return (
          <Select name="stateOfDomicile" value={d.stateOfDomicile} onChange={handleChange} searchable
            placeholder="Start typing your state…" options={Object.keys(STATE_DISTRICTS).sort().map(s => ({ value: s, label: s }))} />
        );

      case 6:
        return d.stateOfDomicile && STATE_DISTRICTS[d.stateOfDomicile] ? (
          <Select name="district" value={d.district} onChange={handleChange} searchable
            placeholder="Start typing your district…" options={STATE_DISTRICTS[d.stateOfDomicile].map(dist => ({ value: dist, label: dist }))} />
        ) : (
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>No district list available for {d.stateOfDomicile || 'this state'} — you can skip this.</p>
        );

      case 7:
        return (
          <input className="vx-field" type="email" name="email" value={d.email} onChange={handleChange}
            placeholder="you@example.com" autoComplete="email" />
        );

      case 8:
        return (
          <input className="vx-field" type="tel" inputMode="tel" name="mobile" value={d.mobile} onChange={handleChange}
            placeholder="10-digit mobile number" autoComplete="tel" />
        );

      case 9: {
        const isParamilitaryPhase = d.servicePhase === 'Paramilitary / CAPF';
        const isEsmPhase = d.servicePhase === 'Ex-Servicemen (ESM)';
        const branchOptions = isParamilitaryPhase
          ? CAPF_FORCES.map(f => ({ value: f.fullName, label: f.fullName }))
          : isEsmPhase
            ? ['Indian Army', 'Indian Navy', 'Indian Air Force', ICG_FORCE.fullName].map(s => ({ value: s, label: s }))
            : ['Indian Army', 'Indian Navy', 'Indian Air Force'].map(s => ({ value: s, label: s }));
        const selForce = isParamilitaryPhase
          ? CAPF_FORCES.find(f => f.fullName === d.serviceBranch || f.key === d.serviceBranch)
          : d.serviceBranch === ICG_FORCE.fullName
            ? ICG_FORCE
            : null;
        const icgRanks = ['Navik (General Duty)', 'Navik (Domestic Branch)', 'Yantrik', 'Uttam Navik', 'Pradhan Navik', 'Adhikari', 'Uttam Adhikari', 'Pradhan Adhikari', 'Assistant Commandant', 'Deputy Commandant', 'Commandant'];
        const esmRankList = d.serviceBranch === ICG_FORCE.fullName
          ? icgRanks
          : (RANK_OPTIONS[d.serviceBranch] || []).filter((r) => !/agniveer/i.test(r));

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Service Status / Phase</p>
              <ChoiceGroup columns={2} value={d.servicePhase} onChange={(v) => setField('servicePhase', v)}
                options={[
                  { value: 'Agniveer', label: 'Agniveer' },
                  { value: 'Ex-Servicemen (ESM)', label: 'Ex-Servicemen (ESM)' },
                  { value: 'Paramilitary / CAPF', label: 'Paramilitary / CAPF' },
                  { value: 'Serving Personnel', label: 'Serving (Pre-Release / Transitioning)' },
                ]} />
            </div>
            <div>
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Service Branch</p>
              <ChoiceGroup columns={2} value={d.serviceBranch} onChange={(v) => setField('serviceBranch', v)}
                options={branchOptions} />
              {selForce && (
                <div style={{
                  marginTop: '0.75rem',
                  padding: '10px 14px',
                  background: 'rgba(15, 58, 26, 0.05)',
                  border: '1px solid rgba(15, 58, 26, 0.18)',
                  borderRadius: '8px',
                  fontSize: '0.82rem',
                  color: 'var(--c-brand, #0F3A1A)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{selForce.fullName}</strong>
                    <span style={{ fontSize: '0.72rem', background: '#0F3A1A', color: '#fff', padding: '2px 8px', borderRadius: '10px', fontWeight: 600 }}>
                      {selForce.badge}
                    </span>
                  </div>
                  <span style={{ color: 'var(--c-ink-3, #475569)', fontSize: '0.78rem', lineHeight: '1.4' }}>
                    {selForce.summary}
                  </span>
                </div>
              )}
            </div>
            {isEsmPhase && (
              <div>
                <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Rank Held (Ex-Serviceman)</p>
                {esmRankList.length > 0 ? (
                  <Select
                    name="rank"
                    value={d.rank}
                    onChange={handleChange}
                    searchable
                    placeholder="Select your rank at release…"
                    options={esmRankList.map((r) => ({ value: r, label: r }))}
                  />
                ) : (
                  <input
                    className="vx-field"
                    type="text"
                    name="rank"
                    value={d.rank}
                    onChange={handleChange}
                    placeholder="Enter your rank at release (e.g. Havildar, Petty Officer, Sergeant)"
                  />
                )}
              </div>
            )}
          </div>
        );
      }

      case 10: {
        const isParamilitary = d.servicePhase === 'Paramilitary / CAPF' || d.serviceBranch === ICG_FORCE.fullName || CAPF_FORCES.some(f => f.fullName === d.serviceBranch || f.key === d.serviceBranch);
        let availableArms = d.serviceBranch
          ? [...new Set(designationsData.designations.filter(x => x.service === d.serviceBranch).map(x => x.arm_corps))]
          : [];
        if (isParamilitary && availableArms.length === 0) {
          availableArms = getCapfBranches(d.serviceBranch);
        }

        return (
          <Select
            name="armCorpsTrade"
            value={d.armCorpsTrade}
            onChange={handleChange}
            searchable
            placeholder={isParamilitary ? `Start typing your branch/wing in ${d.serviceBranch || 'your force'}…` : 'Start typing your arm/corps…'}
            options={availableArms.map(arm => ({ value: arm, label: arm }))}
          />
        );
      }

      case 11: {
        const isParamilitary = d.servicePhase === 'Paramilitary / CAPF' || d.serviceBranch === ICG_FORCE.fullName || CAPF_FORCES.some(f => f.fullName === d.serviceBranch || f.key === d.serviceBranch);
        let availableRoles = d.armCorpsTrade
          ? designationsData.designations
              .filter(x => x.service === d.serviceBranch && x.arm_corps === d.armCorpsTrade)
              .map(x => x.trade)
          : [];
        if (isParamilitary && availableRoles.length === 0 && d.armCorpsTrade) {
          availableRoles = getCapfTrades(d.serviceBranch, d.armCorpsTrade);
        }

        return (
          <Select
            name="roleAppointment"
            value={d.roleAppointment}
            onChange={handleChange}
            searchable
            placeholder={isParamilitary ? `Start typing your role/trade in ${d.armCorpsTrade || 'your branch'}…` : 'Start typing your role/appointment…'}
            options={availableRoles.map(role => ({ value: role, label: role }))}
          />
        );
      }

      case 12:
        return (
          <div className="pf-inline-2">
            <Select name="serviceYears" value={d.serviceYears} onChange={handleChange} placeholder="Years"
              options={[...Array(35).keys()].map(y => ({ value: y.toString(), label: `${y} years` }))} />
            <Select name="serviceMonths" value={d.serviceMonths} onChange={handleChange} placeholder="Months"
              options={[...Array(12).keys()].map(m => ({ value: m.toString(), label: `${m} months` }))} />
          </div>
        );

      case 13:
        return (
          <ChoiceGroup columns={1} value={d.characterOnDischarge} onChange={(v) => setField('characterOnDischarge', v)}
            options={['Exemplary', 'Very Good', 'Good'].map(c => ({ value: c, label: c }))} />
        );

      case 14:
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <MultiChoiceGroup columns={1} values={d.specificSkills} onToggle={(v) => handleMultiSelect('specificSkills', v)}
              options={TRI_SERVICE_SKILLS} />
            {d.specificSkills.includes('Other') && (
              <div>
                <p style={{ margin: '0.5rem 0 0.35rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Specify Other Skills</p>
                <input
                  className="vx-field"
                  type="text"
                  name="otherSkill"
                  value={d.otherSkill || ''}
                  onChange={handleChange}
                  placeholder="Enter your additional trade/skills..."
                  autoFocus
                />
              </div>
            )}
          </div>
        );

      case 15:
        return (
          <ChoiceGroup columns={2} value={d.highestQualification} onChange={(v) => setField('highestQualification', v)}
            options={['Class 10', 'Class 12', 'Graduate', 'Post-Graduate'].map(q => ({ value: q, label: q }))} />
        );

      case 16:
        return (
          <ChoiceGroup columns={2} value={d.nccCertification} onChange={(v) => setField('nccCertification', v)}
            options={['None', 'A Certificate', 'B Certificate', 'C Certificate'].map(c => ({ value: c, label: c }))} />
        );

      case 17:
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Did you study Mathematics in Class 12?</p>
              <ChoiceGroup columns={2} value={d.mathInClass12 === true ? 'Yes' : d.mathInClass12 === false ? 'No' : ''}
                onChange={(v) => setField('mathInClass12', v === 'Yes')}
                options={[
                  { value: 'Yes', label: 'Yes, I had Maths' },
                  { value: 'No', label: 'No / Not applicable' },
                ]} />
            </div>
          </div>
        );

      case 18:
        return (
          <ChoiceGroup columns={2} value={d.sportsAchievement} onChange={(v) => setField('sportsAchievement', v)}
            options={[
              { value: 'None', label: 'None' },
              { value: 'District', label: 'District level' },
              { value: 'State', label: 'State level' },
              { value: 'National', label: 'National level' },
              { value: 'International/Services', label: 'International / Services' },
            ]} />
        );

      case 19:
        return (
          <div className="pf-vitals-grid">
            <div className="pf-vitals-field">
              <label htmlFor="pf-height">Height (cm)</label>
              <input id="pf-height" className="vx-field" type="number" inputMode="numeric" min="140" max="220" name="heightCm" value={d.heightCm} onChange={handleChange} placeholder="e.g. 172" />
            </div>
            <div className="pf-vitals-field">
              <label htmlFor="pf-weight">Weight (kg)</label>
              <input id="pf-weight" className="vx-field" type="number" inputMode="numeric" min="40" max="150" name="weightKg" value={d.weightKg} onChange={handleChange} placeholder="e.g. 68" />
            </div>
            <div className="pf-vitals-field">
              <label htmlFor="pf-chest">Chest (cm)</label>
              <input id="pf-chest" className="vx-field" type="number" inputMode="numeric" min="60" max="130" name="chestCm" value={d.chestCm} onChange={handleChange} placeholder="e.g. 90" />
            </div>
            <div className="pf-vitals-field">
              <label htmlFor="pf-expansion">Chest expansion (cm)</label>
              <input id="pf-expansion" className="vx-field" type="number" inputMode="numeric" min="0" max="20" name="chestExpansion" value={d.chestExpansion} onChange={handleChange} placeholder="e.g. 5" />
            </div>
          </div>
        );

      case 20:
        return (
          <MultiChoiceGroup columns={2} values={d.careerPreferences} onToggle={(v) => handleMultiSelect('careerPreferences', v)}
            options={CAREER_TRACK_OPTIONS} />
        );

      case 21:
        return (
          <ChoiceGroup columns={1} value={d.relocation} onChange={(v) => setField('relocation', v)}
            options={[
              { value: 'Home State', label: 'Home state only — I want to stay within my home state' },
              { value: 'Home State & Neighbors', label: 'Home state & neighboring states' },
              { value: 'Anywhere in India', label: 'Anywhere in India — open to all national opportunities' },
            ]} />
        );

      case 22:
        return (
          <ChoiceGroup columns={1} value={d.englishComfort} onChange={(v) => setField('englishComfort', v)}
            options={[
              { value: 'Basic', label: 'Basic — I can read simple notices in English' },
              { value: 'Intermediate', label: 'Intermediate — I can write and speak reasonably well' },
              { value: 'Fluent', label: 'Fluent — I am fully comfortable in written and spoken English' },
            ]} />
        );

      case 23:
        return (
          <MultiChoiceGroup columns={1} values={d.financialGoals?.length ? d.financialGoals : d.sewaNidhiInterests} onToggle={(v) => {
            handleMultiSelect('financialGoals', v);
            handleMultiSelect('sewaNidhiInterests', v);
          }}
            options={FINANCIAL_GOALS_OPTIONS} />
        );

      case 24: {
        const isParamilitary = d.servicePhase === 'Paramilitary / CAPF' || d.serviceBranch === ICG_FORCE.fullName || CAPF_FORCES.some(f => f.fullName === d.serviceBranch || f.key === d.serviceBranch);
        return (
          <div>
            <div className="pf-summary-card">
              <p><strong>Name:</strong> {d.fullName || '—'}</p>
              <p><strong>Service branch:</strong> {d.serviceBranch || '—'}</p>
              <p><strong>{isParamilitary ? 'Branch / Wing:' : 'Arm / Corps:'}</strong> {d.armCorpsTrade || '—'}</p>
              <p><strong>{isParamilitary ? 'Trade / Specialisation:' : 'Role / Trade:'}</strong> {d.roleAppointment || '—'}</p>
              <p><strong>Qualification:</strong> {d.highestQualification || '—'}</p>
              <p><strong>English Comfort:</strong> {d.englishComfort || '—'}</p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowFullApplication(true)} style={{ marginBottom: '1.25rem' }}>
              View full application
            </Button>
            <label className="pf-consent">
              <input type="checkbox" name="consent" checked={d.consent} onChange={handleChange} />
              <span>I confirm all the information I've provided is accurate.</span>
            </label>
          </div>
        );
      }

      default:
        return null;
    }
  };

  if (draftPrompt === 'pending') {
    return (
      <div className="pf-draft-prompt">
        <div className="pf-draft-card">
          <h2>Welcome back</h2>
          <p>We saved your progress from last time. Pick up where you left off, or start fresh.</p>
          <div className="pf-draft-actions">
            <Button variant="secondary" onClick={() => { clearDraft(); setDraftPrompt(null); }}>Start fresh</Button>
            <Button onClick={() => {
              const draft = loadDraft();
              if (draft?.formData) setFormData(prev => ({ ...prev, ...draft.formData }));
              if (typeof draft?.currentStep === 'number') setCurrentStep(draft.currentStep);
              setDraftPrompt(null);
            }}>
              Resume my profile
            </Button>
          </div>
        </div>
        <style>{`
          .pf-draft-prompt { min-height: 70vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; }
          .pf-draft-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-md); box-shadow: var(--shadow-2); padding: 2rem; max-width: 420px; text-align: center; }
          .pf-draft-card h2 { margin: 0 0 0.5rem; font-size: 1.3rem; }
          .pf-draft-card p { color: var(--text-secondary); margin: 0 0 1.5rem; font-size: 0.9rem; }
          .pf-draft-actions { display: flex; gap: 0.75rem; justify-content: center; }
        `}</style>
      </div>
    );
  }

  return (
    <div style={{ background: 'var(--ios-bg)', minHeight: '100%' }}>
      <div className="pf-hero">
        <h1>Career Profiling</h1>
        <p>A few focused questions — we'll surface what we're learning as you go, then match you against every eligible exam.</p>
      </div>

      <GuidedStep
        stages={STAGES}
        activeStageId={QUESTION_STAGE[currentStep]}
        stepNumber={currentStep + 1}
        totalSteps={TOTAL_STEPS}
        title={
          currentStep === 10 && formData.servicePhase === 'Paramilitary / CAPF'
            ? 'Which arm/corps/branch/wing/cadre were you part of?'
            : currentStep === 11 && formData.servicePhase === 'Paramilitary / CAPF'
            ? 'What was your role/appointment/trade/specialisation?'
            : QUESTION_TITLES[currentStep]
        }
        helpText={
          currentStep === 10 && formData.servicePhase === 'Paramilitary / CAPF'
            ? `This narrows down to the branches/wings that exist within ${formData.serviceBranch || 'your force'}.`
            : currentStep === 11 && formData.servicePhase === 'Paramilitary / CAPF'
            ? `This is filtered to roles and trades that exist within ${formData.armCorpsTrade || 'your branch'}.`
            : QUESTION_HELP[currentStep]
        }
        insights={insights}
        onBack={goBack}
        backDisabled={currentStep === 0}
        onNext={goNext}
        nextDisabled={!validateQuestion(currentStep) || (currentStep === TOTAL_STEPS - 1 && loading)}
        nextLabel={currentStep === TOTAL_STEPS - 1 ? (loading ? 'Submitting…' : 'Complete profile') : 'Continue'}
        loading={currentStep === TOTAL_STEPS - 1 && loading}
      >
        {renderQuestion()}
      </GuidedStep>

      {showFullApplication && (
        <Sheet open={showFullApplication} onClose={() => setShowFullApplication(false)} title="Your application so far" maxWidth="700px">
          <ApplicationSummary d={formData} />
        </Sheet>
      )}

      <style>{`
        .pf-hero { max-width: 920px; margin: 0 auto; padding: 2rem 1.25rem 0; }
        .pf-hero h1 { font-size: 1.75rem; font-weight: 800; color: var(--ios-text); margin: 0 0 0.35rem; letter-spacing: -0.01em; }
        .pf-hero p { color: var(--text-secondary); margin: 0; font-size: 0.95rem; }

        .vx-field {
          width: 100%;
          padding: 0.85rem 1rem;
          border-radius: var(--radius-sm);
          border: 1px solid var(--vx-border, #64748b);
          background: var(--c-bg-0, white);
          color: var(--c-ink-1, #0f172a);
          outline: none;
          font-family: inherit;
          font-size: 16px;
          box-sizing: border-box;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .vx-field:hover:not(:focus) { --vx-border: #334155; }
        .vx-field:focus { --vx-border: var(--ios-olive); box-shadow: 0 0 0 3px rgba(75,107,50,0.18); }

        .pf-inline-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
        .pf-inline-3 { display: grid; grid-template-columns: 1fr 1.3fr 1fr; gap: 0.75rem; }
        @media (max-width: 480px) { .pf-inline-3 { grid-template-columns: 1fr; } }

        .pf-vitals-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
        .pf-vitals-field label { display: block; font-size: 0.8rem; font-weight: 600; color: var(--c-ink-2, #334155); margin-bottom: 0.35rem; }

        .pf-summary-card { background: var(--surface-alt); border-radius: var(--radius-sm); padding: 1.25rem; margin-bottom: 1rem; }
        .pf-summary-card p { margin: 0 0 0.4rem; font-size: 0.9rem; }
        .pf-summary-card p:last-child { margin-bottom: 0; }

        .pf-consent {
          display: flex;
          align-items: flex-start;
          gap: 0.75rem;
          cursor: pointer;
          background: rgba(75,107,50,0.05);
          padding: 1rem;
          border-radius: var(--radius-sm);
        }
        .pf-consent input { margin-top: 0.2rem; }
        .pf-consent span { font-size: 0.9rem; font-weight: 600; }
      `}</style>
    </div>
  );
};

const QUESTION_TITLES = [
  "What's your full name?",                        // 0
  'When were you born?',                            // 1
  'Which reservation category do you belong to?',  // 2
  'Do you have a disability (PwD)?',               // 3
  "What's your gender and marital status?",        // 4
  "What's your state of domicile?",                // 5
  'Which district?',                               // 6
  "What's your email address?",                    // 7
  "What's your mobile number?",                    // 8
  'Service status and branch of service',          // 9
  'Which arm or corps were you part of?',          // 10
  'What was your role or appointment?',            // 11
  'How long did you serve?',                       // 12
  'What was your character on discharge?',         // 13
  'Which skills did you use during your service?', // 14 (Q15)
  "What's your highest qualification?",            // 15
  'Do you hold an NCC certification?',             // 16
  'Did you study Maths or Computer Science in Class 12?', // 17 (NEW)
  'Did you represent in sports?',                  // 18
  'A few physical fitness details',                // 19
  'Which career tracks attract you most?',         // 20
  'Where are you open to relocating for a job?',   // 21
  'How comfortable are you in English?',           // 22 (NEW)
  'What do you plan to do with your post-service funds and what are your financial goals?', // 23 (Q24)
  'Review and confirm',                            // 24
];

const QUESTION_HELP = [
  'This is how your name will appear on your VeerNXT profile.',
  undefined,
  'Used only to check eligibility for reservation-based exam quotas.',
  'PwD candidates get benefits like relaxed age/physical limits and reserved vacancies on many exams — this is used only to check that eligibility.',
  'Used to determine eligibility criteria and physical standard requirements for uniformed and civilian posts.',
  "We'll flag exams that give preference to your home state.",
  'Optional — helps narrow domicile-based eligibility further.',
  "We'll use this to keep you updated on your matches.",
  'Used for OTP-based account recovery and updates.',
  'Select whether you are an Agniveer, regular Ex-Serviceman (ESM), Paramilitary veteran, or serving personnel planning transition before retirement.',
  'This narrows down to the arms/corps that exist within your branch.',
  'This is filtered to roles that exist within your arm/corps.',
  'Total time in service — a strong signal on many exams.',
  undefined,
  'Select all that apply. If you have skills not listed here, select Other and specify.',
  undefined,
  'Optional — NCC certification is a small scoring bonus on many exams.',
  'Optional — having Maths or Computer Science in Class 12 opens certain technical and banking exams and can improve your score.',
  'Optional — sports representation is a meaningful bonus for police, defence, and railways exams.',
  'These map against physical eligibility standards for specific exams.',
  'Select every track you would seriously consider — the more, the better we can match you.',
  "Select your geographical preference. We no longer limit results by district so you see all eligible state and national opportunities.",
  'This affects your score on banking exams (Officer vs Clerk track), civil services, and any English-intensive role — be honest for the most accurate match.',
  'Select all that apply — your answers will personalize your financial guidance and corpus allocation plan.',
  "Take one last look before we calculate your VeerScore and matches.",
];

function ApplicationSummarySection({ title, rows }) {
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '1.25rem' }}>
      <h4 style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--ios-olive)', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 0.85rem' }}>{title}</h4>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '0.85rem' }}>
        {rows.map(([label, value]) => (
          <div key={label}>
            <div style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--c-ink-4, #64748b)', textTransform: 'uppercase' }}>{label}</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--c-ink-1, #0f172a)' }}>{value || '—'}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ApplicationSummary({ d }) {
  const allSkills = [...(d.specificSkills || [])];
  if (d.otherSkill) allSkills.push(`Other: ${d.otherSkill}`);
  const goals = (d.financialGoals?.length ? d.financialGoals : d.sewaNidhiInterests) || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <ApplicationSummarySection title="Identity" rows={[
        ['Full name', d.fullName],
        ['Date of birth', d.dobDay && d.dobMonth && d.dobYear ? `${d.dobDay}-${d.dobMonth}-${d.dobYear}` : ''],
        ['Gender', d.gender],
        ['Category', d.category],
        ['Disability (PwD)', d.disabilityStatus === 'Yes' ? `${d.disabilityType || '—'}, ${d.disabilityPercentage || '—'}` : d.disabilityStatus],
        ['Marital status', d.maritalStatus],
        ['State of domicile', d.stateOfDomicile],
        ['District', d.district],
        ['Email', d.email],
        ['Mobile', d.mobile],
      ]} />
      <ApplicationSummarySection title="Service record" rows={[
        ['Service status / phase', d.servicePhase],
        ['Service branch', d.serviceBranch],
        ['Arm / Corps / Trade', d.armCorpsTrade],
        ['Role / Appointment', d.roleAppointment],
        ['Service duration', (d.serviceYears || d.serviceMonths) ? `${d.serviceYears || 0} years, ${d.serviceMonths || 0} months` : ''],
        ['Character on discharge', d.characterOnDischarge],
      ]} />
      <ApplicationSummarySection title="Academics" rows={[
        ['Highest qualification', d.highestQualification],
        ['NCC certification', d.nccCertification],
        ['Sports achievement', d.sportsAchievement !== 'None' ? d.sportsAchievement : 'None'],
      ]} />
      <ApplicationSummarySection title="Skills" rows={[
        ['Specific skills', allSkills.length ? allSkills.join(', ') : 'None selected'],
      ]} />
      <ApplicationSummarySection title="Physical" rows={[
        ['Height', d.heightCm ? `${d.heightCm} cm` : ''],
        ['Weight', d.weightKg ? `${d.weightKg} kg` : ''],
        ['Chest', d.chestCm && d.chestExpansion ? `${d.chestCm} cm (+${d.chestExpansion} cm expansion)` : ''],
      ]} />
      <ApplicationSummarySection title="Career & interests" rows={[
        ['Career preferences', d.careerPreferences?.length ? d.careerPreferences.join(', ') : ''],
        ['Relocation preference', d.relocation],
        ['Post-service goals', goals.length ? goals.join(', ') : 'None selected'],
      ]} />
    </div>
  );
}

export default Profiling;

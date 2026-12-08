import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSeo } from '../lib/useSeo';
import {
  QUESTIONS,
  AMOUNT_OPTIONS,
  PROFILES,
  FIVE_LAWS,
  GOLDEN_RULES,
  getProfile,
  getAllocation,
  formatINR,
  buildWhatsAppLink,
} from '../data/financialProfiles';
import {
  ShieldCheck,
  Shield,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  RefreshCw,
  CheckCircle,
  CheckCircle2,
  AlertTriangle,
  MessageCircle,
  MessageSquare,
  Landmark,
  Building2,
  TrendingUp,
  Award,
  Download,
  Sparkles,
  Target,
  Heart,
  XCircle,
  MapPin,
  Phone,
  Mail,
  Map,
  BookOpen,
  Briefcase,
  Users,
  FileText,
} from 'lucide-react';
import './FinancialGuidance.css';
import FinancialServicesSuite from '../components/finance/FinancialServicesSuite';
import GoalPlanningSuite from '../components/finance/GoalPlanningSuite';
import FinancialPlanningSuite from '../components/finance/FinancialPlanningSuite';
import AiFinancialCoach from '../components/finance/AiFinancialCoach';

// ─── Phase Constants ────────────────────────────────────────────
const PHASE = {
  LANDING: 'landing',
  QUIZ: 'quiz',
  RESULT: 'result',
  SUBMITTED: 'submitted',
  PORTAL: 'portal',
};

const FinancialGuidance = () => {
  const [phase, setPhase] = useState(PHASE.LANDING);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [corpusAmount, setCorpusAmount] = useState(null);
  const [profileKey, setProfileKey] = useState(null);
  const [allocation, setAllocation] = useState(null);
  const [userName, setUserName] = useState('Veteran');
  const [userPhone, setUserPhone] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userId, setUserId] = useState(null);
  const [saving, setSaving] = useState(false);

  useSeo({
    title: 'Financial Guidance for Ex-Servicemen',
    description: 'Personalized financial planning, corpus allocation, and investment guidance to help veterans and Veterans secure their second career.',
    path: '/financial-guidance',
  });

  // Load user profile from Supabase session
  useEffect(() => {
    const loadUser = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setUserId(session.user.id);
          setUserEmail(session.user.email || '');

          const { data: profile } = await supabase
            .from('user_profiles')
            .select('full_name, mobile')
            .eq('id', session.user.id)
            .single();

          if (profile) {
            setUserName(profile.full_name || 'Veteran');
            setUserPhone(profile.mobile || '');
          }
        }
      } catch (err) {
        console.error('Error loading user profile:', err);
      }
    };
    loadUser();
  }, []);

  useEffect(() => {
    const handleAnchorClick = (e) => {
      const anchor = e.target.closest('a[href^="#"]');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      const targetId = href.slice(1);

      e.preventDefault();
      if (phase !== PHASE.LANDING) {
        setPhase(PHASE.LANDING);
      }

      setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) {
          const headerOffset = 80;
          const elementPosition = el.getBoundingClientRect().top;
          const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
          window.scrollTo({
            top: offsetPosition,
            behavior: 'smooth'
          });
        }
      }, 50);
    };

    document.addEventListener('click', handleAnchorClick);
    return () => document.removeEventListener('click', handleAnchorClick);
  }, [phase]);

  const scrollToQuiz = () => {
    setTimeout(() => {
      const el = document.getElementById('quiz-section');
      if (el) {
        const headerOffset = 80;
        const elementPosition = el.getBoundingClientRect().top;
        const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
        window.scrollTo({
          top: offsetPosition,
          behavior: 'smooth'
        });
      }
    }, 50);
  };

  // ─── Handlers ─────────────────────────────────────────────────
  const startQuiz = () => {
    setPhase(PHASE.QUIZ);
    setStep(0);
    setAnswers({});
    setCorpusAmount(null);
    setProfileKey(null);
    setAllocation(null);
    scrollToQuiz();
  };

  const selectOption = (qid, key) => {
    setAnswers(prev => ({ ...prev, [qid]: key }));
  };

  const selectAmount = (val) => {
    setCorpusAmount(val);
  };

  const nextStep = () => {
    if (step < QUESTIONS.length - 1) {
      setStep(s => s + 1);
    }
  };

  const prevStep = () => {
    if (step > 0) {
      setStep(s => s - 1);
    }
  };

  const finishQuiz = () => {
    if (!corpusAmount) return;
    const pKey = getProfile(answers);
    const alloc = getAllocation(pKey, corpusAmount, answers);
    setProfileKey(pKey);
    setAllocation(alloc);
    setPhase(PHASE.RESULT);
    scrollToQuiz();
  };

  const restartQuiz = () => {
    setPhase(PHASE.LANDING);
    setStep(0);
    setAnswers({});
    setCorpusAmount(null);
    setProfileKey(null);
    setAllocation(null);
    scrollToQuiz();
  };

  // Save to Supabase + open WhatsApp
  const handleConsultantHandoff = useCallback(async () => {
    setSaving(true);
    try {
      // Save to Supabase (best-effort, don't block WhatsApp)
      if (userId) {
        await supabase.from('financial_profiles').insert({
          user_id: userId,
          user_name: userName,
          user_email: userEmail,
          user_phone: userPhone,
          answers,
          profile_key: profileKey,
          profile_name: PROFILES[profileKey]?.name || '',
          corpus_amount: corpusAmount,
          allocation: allocation?.items || [],
        }).then(({ error }) => {
          if (error) console.warn('Supabase save warning:', error.message);
        });
      }

      // Build WhatsApp link and open
      const waLink = buildWhatsAppLink({
        userName,
        userPhone,
        profileKey,
        profileName: PROFILES[profileKey]?.name || '',
        corpusAmount,
        allocation,
        answers,
      });

      window.open(waLink, '_blank');
      setPhase(PHASE.SUBMITTED);
    } catch (err) {
      console.error('Handoff error:', err);
      // Still open WhatsApp even if Supabase fails
      const waLink = buildWhatsAppLink({
        userName,
        userPhone,
        profileKey,
        profileName: PROFILES[profileKey]?.name || '',
        corpusAmount,
        allocation,
        answers,
      });
      window.open(waLink, '_blank');
      setPhase(PHASE.SUBMITTED);
    } finally {
      setSaving(false);
    }
  }, [userId, userName, userEmail, userPhone, answers, profileKey, corpusAmount, allocation]);

  // Print-friendly PDF download
  const handleDownload = () => {
    window.print();
  };

  const currentQuestion = QUESTIONS[step];
  const profile = profileKey ? PROFILES[profileKey] : null;

  // ─── RENDER: PORTAL ──────────────────────────────────────────
  if (phase === PHASE.PORTAL) {
    return (
      <div className="finance-site-root">
        <ClientNavbar onGoPortal={() => setPhase(PHASE.PORTAL)} onGoLanding={() => setPhase(PHASE.LANDING)} isPortalView />
        <InvestorPortal onBack={() => setPhase(PHASE.LANDING)} />
        <ClientFooter />
        <FinancialGuidanceStyles />
      </div>
    );
  }

  // ─── RENDER: MAIN GUIDANCE PAGE WITH EMBEDDED QUIZ/RESULT ────
  return (
    <div className="finance-site-root">
      <ClientNavbar
        onGoPortal={() => { setPhase(PHASE.PORTAL); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        onGoLanding={() => { setPhase(PHASE.LANDING); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
      />
      <ClientLandingPage
        onStartQuiz={startQuiz}
        onGoPortal={() => { setPhase(PHASE.PORTAL); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        phase={phase}
        setPhase={setPhase}
        step={step}
        nextStep={nextStep}
        prevStep={prevStep}
        selectOption={selectOption}
        selectAmount={selectAmount}
        answers={answers}
        corpusAmount={corpusAmount}
        finishQuiz={finishQuiz}
        restartQuiz={restartQuiz}
        profile={profile}
        allocation={allocation}
        userName={userName}
        setUserName={setUserName}
        userPhone={userPhone}
        setUserPhone={setUserPhone}
        userEmail={userEmail}
        setUserEmail={setUserEmail}
        saving={saving}
        handleSubmitProfile={handleConsultantHandoff}
        profileKey={profileKey}
        currentQuestion={QUESTIONS[step] || QUESTIONS[0]}
        QUESTIONS={QUESTIONS}
        AMOUNT_OPTIONS={AMOUNT_OPTIONS}
        PROFILES={PROFILES}
        formatINR={formatINR}
      />
      <ClientFooter />
      <FinancialGuidanceStyles />
    </div>
  );

};

// ─── CLIENT NAVBAR ──────────────────────────────────────────────
const ClientNavbar = ({ onGoPortal, onGoLanding, isPortalView }) => (
  <nav className="nav" role="navigation" aria-label="Main navigation">
    <div className="nav-inner">
      <div className="nav-logo" onClick={onGoLanding} style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
        <img src="/logo.png" alt="VeerNXT Logo" style={{ height: '60px', width: 'auto', objectFit: 'contain' }} />
      </div>
      <ul className="nav-links">
        <li><a href="/" style={{ color: 'var(--g-tx)', fontWeight: 700 }}>← Main Site</a></li>
        <li><a href="#tools" onClick={onGoLanding}>Tools</a></li>
        <li><a href="#quiz-section" onClick={onGoLanding}>Quiz</a></li>
        <li><a href="#community" onClick={onGoLanding}>Community</a></li>
        <li><a href="#seva-dividend" onClick={onGoLanding}>Seva Labh/Rewards</a></li>
        <li><a href="#contact-section" onClick={onGoLanding}>Contact</a></li>
        <li>
          {isPortalView ? (
            <button className="nav-cta" onClick={onGoLanding}>← Back to Guidance</button>
          ) : (
            <button className="nav-cta" onClick={onGoPortal}>Go to Finance Portal</button>
          )}
        </li>
      </ul>
      <div className="nav-right" style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <span className="nav-amfi" aria-label="AMFI Registration" style={{ fontSize: '11px', color: 'var(--c-ink-4, #777)', fontWeight: 500, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
          AMFI ARN - 362619
        </span>
        <img src="/finance/AOG%20logo.jpeg" alt="AOG Logo" style={{ height: '54px', width: 'auto', objectFit: 'contain', borderRadius: '4px' }} />
      </div>
    </div>
  </nav>
);

// ─── CLIENT FOOTER ──────────────────────────────────────────────
const ClientFooter = () => (
  <footer className="bg-[#0a0a0a] text-white pt-16 pb-8 border-t border-white/5" role="contentinfo">
    <div className="max-w-7xl mx-auto px-6">
      <div className="grid md:grid-cols-3 gap-12 mb-12">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <img src="/logo.png" alt="VeerNXT" className="w-8 h-8 object-contain" />
            <span className="text-xl font-black tracking-tight">VeerNXT</span>
          </div>
          <p className="text-gray-400 text-sm font-light leading-relaxed max-w-xs">
            An Veteran &amp; Ex-Serviceman empowerment platform. Built by veterans. Advised by service chiefs. Serving those who served.
          </p>
          <div className="text-sm font-semibold text-emerald-500">
            AMFI ARN - 362619 | Regulated Financial Distribution
          </div>
        </div>

        <div>
          <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-6">Contact &amp; Operations</h4>
          <ul className="space-y-4 text-sm text-gray-400">
            <li className="flex items-start gap-3">
              <Mail className="w-4 h-4 text-[#C9A84C] mt-0.5 flex-shrink-0" />
              <a href="mailto:support@veernxt.in" className="hover:text-[#C9A84C] transition-colors">support@veernxt.in</a>
            </li>
            <li className="flex items-start gap-3">
              <Phone className="w-4 h-4 text-[#C9A84C] mt-0.5 flex-shrink-0" />
              <a href="tel:+917889530025" className="hover:text-[#C9A84C] transition-colors">+91-7889530025</a>
            </li>
            <li className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[#C9A84C] mt-0.5 flex-shrink-0" />
              <span>225, 3rd C Cross Rd, Block 2, 3rd Stage, Basaveshwar Nagar, Bengaluru, Karnataka 560079</span>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="text-xs font-black uppercase tracking-widest text-gray-400 mb-6">Regulatory &amp; Legal</h4>
          <ul className="space-y-3 text-sm">
            <li><a href="#mission" className="text-gray-400 hover:text-[#C9A84C] transition-colors">The Mission</a></li>
            <li><a href="#profiling" className="text-gray-400 hover:text-[#C9A84C] transition-colors">Veteran Profiling</a></li>
            <li><a href="#pillars" className="text-gray-400 hover:text-[#C9A84C] transition-colors">Six Pillars</a></li>
            <li><a href="#tools" className="text-gray-400 hover:text-[#C9A84C] transition-colors">Calculators</a></li>
            <li><a href="#disclaimer" className="text-gray-400 hover:text-[#C9A84C] transition-colors">Risk Disclaimer</a></li>
          </ul>
        </div>
      </div>

      <div className="pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-4">
        <p className="text-xs text-gray-500">
          &copy; {new Date().getFullYear()} VeerNXT. Veteran Works Private Limited. All Rights Reserved. Built with Discipline. &bull; AMFI ARN - 362619
        </p>
        <div className="text-xs font-bold tracking-widest text-white/40 uppercase mb-4 md:mb-0">
          BUILT BY VETERANS. FOR VETERANS.
        </div>
      </div>
    </div>
  </footer>
);

// ─── INVESTOR PORTAL COMPONENT (PHASE.PORTAL) ───────────────────
const InvestorPortal = ({ onBack }) => (
  <div className="portal-container animate-fade-in">
    <button className="portal-back-btn" onClick={onBack}>
      <ArrowLeft size={16} /> Back to Financial Guidance
    </button>

    <div>
      <span className="portal-badge">INVESTOR PORTAL</span>
      <h1 className="portal-title">Portfolio Login</h1>
    </div>

    <div className="portal-cards-grid">
      {/* New Investor Registration */}
      <div className="portal-card">
        <div className="portal-logo-box">
          <img src="/logo.png" alt="VeerNXT Logo" style={{ height: '70px', width: 'auto', objectFit: 'contain' }} />
        </div>
        <div className="portal-card-brand">FundzBazar</div>
        <div className="portal-card-sub">New Investor Registration</div>
        <a
          href="https://fundzbazar.com/Link/vI0QeHtSo8Y"
          target="_blank"
          rel="noopener noreferrer"
          className="portal-action-btn"
        >
          Click To Register <ArrowRight size={16} />
        </a>
      </div>

      {/* Existing Client Login */}
      <div className="portal-card">
        <div className="portal-logo-box">
          <img src="/logo.png" alt="VeerNXT Logo" style={{ height: '70px', width: 'auto', objectFit: 'contain' }} />
        </div>
        <div className="portal-card-brand">FundzBazar</div>
        <div className="portal-card-sub">Existing Client Login</div>
        <a
          href="https://fundzbazar.com/Link/w_VNahzPG5U"
          target="_blank"
          rel="noopener noreferrer"
          className="portal-action-btn"
        >
          Click To Login <ArrowRight size={16} />
        </a>
      </div>
    </div>

    <div className="portal-scan-section">
      <h2 className="portal-scan-title">Scan to Access FundzBazar</h2>
      <p className="portal-scan-sub">
        Quickly access the FundzBazar website or download the mobile application by scanning the QR codes below with your smartphone.
      </p>

      <div className="portal-qr-grid">
        {/* Website QR */}
        <div className="portal-qr-card">
          <div className="portal-qr-title">FundzBazar Website</div>
          <div className="portal-qr-frame">
            <img src="/finance/WebQR.jpeg" alt="FundzBazar Website QR Code" />
          </div>
          <div className="portal-qr-footer">Scan to visit the web portal</div>
        </div>

        {/* Mobile App QR */}
        <div className="portal-qr-card">
          <div className="portal-qr-title">FundzBazar Mobile App</div>
          <div className="portal-qr-frame">
            <img src="/finance/MobileQR.jpeg" alt="FundzBazar Mobile App QR Code" />
          </div>
          <div className="portal-qr-footer">Scan to download the app</div>
        </div>
      </div>
    </div>
  </div>
);

// ─── EMBEDDED GUIDANCE QUIZ & RESULTS COMPONENT ─────────────────
const EmbeddedQuizSection = ({
  phase,
  setPhase,
  step,
  nextStep,
  prevStep,
  selectOption,
  selectAmount,
  answers,
  corpusAmount,
  finishQuiz,
  restartQuiz,
  profile,
  allocation,
  userName,
  setUserName,
  userPhone,
  setUserPhone,
  userEmail,
  setUserEmail,
  saving,
  handleSubmitProfile,
  profileKey,
  currentQuestion,
  QUESTIONS,
  AMOUNT_OPTIONS,
  PROFILES,
  formatINR
}) => {
  const isLast = step === QUESTIONS.length - 1;
  const selectedAnswer = currentQuestion ? answers[currentQuestion.id] : null;

  const computeDynamicSip = () => {
    const horizonRate = { A: 0.025, B: 0.035, C: 0.05, D: 0.075 }[answers.q6] ?? 0.05;
    const riskMult = { A: 0.85, B: 1.0, C: 1.15, D: 1.25 }[answers.q5] ?? 1.0;
    const pct = Math.round(horizonRate * riskMult * 1000) / 10;
    const monthly = Math.max(Math.round((corpusAmount * (horizonRate * riskMult)) / 12), 500);
    return { monthly, pct };
  };

  const getDisplayHorizon = (prof) => {
    const map = {
      A: 'Short (Within 1 year)',
      B: 'Short-Medium (1–3 years)',
      C: 'Medium (3–7 years)',
      D: 'Long (7+ years)',
    };
    return map[answers.q6] || prof?.horizon || 'Medium (3–7 years)';
  };

  // 1. SUBMITTED VIEW
  if (phase === PHASE.SUBMITTED) {
    const { monthly: submittedSip } = computeDynamicSip();
    return (
      <div className="fg-submitted-container animate-fade-in" style={{ margin: '0 auto', maxWidth: '760px' }}>
        <div className="fg-success-icon">
          <CheckCircle size={64} color="#1D9E75" />
        </div>
        <h3 className="fg-success-title" style={{ fontSize: '28px', marginTop: '16px' }}>
          You're All Set, {userName.split(' ')[0]}!
        </h3>
        <p className="fg-success-sub" style={{ marginBottom: '24px' }}>
          Your financial profile has been shared with our team. A VeerNXT financial consultant will contact you within 24 hours to create your detailed plan.
        </p>

        <div className="fg-submitted-summary">
          <div className="fg-sub-item">
            <span className="fg-sub-label">Profile</span>
            <span className="fg-sub-val">{PROFILES[profileKey]?.name || profileKey}</span>
          </div>
          <div className="fg-sub-item">
            <span className="fg-sub-label">Corpus</span>
            <span className="fg-sub-val">{formatINR(corpusAmount)}</span>
          </div>
          <div className="fg-sub-item">
            <span className="fg-sub-label">Recommended SIP</span>
            <span className="fg-sub-val">{formatINR(submittedSip)}/mo</span>
          </div>
        </div>

        <div className="fg-submitted-actions" style={{ marginTop: '32px' }}>
          <button className="fg-cta-btn fg-cta-outline" onClick={() => setPhase(PHASE.RESULT)}>
            View My Allocation <ArrowRight size={16} />
          </button>
          <button className="fg-cta-btn" onClick={restartQuiz}>
            <RefreshCw size={16} /> New Profile
          </button>
        </div>
      </div>
    );
  }

  // 2. RESULT VIEW
  if (phase === PHASE.RESULT && profile && allocation) {
    const { monthly: sipMonthly, pct: sipPct } = computeDynamicSip();
    const displayHorizon = getDisplayHorizon(profile);

    return (
      <div className="fg-result-container animate-fade-in" style={{ margin: '0 auto', maxWidth: '960px' }}>
        {/* Profile Header */}
        <div className="fg-profile-header">
          <div className="fg-profile-tag">
            <Award size={14} /> {profile.badge} • {profile.risk} Risk Profile
          </div>
          <h3 className="fg-profile-name">
            {profile.name}
          </h3>
          <p className="fg-profile-tagline">Investment Horizon: {displayHorizon}</p>
          <p className="fg-profile-desc">{profile.desc || profile.description}</p>
        </div>

        {/* Total Corpus Display */}
        <div className="fg-corpus-card">
          <div className="fg-corpus-left">
            <span className="fg-corpus-label">Your Service Corpus</span>
            <span className="fg-corpus-amount">{formatINR(corpusAmount)}</span>
            <span className="fg-corpus-tax">100% Tax-Free • Yours to Keep</span>
          </div>
          <div className="fg-corpus-right">
            <span className="fg-sip-label">Recommended Monthly SIP</span>
            <span className="fg-sip-amount">{formatINR(sipMonthly)}/mo</span>
            <span className="fg-sip-sub">{sipPct}% annualised • Tailored to {displayHorizon.toLowerCase()}</span>
          </div>
        </div>

        {/* Allocation Table */}
        <div className="fg-section animate-fade-in" style={{ animationDelay: '0.15s', marginTop: '32px' }}>
          <h3 className="fg-section-title" style={{ fontSize: '22px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <TrendingUp size={22} color="var(--g)" />
            Recommended Rupee-Level Allocation
          </h3>
          <p className="fg-section-sub" style={{ marginBottom: '20px', color: 'var(--mid)' }}>
            Specific distribution across SEBI-regulated instruments for maximum growth and security.
          </p>

          <div className="fg-table-wrapper">
            <table className="fg-allocation-table">
              <thead>
                <tr>
                  <th>Instrument / Category</th>
                  <th>Share</th>
                  <th>Amount (₹)</th>
                  <th>Why This Instrument</th>
                  <th>Priority</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(allocation) ? allocation : (allocation?.items || [])).map((item, idx) => {
                  const pct = item.percentage || item.pct || 0;
                  const name = item.name || item.product || 'Asset Allocation';
                  const category = item.category || 'SEBI Regulated';
                  const why = item.rationale || item.why || '';
                  const priority = item.priority || 'High';
                  const color = item.color || '#10B981';
                  return (
                    <tr key={idx}>
                      <td>
                        <div className="fg-inst-name">{name}</div>
                        <div className="fg-inst-cat">{category}</div>
                      </td>
                      <td className="fg-td-pct">
                        <span className="fg-pct-badge">
                          {pct}%
                        </span>
                      </td>
                      <td className="fg-td-amt">{formatINR(item.amount || 0)}</td>
                      <td className="fg-td-why">{why}</td>
                      <td>
                        <span className={`fg-priority-flag ${priority.toLowerCase()}`}>
                          {priority}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* AI Financial Coach & Explainer (Hybrid Intelligence Layer) */}
        <AiFinancialCoach
          profile={profile}
          corpusAmount={corpusAmount}
          allocation={allocation}
          answers={answers}
        />

        {/* 3 Golden Rules */}
        <div className="fg-section animate-fade-in" style={{ animationDelay: '0.25s', marginTop: '40px' }}>
          <h3 className="fg-section-title" style={{ fontSize: '22px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={22} color="var(--g)" />
            3 Rules for Your Seva Nidhi
          </h3>
          <div className="fg-rules-grid">
            {GOLDEN_RULES.map((rule, idx) => (
              <div key={idx} className="fg-rule-card">
                <div className="fg-rule-num">Rule 0{idx + 1}</div>
                <h4 className="fg-rule-title">{rule.title}</h4>
                <p className="fg-rule-text">{rule.desc || rule.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* WhatsApp Consultant CTA Box */}
        <div className="fg-handoff-card animate-fade-in" style={{ animationDelay: '0.35s', marginTop: '40px' }}>
          <div className="fg-handoff-header">
            <div className="fg-handoff-icon">
              <MessageCircle size={28} color="#C9A84C" />
            </div>
            <div>
              <h3 className="fg-handoff-title" style={{ fontSize: '24px' }}>Get Your Custom Investment Plan on WhatsApp</h3>
              <p className="fg-handoff-sub">
                A VeerNXT financial consultant will review your profile and send a step-by-step execution guide. Zero spam. 100% free for Veterans.
              </p>
            </div>
          </div>

          <div className="fg-handoff-form">
            <div className="fg-form-row">
              <div className="fg-input-group">
                <label>Your Name</label>
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="e.g. Havildar Rajesh"
                />
              </div>
              <div className="fg-input-group">
                <label>WhatsApp Number</label>
                <input
                  type="tel"
                  value={userPhone}
                  onChange={(e) => setUserPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                />
              </div>
            </div>
            <div className="fg-input-group">
              <label>Email (for PDF report)</label>
              <input
                type="email"
                value={userEmail}
                onChange={(e) => setUserEmail(e.target.value)}
                placeholder="e.g. rajesh@veernxt.com"
              />
            </div>

            <div className="fg-handoff-actions">
              <button
                className="fg-cta-btn btn-whatsapp"
                onClick={handleSubmitProfile}
                disabled={saving || !userPhone}
              >
                <MessageCircle size={18} />
                {saving ? 'Connecting...' : 'Connect with a Consultant on WhatsApp'}
              </button>
              <button
                className="fg-cta-btn fg-cta-outline"
                onClick={restartQuiz}
              >
                <RefreshCw size={16} /> Retake Quiz
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. QUIZ VIEW (DEFAULT: PHASE.LANDING or PHASE.QUIZ)
  if (!currentQuestion) return null;
  return (
    <div className="fg-quiz-container animate-fade-in" style={{ margin: '0 auto', maxWidth: '760px', background: 'var(--c-bg-0, #fff)', padding: '36px', borderRadius: '16px', boxShadow: '0 4px 20px rgba(0,0,0,0.06)' }}>
      {/* Progress Bar */}
      <div className="fg-progress-header">
        <div className="fg-progress-bar">
          {QUESTIONS.map((_, i) => (
            <div
              key={i}
              className={`fg-progress-step ${i < step ? 'done' : i === step ? 'active' : ''}`}
            />
          ))}
        </div>
        <span className="fg-progress-label">{step + 1} of {QUESTIONS.length}</span>
      </div>

      {/* Question Card */}
      <div className="fg-question-card" style={{ marginTop: '24px' }}>
        <div className="fg-q-label">{currentQuestion.label}</div>
        <h3 className="fg-q-text" style={{ fontSize: '26px', marginTop: '6px', color: 'var(--ink)' }}>{currentQuestion.text}</h3>
        <p className="fg-q-sub">{currentQuestion.sub}</p>

        {/* Amount selector */}
        {currentQuestion.isAmount ? (
          <div>
            <div className="fg-amount-grid">
              {AMOUNT_OPTIONS.map(a => (
                <div
                  key={a.value}
                  className={`fg-amt-card ${corpusAmount === a.value ? 'selected' : ''}`}
                  onClick={() => selectAmount(a.value)}
                >
                  <div className="fg-amt-main">{a.label}</div>
                  <div className="fg-amt-sub">{a.sub}</div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: '1.5rem', background: '#f8fafc', padding: '1rem 1.25rem', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <label htmlFor="custom-corpus-input" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#475569', marginBottom: '0.4rem' }}>
                Or enter custom corpus amount (₹):
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: '12px', fontWeight: 700, color: '#64748b' }}>₹</span>
                <input
                  id="custom-corpus-input"
                  type="number"
                  min="10000"
                  step="5000"
                  placeholder="e.g. 1171000 for full Seva Nidhi"
                  value={corpusAmount || ''}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    selectAmount(isNaN(val) ? null : val);
                  }}
                  style={{
                    width: '100%',
                    padding: '0.65rem 1rem 0.65rem 2rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '1rem',
                    fontWeight: 600,
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              {corpusAmount > 0 && (
                <span style={{ display: 'block', marginTop: '0.35rem', fontSize: '0.8rem', color: '#16a34a', fontWeight: 600 }}>
                  Selected corpus: {formatINR(corpusAmount)}
                </span>
              )}
            </div>
          </div>
        ) : (
          /* Option selector */
          <div className="fg-options">
            {currentQuestion.options.map(opt => (
              <div
                key={opt.key}
                className={`fg-option ${selectedAnswer === opt.key ? 'selected' : ''}`}
                onClick={() => selectOption(currentQuestion.id, opt.key)}
              >
                <div className={`fg-opt-key ${selectedAnswer === opt.key ? 'selected' : ''}`}>
                  {opt.key}
                </div>
                <div className="fg-opt-body">
                  <div className="fg-opt-title">{opt.title}</div>
                  {opt.sub && <div className="fg-opt-sub">{opt.sub}</div>}
                </div>
                {selectedAnswer === opt.key && (
                  <CheckCircle size={18} color="#1D9E75" style={{ flexShrink: 0 }} />
                )}
              </div>
            ))}
          </div>
        )}

        {/* Navigation buttons */}
        <div className="fg-q-nav" style={{ marginTop: '32px' }}>
          <button
            className="fg-nav-btn fg-nav-prev"
            onClick={prevStep}
            disabled={step === 0}
          >
            <ArrowLeft size={16} /> Previous
          </button>

          {isLast ? (
            <button
              className="fg-cta-btn"
              onClick={finishQuiz}
              disabled={!corpusAmount}
            >
              See My Allocation <ArrowRight size={18} />
            </button>
          ) : (
            <button
              className="fg-cta-btn fg-nav-next"
              onClick={nextStep}
              disabled={!answers[currentQuestion.id]}
            >
              Next <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── CLIENT LANDING PAGE COMPONENT ──────────────────────────────
const ClientLandingPage = ({
  onStartQuiz,
  onGoPortal,
  phase,
  setPhase,
  step,
  nextStep,
  prevStep,
  selectOption,
  selectAmount,
  answers,
  corpusAmount,
  finishQuiz,
  restartQuiz,
  profile,
  allocation,
  userName,
  setUserName,
  userPhone,
  setUserPhone,
  userEmail,
  setUserEmail,
  saving,
  handleSubmitProfile,
  profileKey,
  currentQuestion,
  QUESTIONS,
  AMOUNT_OPTIONS,
  PROFILES,
  formatINR
}) => {
  const [calcTab, setCalcTab] = useState('sip');
  const [sipAmt, setSipAmt] = useState(500);
  const [sipYr, setSipYr] = useState(10);
  const [corpAmt, setCorpAmt] = useState(1000000);
  const [corpYr, setCorpYr] = useState(5);

  // Math calculations
  const sipR = 12 / 100 / 12;
  const sipN = sipYr * 12;
  const sipFV = Math.round(sipAmt * ((Math.pow(1 + sipR, sipN) - 1) / sipR) * (1 + sipR));
  const sipInvested = Math.round(sipAmt * sipN);
  const sipGain = sipFV - sipInvested;

  const corpR = 7.5 / 100;
  const corpN = corpYr;
  const corpFV = Math.round(corpAmt * Math.pow(1 + corpR, corpN));
  const corpGain = corpFV - corpAmt;

  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const activeTopic = searchParams.get('topic');
  const TOPIC_GUIDES = {
    loans: {
      title: 'Education Loans & Upskilling Support',
      eyebrow: 'HIGHER EDUCATION & SKILL RE-INVESTMENT',
      summary: 'Veterans and Agniveers transitioning to higher studies or executive certifications can combine merit-based bank education loans (via PM-Vidyalaxmi) with KSB/AWES scholarships and a 10% Skill Re-investment allocation.',
      points: [
        '10% of your Seva Nidhi / corpus earmarked for degrees, diplomas & technical certifications',
        'PM-Vidyalaxmi & public-sector bank education loans with moratorium & interest subsidy options',
        'Kendriya Sainik Board (KSB) & State Sainik Welfare education grants for dependants',
      ],
    },
    startup: {
      title: 'Start-up Funding & Veteran Entrepreneurship',
      eyebrow: 'DGR EMPANELMENT · MUDRA · PMEGP',
      summary: 'Launch your own enterprise using collateral-free Pradhan Mantri Mudra Yojana (PMMY) loans up to ₹20 Lakh, PMEGP capital subsidies, and DGR-sponsored business schemes.',
      points: [
        'Pradhan Mantri Mudra Yojana (Shishu, Kishor, Tarun & Tarun+ up to ₹20 Lakh)',
        'PMEGP margin-money subsidy (15%–35%) for manufacturing and service ventures',
        'DGR Security Agency, Coal/CNG & Fleet empanelment pathways for Ex-Servicemen',
      ],
    },
    pension: {
      title: 'Defence Pension & SPARSH Guidance',
      eyebrow: 'SPARSH · GRATUITY · CORPUS PRESERVATION',
      summary: 'Manage your PCDA (Pensions) SPARSH account, verify PPO & commutation records, and structure your gratuity and retirement corpus for inflation-beating monthly income.',
      points: [
        'SPARSH (PCDA Pensions) digital PPO tracking, life certificate (DLC) & grievance redressal',
        'Tax-efficient deployment of Gratuity, Commutation & Seva Nidhi corpus',
        'Structured SWP & Sovereign Debt buckets to protect family & post-retirement cash flow',
      ],
    },
  };
  const topicGuide = activeTopic ? TOPIC_GUIDES[activeTopic] : null;

  return (
    <div>
      {/* ── VERIFIED AGNIVEER STRIP ─────────────────────────────── */}
      <div className="verified-strip" role="banner">
        <div className="verified-strip-inner">
          <p><Award className="inline-block w-4 h-4 mr-1 text-[#C9A84C]" /> Built By Veterans. For Veterans - <strong>AMFI ARN - 362619</strong> <a href="#quiz-section">Start My Mission Profile →</a></p>
        </div>
      </div>

      {/* ── TOPIC GUIDANCE SPOTLIGHT (WHEN OPENED FROM DASHBOARD) ── */}
      {topicGuide && (
        <section
          id="topic-guidance-spotlight"
          style={{
            maxWidth: '1180px',
            margin: '1.25rem auto 0',
            padding: '1.5rem 1.75rem',
            borderRadius: '16px',
            background: '#f7faf5',
            border: '1.5px solid #c6dac0',
            boxShadow: '0 4px 18px rgba(15, 23, 42, 0.06)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 540px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                    background: '#fff', border: '1px solid #cbd5e1', borderRadius: '999px',
                    padding: '0.25rem 0.7rem', fontSize: '0.76rem', fontWeight: 700, color: '#1e293b', cursor: 'pointer',
                  }}
                >
                  <ArrowLeft size={13} /> Back to Dashboard
                </button>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.06em', color: '#3b5c26' }}>
                  {topicGuide.eyebrow}
                </span>
              </div>
              <h2 style={{ margin: '0.25rem 0 0.5rem', fontSize: '1.45rem', fontWeight: 800, color: '#0f172a' }}>
                {topicGuide.title}
              </h2>
              <p style={{ margin: '0 0 0.85rem', fontSize: '0.92rem', color: '#334155', lineHeight: 1.55 }}>
                {topicGuide.summary}
              </p>
              <ul style={{ margin: 0, paddingLeft: '1.2rem', color: '#1e293b', fontSize: '0.88rem', lineHeight: 1.6 }}>
                {topicGuide.points.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-end' }}>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {[
                  { key: 'loans', label: 'Education Loans' },
                  { key: 'startup', label: 'Start-up Funding' },
                  { key: 'pension', label: 'Pension Guidance' },
                ].map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSearchParams({ topic: t.key })}
                    style={{
                      padding: '0.35rem 0.75rem',
                      borderRadius: '999px',
                      border: activeTopic === t.key ? '1.5px solid #2e4a1f' : '1px solid #cbd5e1',
                      background: activeTopic === t.key ? '#2e4a1f' : '#fff',
                      color: activeTopic === t.key ? '#fff' : '#334155',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <a
                href="#quiz-section"
                style={{
                  marginTop: '0.5rem',
                  display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                  padding: '0.6rem 1.1rem', borderRadius: '10px',
                  background: '#2e4a1f', color: '#fff', textDecoration: 'none',
                  fontSize: '0.84rem', fontWeight: 700,
                }}
              >
                Build Custom Corpus Plan <ArrowRight size={14} />
              </a>
            </div>
          </div>
        </section>
      )}

      {/* ── HERO ────────────────────────────────────────────────── */}
      <section className="hero" aria-labelledby="hero-headline">
        <div className="hero-inner">
          <div className="hero-left">
            <div className="hero-eyebrow" aria-hidden="true">
              <span className="hero-dot"></span>
              <span className="hero-eyebrow-text">Built By Veterans. For Veterans</span>
            </div>
            <h1 className="hero-headline" id="hero-headline">
              The parade is over.<br />
              Your <em>second mission</em><br />
              starts here.
            </h1>
            <p className="hero-hindi" lang="hi" aria-label="Seva se samriddh kal ki or">सेवा से समृद्ध कल की ओर</p>
            <p className="hero-sub">
              You wore the uniform. You served this Nation with Honour.<br />
              VeerNXT exists to make sure that same commitment now builds you
              <strong> a career, a community, and a prosperous future.</strong><br />
              One platform. Built for every soldier who ever served.
            </p>


            <div className="hero-actions">
              <button onClick={onStartQuiz} className="btn btn-gold">
                <Target className="inline-block w-4 h-4 mr-2" /> Start My Mission Profile
              </button>
              <a href="#mission" className="btn btn-outline" style={{ background: 'rgba(255, 255, 255, 0.15)', border: '2px solid #FFFFFF', color: '#FFFFFF', fontWeight: 700, padding: '14px 28px', borderRadius: '12px', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }}>See How it Works</a>
            </div>
            <div className="hero-trust" aria-label="Trust signals">
              <span className="trust-item"><Shield className="inline-block w-4 h-4 mr-1 text-[#C9A84C]" /> AMFI ARN - 362619</span>
              <span className="trust-item"><Building2 className="inline-block w-4 h-4 mr-1 text-[#C9A84C]" /> Execution via Prudent (BSE/NSE Listed)</span>
              <span className="trust-item"><CheckCircle2 className="inline-block w-4 h-4 mr-1 text-[#C9A84C]" /> Zero cost to Veterans</span>
            </div>
          </div>

          <div className="hero-right" aria-hidden="true">
            <div className="stat-card" style={{ background: 'linear-gradient(135deg, rgba(201,168,76,0.15), rgba(26,92,42,0.25))', border: '1px solid var(--gold)' }}>
              <div className="stat-card-num" style={{ fontSize: '26px' }}>₹10L | ₹25L | ₹50L | ₹1Cr</div>
              <div className="stat-card-label" style={{ fontWeight: 700, color: 'var(--gold)' }}>Seva Nidhi • Gratuity • Pension • Savings</div>
              <div className="stat-card-sub">VeerNXT helps you to deploy it right and work as hard as you did</div>
            </div>
            <div className="stat-grid">
              <div className="stat-card">
                <div className="stat-card-num">50K+</div>
                <div className="stat-card-label">Veterans released every year</div>
              </div>
              <div className="stat-card">
                <div className="stat-card-num">4/15/25+ Yrs</div>
                <div className="stat-card-label">Apply years of discipline to your wealth.</div>
              </div>
              <div className="stat-card">
                <div className="stat-card-num">8</div>
                <div className="stat-card-label">Distinct Veteran profiles mapped</div>
              </div>
              <div className="stat-card">
                <div className="stat-card-num">Zero</div>
                <div className="stat-card-label">Competing platforms. VeerNXT is first.</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── SITUATION & ETHOS ────────────────────────────────────── */}
      <section className="situation" id="mission" aria-labelledby="situation-headline">
        <div className="container">
          <div className="section-eyebrow">Life Situation — The Situation Changes</div>
          <h2 className="section-headline" id="situation-headline">The soldier who served his country without hesitation deserves a structured transition without compromise.</h2>
          <p className="section-sub">
            A plan. A community. A good advice. A platform that understands him. In his language. And at the moment he needs it the most.<br />
            <strong>They deserved it then. VeerNXT delivers it now</strong>
          </p>

          <div className="situation-grid">
            <div className="situation-left">
              <div className="fact-list">
                <div className="fact-item">
                  <div className="fact-num">01</div>
                  <div className="fact-text"><strong>Zero income on Day 1</strong>After structured service, monthly income pauses. Your financial runway is your Seva Nidhi &amp; Gratuity — and it must last.</div>
                </div>
                <div className="fact-item">
                  <div className="fact-num">02</div>
                  <div className="fact-text"><strong>Predatory advisors are waiting</strong>The moment you receive your corpus, local agents offer plans serving their commission, not your future.</div>
                </div>
                <div className="fact-item">
                  <div className="fact-num">03</div>
                  <div className="fact-text"><strong>No structured civilian pathway</strong>Thousands of disconnected opportunities with no single map to navigate them — until now.</div>
                </div>
                <div className="fact-item">
                  <div className="fact-num">04</div>
                  <div className="fact-text"><strong>The critical 18-month window</strong>Decisions made in the first 18 months define the next 40 years. This is the window VeerNXT was built for.</div>
                </div>
              </div>
            </div>

            <div className="situation-right">
              <p className="situation-quote">"A soldier should not have to rediscover direction the day the uniform comes off."</p>
              <div className="three-stats">
                <div className="mini-stat">
                  <div className="mini-stat-num">50K+</div>
                  <div className="mini-stat-label">Finest soldiers released every year</div>
                </div>
                <div className="mini-stat">
                  <div className="mini-stat-num" style={{ fontSize: '18px', lineHeight: 1.3 }}>A Nation's Gratitude</div>
                  <div className="mini-stat-label">Corpus every transitioning soldier carries is Nation's way of saying Thank You!</div>
                </div>
                <div className="mini-stat">
                  <div className="mini-stat-num" style={{ fontSize: '18px', lineHeight: 1.3 }}>Built for You</div>
                  <div className="mini-stat-label">Not for an opportunity, because Nation feels obligated</div>
                </div>
              </div>
              <div className="truth-box">
                <p>"To every soldier who stood at the border so we could sleep safely — VeerNXT was built so you can sleep peacefully too."</p>
                <cite>— The Founders, VeerNXT &amp; Antogattva Foundation</cite>
              </div>


            </div>
          </div>

          {/* ── ETHOS CARDS (One Uniform, Only One, Built for You, Gratitude Card) ── */}
          <div style={{ marginTop: '48px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1rem))', gap: '20px' }}>
            <div className="ethos-card" style={{ background: 'var(--c-bg-0, #fff)', padding: '24px', borderRadius: '16px', border: '1px solid var(--warm)', borderTop: '4px solid var(--g)' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--g-tx)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>CORE VALUE</div>
              <h3 style={{ fontSize: '20px', margin: '8px 0 12px', color: 'var(--ink)' }}>One Uniform</h3>
              <ul style={{ paddingLeft: '18px', margin: 0, fontSize: '14px', color: 'var(--mid)', lineHeight: '1.8' }}>
                <li>Trained.</li>
                <li>Proven.</li>
                <li>Ready and deployed.</li>
                <li><strong>For prosperity.</strong></li>
              </ul>
            </div>

            <div className="ethos-card" style={{ background: 'var(--c-bg-0, #fff)', padding: '24px', borderRadius: '16px', border: '1px solid var(--warm)', borderTop: '4px solid var(--gold)' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--gold)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>STANDBY ORDER</div>
              <h3 style={{ fontSize: '20px', margin: '8px 0 12px', color: 'var(--ink)' }}>Only One</h3>
              <ul style={{ paddingLeft: '18px', margin: 0, fontSize: '14px', color: 'var(--mid)', lineHeight: '1.8' }}>
                <li>First to serve, last to be...</li>
                <li>No one left behind.</li>
                <li><strong>Not even after the uniform.</strong></li>
              </ul>
            </div>

            <div className="ethos-card" style={{ background: 'var(--c-bg-0, #fff)', padding: '24px', borderRadius: '16px', border: '1px solid var(--warm)', borderTop: '4px solid var(--g-dk)' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--g-tx)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>PURPOSE</div>
              <h3 style={{ fontSize: '20px', margin: '8px 0 12px', color: 'var(--ink)' }}>Built for You</h3>
              <ul style={{ paddingLeft: '18px', margin: 0, fontSize: '14px', color: 'var(--mid)', lineHeight: '1.8' }}>
                <li>Not for an institution.</li>
                <li>But because...</li>
                <li><strong>Nation comes first.</strong></li>
              </ul>
            </div>

            <div className="ethos-card" style={{ background: 'linear-gradient(135deg, #1C1C1C 0%, #0F3A1A 100%)', color: '#fff', padding: '24px', borderRadius: '16px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--gold)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>HONOUR CARD</div>
              <h3 style={{ fontSize: '20px', margin: '8px 0 12px', color: '#fff' }}>Gratitude Card</h3>
              <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.85)', lineHeight: '1.6', margin: 0 }}>
                "A nation's gratitude appears every time returning soldiers choose its nation's way of saying <strong>'Thank You.'</strong>"
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── PROFILING PATHWAY ────────────────────────────────────── */}
      <section className="section" id="profiling" aria-labelledby="profiling-headline">
        <div className="container">
          <div className="section-eyebrow">How it works</div>
          <h2 className="section-headline" id="profiling-headline">VeerNXT walks you through, step by step.</h2>
          <p className="section-sub">No jargon. No pressure. No advisor earning commission before you understand what you are investing in.</p>
          <div className="profiling-steps" role="list" aria-label="VeerNXT pathway steps">
            <div className="pstep active" role="listitem">
              <div className="pstep-num">1</div>
              <div className="pstep-label">Profile</div>
              <div className="pstep-sub">7-question financial &amp; life profiling</div>
              <div className="pstep-arrow" aria-hidden="true"></div>
            </div>
            <div className="pstep" role="listitem">
              <div className="pstep-num">2</div>
              <div className="pstep-label">Match</div>
              <div className="pstep-sub">Mapped to 1 of 8 Veteran profiles</div>
              <div className="pstep-arrow" aria-hidden="true"></div>
            </div>
            <div className="pstep" role="listitem">
              <div className="pstep-num">3</div>
              <div className="pstep-label">Prepare</div>
              <div className="pstep-sub">Exam prep + career guidance</div>
              <div className="pstep-arrow" aria-hidden="true"></div>
            </div>
            <div className="pstep" role="listitem">
              <div className="pstep-num">4</div>
              <div className="pstep-label">Invest</div>
              <div className="pstep-sub">Rupee-level plan via Prudent</div>
              <div className="pstep-arrow" aria-hidden="true"></div>
            </div>
            <div className="pstep" role="listitem">
              <div className="pstep-num">5</div>
              <div className="pstep-label">Prosper</div>
              <div className="pstep-sub">Reviewed every 6 months as life changes</div>
            </div>
          </div>
          <div style={{ marginTop: '32px', textAlign: 'center' }}>
            <button onClick={onStartQuiz} className="btn btn-green">
              Start My Mission Profile <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>

      {/* ── SIX PILLARS ─────────────────────────────────────────── */}
      <section className="section section-alt" id="pillars" aria-labelledby="pillars-headline">
        <div className="container">
          <div className="section-eyebrow">What We Offer</div>
          <h2 className="section-headline" id="pillars-headline">Six Pillars. One Mission.</h2>
          <p className="section-sub">Our complete suite of services, smart tools and insights to help you make better financial decisions on the go.</p>
          <div className="pillars-grid">
            <div className="pillar-card pop-out-card">
              <div className="pillar-icon" aria-hidden="true"><Map className="w-8 h-8 text-[#C9A84C]" /></div>
              <h3><span>Opportunity</span> Mapping</h3>
              <p>Profiled against your training, trade, Arm/Service background, domicile and goals. The right pathways — not thousands of disconnected options.</p>
              <div className="pillar-tag"><span className="badge badge-green">EdTech</span></div>
            </div>
            <div className="pillar-card pop-out-card">
              <div className="pillar-icon" aria-hidden="true"><FileText className="w-8 h-8 text-[#C9A84C]" /></div>
              <h3><span>Exam</span> Intelligence</h3>
              <p>Central and State Govt opportunities, eligibility, reservations, notifications and personalised alerts — matched to who you are.</p>
              <div className="pillar-tag"><span className="badge badge-green">EdTech</span></div>
            </div>
            <div className="pillar-card pop-out-card">
              <div className="pillar-icon" aria-hidden="true"><BookOpen className="w-8 h-8 text-[#C9A84C]" /></div>
              <h3><span>Exam</span> Preparation</h3>
              <p>Guidebook, précis, 10-year PYQ, 10 mock tests — for every relevant exam. Hindi-first content. Structured for how a soldier learns.</p>
              <div className="pillar-tag"><span className="badge badge-green">EdTech</span></div>
            </div>
            <div className="pillar-card pop-out-card">
              <div className="pillar-icon" aria-hidden="true"><Briefcase className="w-8 h-8 text-[#C9A84C]" /></div>
              <h3><span>Career</span> Transition</h3>
              <p>Military experience translated into civilian employability. Skill mapping, CV building, interview prep, employer linkage.</p>
              <div className="pillar-tag"><span className="badge badge-green">EdTech</span></div>
            </div>
            <div className="pillar-card pop-out-card">
              <div className="pillar-icon" aria-hidden="true"><TrendingUp className="w-8 h-8 text-[#C9A84C]" /></div>
              <h3><span>Financial</span> Empowerment</h3>
              <p>Intelligent risk profiling → rupee-level investment plan → execution via Prudent. MF, NPS, insurance, post office. Zero cost to you.</p>
              <div className="pillar-tag"><span className="badge badge-gold">FinTech</span></div>
            </div>
            <div className="pillar-card pop-out-card">
              <div className="pillar-icon" aria-hidden="true"><Users className="w-8 h-8 text-[#C9A84C]" /></div>
              <h3><span>Community</span> &amp; Mentorship</h3>
              <p>A network of Veterans navigating the same road. Mentors who have walked ahead. What is Community &amp; What is it doing?</p>
              <div className="pillar-tag"><span className="badge badge-green">Both</span></div>
            </div>
          </div>
        </div>
      </section>

      {/* ── IMPLANTED FOLD 1: COMPLETE SUITE OF FINANCIAL SERVICES ── */}
      <FinancialServicesSuite />

      {/* ── IMPLANTED FOLD 2: GOAL CREATOR & PLANNING SUITE ────────── */}
      <GoalPlanningSuite />

      {/* ── IMPLANTED FOLD 3: FINANCIAL PLANNING & INTERACTIVE TOOLS ── */}
      <div id="tools">
        <FinancialPlanningSuite />
      </div>

      {/* ── EMBEDDED GUIDANCE QUIZ & RESULTS ─────────────────────── */}
      <section className="section section-alt" id="quiz-section" aria-labelledby="quiz-headline">
        <div className="container">
          <div className="section-eyebrow" style={{ color: 'var(--g-tx)' }}>Interactive Financial Guidance</div>
          <h2 className="section-headline" id="quiz-headline">
            {phase === PHASE.RESULT && "Your Personalised Allocation Plan"}
            {phase === PHASE.SUBMITTED && "Profile Submitted Successfully"}
            {(phase !== PHASE.RESULT && phase !== PHASE.SUBMITTED) && "Discover Your Personalised Investment Plan"}
          </h2>
          <p className="section-sub">
            {phase === PHASE.RESULT && "Unbiased, military-tailored investment breakdown based on your responses."}
            {phase === PHASE.SUBMITTED && "A VeerNXT financial consultant will reach out within 24 hours to create your detailed plan."}
            {(phase !== PHASE.RESULT && phase !== PHASE.SUBMITTED) && "Answer 7 simple questions to unlock your custom asset allocation. Free permanently for Veterans."}
          </p>

          <div style={{ marginTop: '32px' }}>
            <EmbeddedQuizSection
              phase={phase}
              setPhase={setPhase}
              step={step}
              nextStep={nextStep}
              prevStep={prevStep}
              selectOption={selectOption}
              selectAmount={selectAmount}
              answers={answers}
              corpusAmount={corpusAmount}
              finishQuiz={finishQuiz}
              restartQuiz={restartQuiz}
              profile={profile}
              allocation={allocation}
              userName={userName}
              setUserName={setUserName}
              userPhone={userPhone}
              setUserPhone={setUserPhone}
              userEmail={userEmail}
              setUserEmail={setUserEmail}
              saving={saving}
              handleSubmitProfile={handleSubmitProfile}
              profileKey={profileKey}
              currentQuestion={currentQuestion}
              QUESTIONS={QUESTIONS}
              AMOUNT_OPTIONS={AMOUNT_OPTIONS}
              PROFILES={PROFILES}
              formatINR={formatINR}
            />
          </div>
        </div>
      </section>

      {/* ── COMMUNITY & STATS ────────────────────────────────────── */}
      <section className="section section-dark" id="community" aria-labelledby="community-headline">
        <div className="container">
          <div className="section-eyebrow" style={{ color: 'var(--gold)' }}>Community</div>
          <h2 className="section-headline section-headline-white" id="community-headline">You are not walking this road alone.</h2>
          <p className="section-sub section-sub-white">Thousands of Veterans across India are making the same transition.</p>

          <div className="community-strip">
            <div>
              <div className="cs-num">50K+</div>
              <div className="cs-label">Soldier Community Insight</div>
            </div>
            <div>
              <div className="cs-num">100%</div>
              <div className="cs-label">0 ₹ Charged to Soldiers</div>
            </div>
            <div>
              <div className="cs-num">24/7</div>
              <div className="cs-label">Operational Support (COB #227)</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── SEWA LABH / REWARD — THREE STEP MODEL ────────────────── */}
      <section className="section seva-section" id="seva-dividend" aria-labelledby="seva-headline">
        <div className="container">
          <div className="section-eyebrow" style={{ color: 'var(--gold)' }}>Our Core Ethos</div>
          <h2 className="section-headline section-headline-white" id="seva-headline">Seva Labh / Reward</h2>
          <div className="seva-sub-head" style={{ color: 'rgba(255,255,255,0.9)', fontStyle: 'italic', marginBottom: '28px' }}>
            "Standing orders from Day One were granted. VeerNXT was built on one standing order — this platform would never profit from soldiers."
          </div>

          <div className="seva-intro-grid">
            <div className="seva-intro-text">
              <p>Everything you invest goes back to you — because it was always yours. We simply make sure it finds its way back.</p>
              <p style={{ marginTop: '14px' }}>
                We do not call this generosity. We call it <strong>Seva Labh / Reward</strong> because the soldier community was always owed everything in return.
              </p>
            </div>
            <div className="seva-pull-quote-wrap">
              <blockquote className="seva-pull-quote">
                <span className="seva-quote-hindi" lang="hi">सेवालाभ</span>
                <p style={{ fontStyle: 'italic', color: 'rgba(255,255,255,.9)', margin: 0, fontSize: '14px' }}>
                  "The return that flows back to those who served."
                </p>
              </blockquote>
            </div>
          </div>

          {/* Three-Step Model */}
          <div className="seva-steps" style={{ marginTop: '40px' }}>
            <div className="seva-step">
              <div className="seva-step-top">
                <div className="seva-step-num">Step 1</div>
                <div className="seva-step-icon" aria-hidden="true"><Target className="w-8 h-8 text-[#C9A84C]" /></div>
                <div className="seva-step-title">You use VeerNXT</div>
                <div className="seva-step-body">
                  Free platform access. Prepare for exams, map opportunities, and invest your corpus.
                </div>
              </div>
              <span className="seva-step-tag" style={{ background: 'rgba(255,255,255,0.15)', color: '#fff' }}>Badge: Zero Cost to You</span>
            </div>
            <div className="seva-step-arrow" aria-hidden="true">→</div>
            <div className="seva-step">
              <div className="seva-step-top">
                <div className="seva-step-num">Step 2</div>
                <div className="seva-step-icon" aria-hidden="true"><Building2 className="w-8 h-8 text-[#C9A84C]" /></div>
                <div className="seva-step-title">You Earn Your Bonuses</div>
                <div className="seva-step-body">
                  Your investment comes back to you with maximum transparency and zero platform markup.
                </div>
              </div>
              <span className="seva-step-tag" style={{ background: 'var(--gold)', color: '#000' }}>Badge: Only One</span>
            </div>
            <div className="seva-step-arrow" aria-hidden="true">→</div>
            <div className="seva-step featured">
              <div className="seva-step-top">
                <div className="seva-step-num">Step 3</div>
                <div className="seva-step-icon" aria-hidden="true"><Sparkles className="w-8 h-8 text-[#C9A84C]" /></div>
                <div className="seva-step-title">Seva Labh / Reward</div>
                <div className="seva-step-body">
                  The platform funds scholarships, emergency grants and transition support for the community.
                </div>
              </div>
              <span className="seva-step-tag featured-tag">Badge: Shared with Community</span>
            </div>
          </div>

          {/* Seva Labh / Reward Core Principles */}
          <div className="seva-commitments" style={{ marginTop: '48px' }}>
            <span className="section-eyebrow" style={{ marginBottom: 0 }}>Seva Labh / Reward</span>
            <div style={{ marginTop: '16px' }}>
              <div className="seva-commit-item">
                <div className="seva-commit-num">1</div>
                <div className="seva-commit-body">
                  <strong>Standing orders from Day One were granted.</strong>
                </div>
              </div>
              <div className="seva-commit-item">
                <div className="seva-commit-num">2</div>
                <div className="seva-commit-body">
                  <strong>VeerNXT was built on one standing order</strong> — this platform would never profit from soldiers.
                </div>
              </div>
              <div className="seva-commit-item">
                <div className="seva-commit-num">3</div>
                <div className="seva-commit-body">
                  <strong>Everything you invest goes back to you</strong> — because it was always yours. We simply make sure it finds its way back.
                </div>
              </div>
              <div className="seva-commit-item">
                <div className="seva-commit-num">4</div>
                <div className="seva-commit-body">
                  <strong>We do not call this generosity. We call it Seva Labh / Reward.</strong>
                </div>
              </div>
              <div className="seva-commit-item">
                <div className="seva-commit-num">5</div>
                <div className="seva-commit-body">
                  <strong>Because the soldier community was always owed everything in return.</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── PARTNERS & COB BRIEFING ──────────────────────────────── */}
      <section className="section section-alt" id="partners" aria-labelledby="partners-headline">
        <div className="container" style={{ textAlign: 'center' }}>
          {/* <div className="section-eyebrow" style={{ justifyContent: 'center' }}>Company Operating Base (COB) #227</div> */}
          <h2 className="section-headline" id="partners-headline" style={{ margin: '0 auto 8px' }}>Operational 24×7</h2>
          <p className="section-sub" style={{ margin: '0 auto 24px' }}>
            Let's Start the Mission and Request Your Briefing. AMFI ARN – 362619
          </p>

          <div style={{ display: 'flex', gap: '14px', justifyContent: 'center', flexWrap: 'wrap', marginBottom: '32px' }}>
            <button onClick={onStartQuiz} className="btn btn-green">
              Let's Start the Mission and Request Your Briefing <ArrowRight size={16} />
            </button>
          </div>

          <div className="partners-grid-rows" style={{ display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}>
            <div className="partners-row" style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <div className="partner-chip">🏦 Prudent Corporate Advisory - BSE &amp; NSE Listed</div>
              <div className="partner-chip">📜 SEBI Regulated Execution</div>
              <div className="partner-chip">🔒 256-Bit Bank-Grade Encryption</div>
            </div>
            <div className="partners-row" style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <div className="partner-chip">🏛️ Company Operating Base #227</div>
              <div className="partner-chip">⏱️ Operational 24/7</div>
            </div>
          </div>
        </div>
      </section>

      {/* ── VETERAN ADVISORY DESK & CONTACT MAP ─────────────────── */}
      <section className="section" id="contact-section" aria-labelledby="contact-headline" style={{ background: 'var(--c-tint-amber, #F7F5F0)', padding: '80px 0', borderTop: '1px solid rgba(197, 160, 89, 0.3)' }}>
        <div id="contact" className="container">
          <div style={{ textAlign: 'center', maxWidth: '750px', margin: '0 auto 48px' }}>
            <div className="section-eyebrow" style={{ justifyContent: 'center', color: 'var(--c-green, #0F3A1A)' }}>
              <Award className="w-4 h-4 mr-1.5 text-[#C9A84C]" /> VEERNXT VETERAN ADVISORY DESK
            </div>
            <h2 className="section-headline" id="contact-headline" style={{ color: 'var(--c-green, #0F3A1A)', marginBottom: '14px' }}>
              Connect with our Veteran Advisory Team
            </h2>
            <p className="section-sub" style={{ color: 'var(--c-ink-3, #4A5D4E)' }}>
              Army-veteran SEBI-registered mentors &amp; financial counselors available for one-on-one guidance.
              Drop by our Company Operating Base (COB) or reach out across any channel.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '32px', alignItems: 'stretch' }}>
            {/* Contact Details Card */}
            <div style={{ background: 'var(--c-bg-0, #FFFFFF)', borderRadius: '24px', padding: '36px', border: '1px solid rgba(197, 160, 89, 0.4)', boxShadow: '0 10px 30px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h3 style={{ fontSize: '22px', fontWeight: 800, color: 'var(--c-green, #0F3A1A)', marginBottom: '8px' }}>
                  Company Operating Base (COB) #227
                </h3>
                <p style={{ fontSize: '14px', color: 'var(--c-ink-4, #666)', marginBottom: '28px' }}>
                  Dedicated financial transition mentorship for Veterans and Armed Forces Personnel.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <MapPin className="w-5 h-5 text-emerald-600" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--c-green, #0F3A1A)', fontSize: '15px' }}>Headquarters &amp; Advisory Center</div>
                      <div style={{ color: 'var(--c-ink-3, #555)', fontSize: '13px', lineHeight: 1.5, marginTop: '2px' }}>
                        225, 3rd C Cross Rd, Block 2, 3rd Stage, Basaveshwar Nagar, Bengaluru, Karnataka 560079
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'rgba(197, 160, 89, 0.1)', border: '1px solid rgba(197, 160, 89, 0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Phone className="w-5 h-5 text-[#C5A059]" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--c-green, #0F3A1A)', fontSize: '15px' }}>24/7 Helpline &amp; WhatsApp</div>
                      <div style={{ color: 'var(--c-ink-3, #555)', fontSize: '13px', lineHeight: 1.5, marginTop: '2px' }}>
                        <a href="tel:+917889530025" style={{ color: 'inherit', textDecoration: 'none' }}>+91 788 953 0025</a> • Toll-free ESM Desk: 1800-VEER-NXT
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Mail className="w-5 h-5 text-emerald-600" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--c-green, #0F3A1A)', fontSize: '15px' }}>Official Dispatch</div>
                      <div style={{ color: 'var(--c-ink-3, #555)', fontSize: '13px', lineHeight: 1.5, marginTop: '2px' }}>
                        <a href="mailto:support@veernxt.in" style={{ color: 'inherit', textDecoration: 'none' }}>support@veernxt.in</a>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'rgba(197, 160, 89, 0.1)', border: '1px solid rgba(197, 160, 89, 0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Shield className="w-5 h-5 text-[#C5A059]" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--c-green, #0F3A1A)', fontSize: '15px' }}>AMFI &amp; SEBI Regulated</div>
                      <div style={{ color: 'var(--c-ink-3, #555)', fontSize: '13px', lineHeight: 1.5, marginTop: '2px' }}>
                        AMFI ARN - 362619 • Execution via Prudent Corporate Advisory Services Ltd
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: '32px', paddingTop: '24px', borderTop: '1px solid rgba(0,0,0,0.08)', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <a
                  href="https://wa.me/917889530025"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-green"
                  style={{ flex: '1 1 auto', textAlign: 'center', padding: '12px 20px', borderRadius: '12px', fontSize: '14px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                >
                  <MessageSquare className="w-4 h-4" /> WhatsApp Veteran Mentor
                </a>
                <a
                  href="mailto:support@veernxt.in"
                  className="btn btn-gold"
                  style={{ flex: '1 1 auto', textAlign: 'center', padding: '12px 20px', borderRadius: '12px', fontSize: '14px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                >
                  <Mail className="w-4 h-4" /> Request Confidential Callback
                </a>
              </div>
            </div>

            {/* Interactive Map Card */}
            <div style={{ background: 'var(--c-bg-0, #FFFFFF)', borderRadius: '24px', overflow: 'hidden', border: '1px solid rgba(197, 160, 89, 0.4)', boxShadow: '0 10px 30px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column', minHeight: '420px' }}>
              <div style={{ padding: '20px 24px', background: 'linear-gradient(135deg, #0F3A1A 0%, #162B1C 100%)', color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Map className="w-5 h-5 text-[#C5A059]" />
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '15px' }}>VeerNXT Advisory HQ Map</div>
                    <div style={{ fontSize: '11px', color: '#C5A059' }}>Basaveshwar Nagar, Bengaluru &amp; Karnataka Reach</div>
                  </div>
                </div>
                <span style={{ background: 'rgba(16, 185, 129, 0.2)', color: 'var(--c-green, #10B981)', border: '1px solid rgba(16, 185, 129, 0.4)', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700 }}>
                  ACTIVE 24/7
                </span>
              </div>
              <div style={{ flex: '1 1 auto', width: '100%', position: 'relative', minHeight: '340px', background: 'var(--c-bg-2, #e5e3df)' }}>
                <iframe
                  title="VeerNXT Headquarters Map"
                  src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3887.809565576136!2d77.536128!3d12.983981!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3bae3ddbc71a8123%3A0x8e82c595085d3419!2sBasaveshwar%20Nagar%2C%20Bengaluru%2C%20Karnataka!5e0!3m2!1sen!2sin!4v1714567890123!5m2!1sen!2sin"
                  width="100%"
                  height="100%"
                  style={{ border: 0, position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
                  allowFullScreen=""
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                ></iframe>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── DISCLAIMER ────────────────────────────────────────────── */}
      <section id="disclaimer" aria-label="Regulatory Disclaimer">
        <div className="container" style={{ padding: '40px 20px' }}>
          <div className="disclaimer-box">
            <p><strong>REGULATORY &amp; LEGAL DISCLAIMER:</strong> VeerNXT is a technology and educational guidance platform operated for the benefit of Veterans and ex-servicemen. VeerNXT is registered with the Association of Mutual Funds in India (AMFI) as a Mutual Fund Distributor (AMFI ARN - 362619). Investment execution services are provided through <strong>Prudent Corporate Advisory Services Ltd</strong>, a SEBI-registered entity listed on BSE and NSE. Mutual Fund investments are subject to market risks, read all scheme-related documents carefully before investing. Company Operating Base (COB) #227 • Operational 24/7.</p>
          </div>
        </div>
      </section>
    </div>
  );
};

// ─── FINANCIAL GUIDANCE STYLES (QUIZ & RESULT) ──────────────────
const FinancialGuidanceStyles = () => (
  <style dangerouslySetInnerHTML={{
    __html: `
    /* ══════════════════════════════════════════════════════════
       FINANCIAL GUIDANCE — SCOPED STYLES
       ══════════════════════════════════════════════════════════ */

    .fg-wrapper {
      min-height: 100vh;
      background: var(--ios-bg);
      padding-bottom: 4rem;
    }

    /* ─── HERO ─────────────────────────────────────────────── */
    .fg-hero {
      background: linear-gradient(145deg, #0c1523 0%, #162032 40%, #1a2a3e 100%);
      padding: 5rem 2rem 4rem;
      color: white;
      text-align: center;
      position: relative;
      overflow: hidden;
    }

    .fg-hero::before {
      content: '';
      position: absolute;
      top: -50%; left: -50%; right: -50%; bottom: -50%;
      background:
        radial-gradient(circle at 30% 20%, rgba(75, 107, 50, 0.35) 0%, transparent 50%),
        radial-gradient(circle at 70% 80%, rgba(251, 191, 36, 0.15) 0%, transparent 40%);
      animation: heroGlow 8s ease-in-out infinite alternate;
    }

    @keyframes heroGlow {
      from { transform: scale(1) rotate(0deg); }
      to { transform: scale(1.1) rotate(3deg); }
    }

    .fg-hero-content {
      max-width: 720px;
      margin: 0 auto;
      position: relative;
      z-index: 2;
    }

    .fg-hero-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.15);
      padding: 0.5rem 1.25rem;
      border-radius: 100px;
      font-size: 0.8rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #fbbf24;
      margin-bottom: 2rem;
    }

    .fg-hero h1 {
      font-size: 3.25rem;
      font-weight: 800;
      letter-spacing: -0.04em;
      line-height: 1.1;
      margin-bottom: 1.25rem;
      color: white;
      background: linear-gradient(135deg, var(--c-bg-0, #ffffff) 0%, var(--c-bg-3, #e2e8f0) 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }

    .fg-hero-sub {
      font-size: 1.15rem;
      color: var(--c-ink-5, #94a3b8);
      line-height: 1.7;
      max-width: 540px;
      margin: 0 auto 2.5rem;
    }

    .fg-hero-stats {
      display: flex;
      gap: 3rem;
      justify-content: center;
      margin-bottom: 3rem;
    }

    .fg-stat {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.4rem;
    }

    .fg-stat-num {
      font-size: 2.25rem;
      font-weight: 800;
      color: white;
      line-height: 1;
      font-family: 'Quicksand', sans-serif;
    }

    .fg-stat-label {
      font-size: 0.78rem;
      color: var(--c-ink-4, #64748b);
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }

    .fg-cta-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      background: linear-gradient(135deg, var(--ios-olive-fill, var(--ios-olive-fill, var(--ios-olive))) 0%, #3d5a28 100%);
      color: white;
      padding: 1rem 2.25rem;
      border-radius: 100px;
      font-size: 1.05rem;
      font-weight: 700;
      font-family: 'Quicksand', sans-serif;
      border: none;
      cursor: pointer;
      transition: all 0.25s;
      box-shadow: 0 8px 24px rgba(75, 107, 50, 0.3);
    }

    .fg-cta-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 12px 32px rgba(75, 107, 50, 0.4);
    }

    .fg-cta-outline {
      background: transparent;
      border: 2px solid var(--ios-olive);
      color: var(--ios-olive);
      box-shadow: none;
    }

    .fg-cta-outline:hover {
      background: var(--ios-olive-fill, var(--ios-olive));
      color: white;
    }

    /* ─── CONTAINER ────────────────────────────────────────── */
    .fg-container {
      max-width: 860px;
      margin: 0 auto;
      padding: 0 1.5rem;
      position: relative;
      z-index: 10;
      margin-top: -1.5rem;
    }

    /* ─── TRUST BANNER ─────────────────────────────────────── */
    .fg-trust-banner {
      background: var(--c-bg-0, white);
      border-radius: 16px;
      padding: 1.25rem 1.75rem;
      display: flex;
      align-items: center;
      gap: 1.25rem;
      box-shadow: 0 4px 20px rgba(0,0,0,0.04);
      margin-bottom: 2.5rem;
      border: 1px solid var(--c-line-1, #f1f5f9);
    }

    .fg-trust-text {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .fg-trust-text strong {
      color: var(--c-ink-1, #0f172a);
      font-size: 1rem;
    }

    .fg-trust-text span {
      color: var(--c-ink-4, #64748b);
      font-size: 0.9rem;
      line-height: 1.5;
    }

    /* ─── SECTIONS ─────────────────────────────────────────── */
    .fg-section {
      margin-bottom: 2.5rem;
    }

    .fg-section-title {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      font-size: 1.2rem;
      font-weight: 700;
      margin-bottom: 1.25rem;
      color: var(--ios-text);
    }

    .fg-section-subtitle {
      font-size: 0.8rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--c-ink-4, #64748b);
      margin-bottom: 1rem;
    }

    /* ─── GOLDEN RULES GRID ────────────────────────────────── */
    .fg-rules-grid {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .fg-rule-card {
      display: flex;
      align-items: flex-start;
      gap: 1rem;
      background: var(--c-bg-0, white);
      padding: 1.25rem 1.5rem;
      border-radius: 14px;
      border: 1px solid #FEE2E2;
      transition: transform 0.15s;
    }

    .fg-rule-card:hover {
      transform: translateX(4px);
    }

    .fg-rule-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: var(--c-tint-red, #FEF2F2);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .fg-rule-title {
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--c-red, #991B1B);
      margin-bottom: 0.2rem;
    }

    .fg-rule-desc {
      font-size: 0.85rem;
      color: var(--c-ink-4, #64748b);
      line-height: 1.5;
    }

    /* ─── 5 LAWS ───────────────────────────────────────────── */
    .fg-laws-list {
      background: var(--c-bg-0, white);
      border-radius: 16px;
      border: 1px solid var(--c-line-1, #f1f5f9);
      overflow: hidden;
    }

    .fg-law-item {
      display: flex;
      align-items: center;
      gap: 1rem;
      padding: 1rem 1.5rem;
      border-bottom: 1px solid #f8fafc;
      font-size: 0.93rem;
      color: var(--ios-text);
      font-weight: 500;
      transition: background 0.15s;
    }

    .fg-law-item:last-child {
      border-bottom: none;
    }

    .fg-law-item:hover {
      background: var(--c-bg-1, #f8fafc);
    }

    .fg-law-num {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--ios-olive-fill, var(--ios-olive));
      color: white;
      font-size: 0.75rem;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    /* ─── BOTTOM CTA ───────────────────────────────────────── */
    .fg-bottom-cta {
      text-align: center;
      padding: 3rem 2rem;
      background: var(--c-bg-0, white);
      border-radius: 20px;
      border: 1px solid var(--c-line-1, #f1f5f9);
      box-shadow: 0 4px 20px rgba(0,0,0,0.03);
    }

    .fg-bottom-cta h3 {
      font-size: 1.5rem;
      font-weight: 800;
      margin-bottom: 0.5rem;
    }

    .fg-bottom-cta p {
      color: var(--c-ink-4, #64748b);
      margin-bottom: 1.75rem;
      font-size: 1rem;
    }

    /* ═══════════════════════════════════════════════════════════
       QUIZ PHASE
       ═══════════════════════════════════════════════════════════ */
    .fg-quiz-container {
      max-width: 680px;
      margin: 0 auto;
      padding: 2rem 1.5rem;
    }

    .fg-progress-header {
      display: flex;
      align-items: center;
      gap: 1rem;
      margin-bottom: 1.5rem;
    }

    .fg-progress-bar {
      display: flex;
      gap: 5px;
      flex: 1;
    }

    .fg-progress-step {
      height: 4px;
      flex: 1;
      border-radius: 2px;
      background: var(--c-bg-3, #e2e8f0);
      transition: background 0.4s;
    }

    .fg-progress-step.done {
      background: #1D9E75;
    }

    .fg-progress-step.active {
      background: linear-gradient(90deg, #1D9E75, #EF9F27);
    }

    .fg-progress-label {
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--c-ink-5, #94a3b8);
      white-space: nowrap;
    }

    .fg-question-card {
      background: var(--c-bg-0, white);
      border-radius: 20px;
      padding: 2.5rem 2rem;
      box-shadow: 0 4px 24px rgba(0,0,0,0.04);
      border: 1px solid var(--c-line-1, #f1f5f9);
    }

    .fg-q-label {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ios-olive);
      margin-bottom: 0.75rem;
    }

    .fg-q-text {
      font-size: 1.35rem;
      font-weight: 700;
      line-height: 1.4;
      color: var(--ios-text);
      margin-bottom: 0.5rem;
    }

    .fg-q-sub {
      font-size: 0.88rem;
      color: var(--c-ink-4, #64748b);
      line-height: 1.5;
      margin-bottom: 2rem;
    }

    /* ─── OPTIONS ───────────────────────────────────────────── */
    .fg-options {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .fg-option {
      display: flex;
      align-items: center;
      gap: 0.9rem;
      padding: 1rem 1.25rem;
      border: 1.5px solid var(--c-line-2, #e2e8f0);
      border-radius: 14px;
      cursor: pointer;
      transition: all 0.2s;
      background: var(--c-bg-0, white);
    }

    .fg-option:hover {
      border-color: #1D9E75;
      background: var(--c-tint-green, #f8fdf9);
    }

    .fg-option.selected {
      border-color: #1D9E75;
      background: var(--c-tint-green, #E1F5EE);
      box-shadow: 0 0 0 1px #1D9E75;
    }

    .fg-opt-key {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--c-bg-2, #f1f5f9);
      border: 1.5px solid var(--c-line-2, #e2e8f0);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.8rem;
      font-weight: 700;
      color: var(--c-ink-4, #64748b);
      flex-shrink: 0;
      transition: all 0.2s;
    }

    .fg-opt-key.selected {
      background: #1D9E75;
      border-color: #1D9E75;
      color: white;
    }

    .fg-opt-body {
      flex: 1;
    }

    .fg-opt-title {
      font-size: 0.95rem;
      font-weight: 600;
      color: var(--ios-text);
    }

    .fg-opt-sub {
      font-size: 0.8rem;
      color: var(--c-ink-5, #94a3b8);
      margin-top: 0.15rem;
      line-height: 1.4;
    }

    /* ─── AMOUNT GRID ──────────────────────────────────────── */
    .fg-amount-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 0.65rem;
    }

    .fg-amt-card {
      border: 1.5px solid var(--c-line-2, #e2e8f0);
      border-radius: 14px;
      padding: 1.15rem 1rem;
      text-align: center;
      cursor: pointer;
      transition: all 0.2s;
      background: var(--c-bg-0, white);
    }

    .fg-amt-card:hover {
      border-color: #1D9E75;
      background: var(--c-tint-green, #f8fdf9);
    }

    .fg-amt-card.selected {
      border-color: #1D9E75;
      background: var(--c-tint-green, #E1F5EE);
      box-shadow: 0 0 0 1px #1D9E75;
    }

    .fg-amt-main {
      font-size: 1.1rem;
      font-weight: 700;
      color: var(--ios-text);
    }

    .fg-amt-card.selected .fg-amt-main {
      color: var(--c-green, #085041);
    }

    .fg-amt-sub {
      font-size: 0.72rem;
      color: var(--c-ink-5, #94a3b8);
      margin-top: 0.25rem;
    }

    /* ─── NAVIGATION ───────────────────────────────────────── */
    .fg-nav-row {
      display: flex;
      gap: 0.75rem;
      margin-top: 2rem;
      align-items: center;
    }

    .fg-nav-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.85rem 1.75rem;
      border-radius: 100px;
      font-size: 0.92rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.2s;
      border: 1.5px solid var(--c-line-2, #e2e8f0);
      background: var(--c-bg-0, white);
      color: var(--ios-text);
      font-family: 'Quicksand', sans-serif;
    }

    .fg-nav-back:hover {
      background: var(--c-bg-1, #f8fafc);
    }

    .fg-nav-primary {
      background: var(--ios-olive-fill, var(--ios-olive));
      border-color: var(--ios-olive);
      color: white;
      box-shadow: 0 4px 12px rgba(75, 107, 50, 0.2);
    }

    .fg-nav-primary:hover:not(.disabled) {
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(75, 107, 50, 0.3);
    }

    .fg-nav-primary.disabled {
      opacity: 0.35;
      cursor: not-allowed;
      transform: none;
      box-shadow: none;
    }

    /* ═══════════════════════════════════════════════════════════
       RESULT PHASE
       ═══════════════════════════════════════════════════════════ */
    .fg-result-container {
      max-width: 780px;
      margin: 0 auto;
      padding: 2rem 1.5rem;
    }

    .fg-profile-header {
      border-radius: 20px;
      padding: 2.5rem;
      border: 1.5px solid;
      margin-bottom: 2rem;
      text-align: center;
    }

    .fg-profile-emoji {
      font-size: 3rem;
      margin-bottom: 1rem;
    }

    .fg-profile-badge {
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-bottom: 0.5rem;
    }

    .fg-profile-name {
      font-size: 2rem;
      font-weight: 800;
      letter-spacing: -0.03em;
      margin-bottom: 0.75rem;
    }

    .fg-profile-desc {
      font-size: 0.95rem;
      color: var(--c-ink-2, #334155);
      line-height: 1.7;
      max-width: 580px;
      margin: 0 auto 1.25rem;
    }

    .fg-profile-meta {
      display: flex;
      gap: 0.6rem;
      justify-content: center;
      flex-wrap: wrap;
    }

    .fg-meta-pill {
      padding: 0.4rem 1rem;
      border-radius: 100px;
      font-size: 0.8rem;
      font-weight: 600;
    }

    /* ─── URGENCY PILLS ────────────────────────────────────── */
    .fg-urgency-strip {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .fg-urgency-pill {
      font-size: 0.78rem;
      font-weight: 600;
      padding: 0.4rem 0.85rem;
      border-radius: 100px;
      border: 1px solid;
    }

    .fg-urgency-pill.critical {
      background: var(--c-tint-red, #FEF2F2);
      border-color: #FECACA;
      color: var(--c-red, #991B1B);
    }

    .fg-urgency-pill.high {
      background: var(--c-tint-amber, #FEF3C7);
      border-color: #FDE68A;
      color: var(--c-amber, #92400E);
    }

    .fg-urgency-pill.medium {
      background: var(--c-tint-green, #E1F5EE);
      border-color: #A7F3D0;
      color: var(--c-green, #065F46);
    }

    /* ─── SIP BOX ──────────────────────────────────────────── */
    .fg-sip-box {
      background: var(--c-tint-green, #f8fdf9);
      border-left: 4px solid #1D9E75;
      border-radius: 0 14px 14px 0;
      padding: 1.5rem 1.75rem;
      margin-bottom: 2rem;
    }

    .fg-sip-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--c-ink-4, #64748b);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.4rem;
    }

    .fg-sip-val {
      font-size: 1.75rem;
      font-weight: 800;
      color: var(--c-green, #085041);
      font-family: 'Quicksand', sans-serif;
    }

    .fg-sip-sub {
      font-size: 0.82rem;
      color: var(--c-ink-4, #64748b);
      margin-top: 0.4rem;
      line-height: 1.5;
    }

    /* ─── ALLOCATION GRID ──────────────────────────────────── */
    .fg-alloc-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 0.75rem;
    }

    .fg-alloc-card {
      border: 1px solid var(--c-line-1, #f1f5f9);
      border-radius: 14px;
      padding: 1.25rem;
      background: var(--c-bg-0, white);
      transition: transform 0.15s, box-shadow 0.15s;
    }

    .fg-alloc-card:hover {
      transform: translateY(-2px);
      box-shadow: 0 8px 20px rgba(0,0,0,0.04);
    }

    .fg-alloc-pct {
      font-size: 1.5rem;
      font-weight: 800;
      font-family: 'Quicksand', sans-serif;
      margin-bottom: 0.25rem;
    }

    .fg-alloc-product {
      font-size: 0.88rem;
      font-weight: 600;
      color: var(--ios-text);
      margin-bottom: 0.2rem;
    }

    .fg-alloc-amt {
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--c-ink-4, #64748b);
      margin-bottom: 0.5rem;
    }

    .fg-alloc-why {
      font-size: 0.78rem;
      color: var(--c-ink-5, #94a3b8);
      line-height: 1.5;
    }

    /* ─── ALLOCATION BAR ───────────────────────────────────── */
    .fg-alloc-bar-container {
      margin-bottom: 2.5rem;
    }

    .fg-alloc-bar {
      display: flex;
      height: 12px;
      border-radius: 6px;
      overflow: hidden;
      margin-bottom: 1rem;
      box-shadow: inset 0 1px 3px rgba(0,0,0,0.08);
    }

    .fg-alloc-bar-segment {
      transition: width 0.5s ease;
    }

    .fg-alloc-bar-labels {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }

    .fg-alloc-bar-label {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.72rem;
      color: var(--c-ink-4, #64748b);
    }

    .fg-bar-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    /* ─── PILLARS ──────────────────────────────────────────── */
    .fg-pillars {
      border-radius: 16px;
      padding: 1.5rem 1.75rem;
      margin-bottom: 2.5rem;
      border: 1.5px solid;
    }

    .fg-pillars-title {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin-bottom: 1rem;
      color: var(--c-ink-2, #334155);
    }

    .fg-pillar-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 0.6rem;
      font-size: 0.88rem;
      font-weight: 500;
      color: var(--c-ink-2, #334155);
    }

    .fg-pillar-row:last-child {
      margin-bottom: 0;
    }

    .fg-pillar-num {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      color: white;
      font-size: 0.7rem;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    /* ─── CONSULTANT CTA ───────────────────────────────────── */
    .fg-consultant-cta {
      background: linear-gradient(145deg, #0c1523, #1a2a3e);
      border-radius: 20px;
      padding: 3rem 2.5rem;
      text-align: center;
      color: white;
      margin-bottom: 2rem;
    }

    .fg-consultant-icon {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: linear-gradient(135deg, #25D366, #128C7E);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto 1.25rem;
    }

    .fg-consultant-cta h3 {
      font-size: 1.5rem;
      font-weight: 800;
      color: white;
      margin-bottom: 0.75rem;
    }

    .fg-consultant-cta > p {
      color: var(--c-ink-5, #94a3b8);
      font-size: 0.95rem;
      line-height: 1.6;
      margin-bottom: 2rem;
      max-width: 480px;
      margin-left: auto;
      margin-right: auto;
    }

    .fg-consultant-user-info {
      display: flex;
      gap: 1.5rem;
      justify-content: center;
      flex-wrap: wrap;
      margin-bottom: 2rem;
    }

    .fg-user-detail {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      text-align: left;
      background: rgba(255,255,255,0.06);
      padding: 0.75rem 1.25rem;
      border-radius: 12px;
      border: 1px solid rgba(255,255,255,0.08);
    }

    .fg-user-label {
      font-size: 0.68rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--c-ink-4, #64748b);
    }

    .fg-user-value {
      font-size: 0.95rem;
      font-weight: 600;
      color: white;
    }

    .fg-wa-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
      background: linear-gradient(135deg, #25D366, #128C7E);
      color: white;
      padding: 1rem 2.5rem;
      border-radius: 100px;
      font-size: 1.05rem;
      font-weight: 700;
      font-family: 'Quicksand', sans-serif;
      border: none;
      cursor: pointer;
      transition: all 0.25s;
      box-shadow: 0 8px 24px rgba(37, 211, 102, 0.25);
    }

    .fg-wa-btn:hover:not(:disabled) {
      transform: translateY(-2px);
      box-shadow: 0 12px 32px rgba(37, 211, 102, 0.35);
    }

    .fg-wa-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .fg-wa-note {
      font-size: 0.78rem;
      color: var(--c-ink-4, #64748b);
      margin-top: 1rem;
      line-height: 1.5;
    }

    /* ─── ACTION ROW ───────────────────────────────────────── */
    .fg-action-row {
      display: flex;
      gap: 0.75rem;
      justify-content: center;
    }

    .fg-action-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.75rem 1.5rem;
      border-radius: 100px;
      font-size: 0.88rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      border: 1.5px solid var(--c-line-2, #e2e8f0);
      background: var(--c-bg-0, white);
      color: var(--ios-text);
      font-family: 'Quicksand', sans-serif;
    }

    .fg-action-btn:hover {
      background: var(--c-bg-1, #f8fafc);
      border-color: var(--c-line-3, #cbd5e1);
    }

    .fg-action-restart {
      color: var(--ios-olive);
      border-color: var(--ios-olive);
    }

    .fg-action-restart:hover {
      background: var(--ios-olive-fill, var(--ios-olive));
      color: white;
    }

    /* ═══════════════════════════════════════════════════════════
       SUBMITTED PHASE
       ═══════════════════════════════════════════════════════════ */
    .fg-submitted-container {
      max-width: 560px;
      margin: 0 auto;
      padding: 4rem 1.5rem;
      text-align: center;
    }

    .fg-success-icon {
      margin-bottom: 1.5rem;
      animation: scaleIn 0.5s cubic-bezier(0.22, 1, 0.36, 1);
    }

    @keyframes scaleIn {
      from { transform: scale(0.5); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }

    .fg-success-title {
      font-size: 2rem;
      font-weight: 800;
      letter-spacing: -0.03em;
      margin-bottom: 0.75rem;
    }

    .fg-success-sub {
      font-size: 1.05rem;
      color: var(--c-ink-4, #64748b);
      line-height: 1.7;
      margin-bottom: 2.5rem;
    }

    .fg-success-card {
      background: var(--c-bg-0, white);
      border-radius: 16px;
      padding: 1.5rem;
      border: 1px solid var(--c-line-1, #f1f5f9);
      box-shadow: 0 4px 12px rgba(0,0,0,0.03);
      margin-bottom: 2.5rem;
      text-align: left;
    }

    .fg-success-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.75rem 0;
      border-bottom: 1px solid #f8fafc;
    }

    .fg-success-row:last-child {
      border-bottom: none;
    }

    .fg-success-label {
      font-size: 0.85rem;
      color: var(--c-ink-5, #94a3b8);
      font-weight: 500;
    }

    .fg-success-value {
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--ios-text);
    }

    .fg-success-actions {
      display: flex;
      gap: 0.75rem;
      justify-content: center;
      flex-wrap: wrap;
    }

    /* ─── PRINT STYLES ─────────────────────────────────────── */
    @media print {
      .fg-consultant-cta, .fg-action-row, .fg-wa-btn, .fg-nav-row,
      .fg-hero, .fg-trust-banner, .fg-bottom-cta, header, footer { display: none !important; }
      .fg-wrapper { background: var(--c-bg-0, white) !important; }
      .fg-result-container { padding: 1rem !important; }
    }

    /* ─── RESPONSIVE ───────────────────────────────────────── */
    @media (max-width: 768px) {
      .fg-hero { padding: 3.5rem 1.5rem 3rem; }
      .fg-hero h1 { font-size: 2.25rem; }
      .fg-hero-stats { flex-direction: row; gap: 1.5rem; }
      .fg-hero-sub { font-size: 1rem; }
      .fg-trust-banner { flex-direction: column; text-align: center; }
      .fg-question-card { padding: 1.75rem 1.25rem; }
      .fg-q-text { font-size: 1.15rem; }
      .fg-profile-header { padding: 2rem 1.5rem; }
      .fg-profile-name { font-size: 1.5rem; }
      .fg-consultant-cta { padding: 2rem 1.5rem; }
      .fg-consultant-cta h3 { font-size: 1.25rem; }
      .fg-consultant-user-info { flex-direction: column; align-items: stretch; }
      .fg-alloc-grid { grid-template-columns: 1fr; }
      .fg-amount-grid { grid-template-columns: repeat(2, 1fr); }
      .fg-nav-row { flex-wrap: wrap; }
      .fg-success-actions { flex-direction: column; }
    }

    @media (max-width: 480px) {
      .fg-hero h1 { font-size: 1.75rem; }
      .fg-stat-num { font-size: 1.75rem; }
      .fg-amount-grid { grid-template-columns: repeat(2, 1fr); }
      .fg-profile-emoji { font-size: 2rem; }
    }
  `}} />
);

export default FinancialGuidance;

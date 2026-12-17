import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  MapPin,
  Phone,
  Mail,
  Clock,
  Apple,
  PlaySquare,
  Languages,
  ChevronDown,
  Check,
  Target,
  Briefcase,
  TrendingUp,
  BookOpen,
  Sparkles,
  Compass,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLandingVideoId } from '../../lib/videoStore';
import { useSeo } from '../../lib/useSeo';

// ─── NAVBAR ──────────────────────────────────────────────────────────────────

const NavBar = () => {
  const { t, i18n } = useTranslation();
  const [isLangOpen, setIsLangOpen] = useState(false);

  const languages = [
    { code: 'en', name: 'English' },
    { code: 'hi', name: 'हिन्दी (Hindi)' },
    { code: 'ta', name: 'தமிழ் (Tamil)' },
    { code: 'mr', name: 'मराठी (Marathi)' },
    { code: 'te', name: 'తెలుగు (Telugu)' },
    { code: 'kn', name: 'ಕನ್ನಡ (Kannada)' },
  ];

  const currentLang = languages.find((l) => l.code === i18n.language) || languages[0];

  return (
    <header className="sticky top-0 z-50 w-full bg-[#09180f]/90 backdrop-blur-xl border-b border-white/10 text-white">
      <nav className="w-full py-3.5 px-6 max-w-7xl mx-auto flex justify-between items-center gap-6">
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          <img
            src="/logo.png"
            alt="VeerNXT"
            className="h-9 md:h-11 w-auto object-contain"
          />
        </Link>

        <div className="hidden md:flex items-center gap-7 text-xs font-semibold tracking-wider uppercase text-white/75">
          <a href="#mission" className="hover:text-[#9fd372] transition-colors">Mission</a>
          <a href="#capabilities" className="hover:text-[#9fd372] transition-colors">Capabilities</a>
          <a href="#how-it-works" className="hover:text-[#9fd372] transition-colors">How It Works</a>
          <a href="#employers" className="hover:text-[#9fd372] transition-colors">Employers</a>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="relative"
            onMouseEnter={() => setIsLangOpen(true)}
            onMouseLeave={() => setIsLangOpen(false)}
          >
            <button
              type="button"
              onClick={() => setIsLangOpen((v) => !v)}
              className="text-xs font-semibold flex items-center gap-1.5 text-white/85 hover:text-[#9fd372] transition-colors px-3 py-2 rounded-full border border-white/15 bg-white/5"
            >
              <Languages className="w-3.5 h-3.5" />
              <span className="hidden sm:inline uppercase">{currentLang.code}</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${isLangOpen ? 'rotate-180' : ''}`} />
            </button>

            <AnimatePresence>
              {isLangOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="absolute top-full right-0 mt-2 w-48 bg-[#0f2417] rounded-2xl shadow-2xl border border-white/15 overflow-hidden py-1.5 z-50"
                >
                  {languages.map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => {
                        i18n.changeLanguage(lang.code);
                        setIsLangOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-4 py-2.5 hover:bg-white/10 transition-colors text-left ${
                        i18n.language === lang.code ? 'text-[#9fd372] bg-white/5' : 'text-white/80'
                      }`}
                    >
                      <span className="text-xs font-semibold tracking-tight">{lang.name}</span>
                      {i18n.language === lang.code && <Check className="w-3.5 h-3.5 text-[#9fd372] ml-auto" />}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <Link
            to="/login"
            className="bg-[#8BB85C] hover:bg-[#9fd372] text-[#07140c] font-extrabold px-5 py-2.5 rounded-full text-xs uppercase tracking-wider transition-all shadow-lg shadow-[#8BB85C]/25 inline-flex items-center gap-1.5"
          >
            {t('landing.hero.cta')}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </nav>
    </header>
  );
};

// ─── HERO ────────────────────────────────────────────────────────────────────

const Hero = () => {
  const { t, i18n } = useTranslation();
  const isEnglish = i18n.language === 'en';

  const hudPillars = [
    { icon: Target, label: 'Eligibility Engine', value: '500+ Govt & Corporate Paths' },
    { icon: BookOpen, label: 'Learning Arena', value: 'Guides, Précis & Mock Tests' },
    { icon: TrendingUp, label: 'Gratuity & Pension Planner', value: 'Retirement Corpus Allocation' },
    { icon: Briefcase, label: 'ATS CV & Hiring', value: 'Military-to-Corporate Mapping' },
  ];

  return (
    <section className="relative min-h-[86vh] flex items-center overflow-hidden bg-[#07140c]">
      <div className="absolute inset-0 z-0">
        <video
          autoPlay
          loop
          muted
          playsInline
          poster="/hero/hero_image.jpg"
          src="/hero_video1.mp4"
          className="w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#07140c]/95 via-[#091c11]/80 to-[#07140c]/60" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07140c] via-transparent to-transparent" />
      </div>

      <div className="max-w-7xl mx-auto px-6 py-16 md:py-24 relative z-10 w-full">
        <div className="grid lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65 }}
            className="lg:col-span-7 text-white"
          >
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/10 border border-[#C9A84C]/35 backdrop-blur-md mb-6">
              <span className="w-2 h-2 rounded-full bg-[#8BB85C] animate-pulse" />
              <span className="text-[11px] font-bold tracking-[0.18em] text-[#e7d28b] uppercase">
                {t('landing.hero.subtitle')}
              </span>
            </div>

            <h1
              className={`font-black tracking-tight mb-6 ${
                isEnglish ? 'text-5xl sm:text-6xl lg:text-7xl leading-[0.98]' : 'text-4xl sm:text-5xl lg:text-6xl leading-tight'
              }`}
            >
              {t('landing.hero.title_1')}{' '}
              <span className="text-[#9fd372]">{t('landing.hero.title_2')}</span>
              <br />
              {t('landing.hero.title_3')}
            </h1>

            <div className="flex flex-wrap gap-3 mb-9">
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-medium text-gray-200">
                <CheckCircle2 className="w-4 h-4 text-[#8BB85C] shrink-0" />
                <span>{t('landing.hero.gov')}</span>
              </div>
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-medium text-gray-200">
                <ShieldCheck className="w-4 h-4 text-[#C9A84C] shrink-0" />
                <span>{t('landing.hero.veteran')}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Link
                to="/login"
                className="bg-[#8BB85C] hover:bg-[#9fd372] text-[#07140c] px-7 py-4 rounded-full text-xs font-black tracking-widest uppercase inline-flex items-center gap-2.5 group shadow-2xl shadow-[#8BB85C]/30 transition-all"
              >
                {t('landing.hero.cta')}
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </Link>
              <a
                href="#how-it-works"
                className="px-6 py-4 rounded-full text-xs font-bold tracking-widest uppercase text-white/90 border border-white/20 hover:border-white/45 hover:bg-white/10 transition-all inline-flex items-center gap-2"
              >
                <Compass className="w-4 h-4 text-[#C9A84C]" />
                See How It Works
              </a>
            </div>
          </motion.div>

          {/* Smart Tactical Overview Card */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.15 }}
            className="lg:col-span-5 hidden lg:block"
          >
            <div className="rounded-3xl bg-[#0e2216]/85 border border-white/15 backdrop-blur-xl p-6 shadow-2xl">
              <div className="flex items-center justify-between pb-4 mb-5 border-b border-white/10">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#C9A84C]">
                    COMMAND BRIEFING
                  </span>
                  <h2 className="text-lg font-extrabold text-white mt-0.5">
                    Second Mission Suite
                  </h2>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#8BB85C]/20 text-[#9fd372] border border-[#8BB85C]/30">
                  Zero Cost
                </span>
              </div>

              <div className="space-y-3">
                {hudPillars.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={idx}
                      className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 hover:border-[#8BB85C]/40 transition-colors"
                    >
                      <div className="w-10 h-10 rounded-xl bg-[#4b6b32]/35 border border-[#8BB85C]/30 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-[#9fd372]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white">{item.label}</p>
                        <p className="text-[11px] text-gray-300 truncate">{item.value}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between text-[11px] text-gray-300">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#C9A84C]" />
                  7-Stage Guided Transition
                </span>
                <span className="font-bold text-[#9fd372]">Built for Veterans</span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

// ─── WHAT IS VEERNXT? (BENTO SHOWCASE) ───────────────────────────────────────

const WhatIsVeerNXT = () => {
  const { t, i18n } = useTranslation();
  const videoId = useLandingVideoId(i18n.language);

  const stats = [
    { val: t('landing.whatIs.stat_1_val'), label: t('landing.whatIs.stat_1_label') },
    { val: t('landing.whatIs.stat_2_val'), label: t('landing.whatIs.stat_2_label') },
    { val: t('landing.whatIs.stat_3_val'), label: t('landing.whatIs.stat_3_label') },
  ];

  return (
    <section id="mission" className="py-20 md:py-24 bg-[#f7f9f5] text-gray-900">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid lg:grid-cols-12 gap-10 items-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.55 }}
            className="lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#4b6b32] tracking-[0.18em] uppercase">
              <span className="w-7 h-[2px] bg-[#4b6b32]" />
              {t('landing.whatIs.badge')}
            </div>

            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-[1.05]">
              {t('landing.whatIs.title_1')}{' '}
              <span className="text-[#4b6b32]">{t('landing.whatIs.title_2')}</span>
            </h2>

            <p className="text-gray-600 text-base md:text-lg leading-relaxed">
              {t('landing.whatIs.desc')}
            </p>

            <div className="grid grid-cols-3 gap-3.5 pt-2">
              {stats.map((s, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-2xl bg-white border border-gray-200/90 shadow-sm"
                >
                  <p className="text-2xl md:text-3xl font-black text-[#0d2216] tracking-tight">{s.val}</p>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#4b6b32] mt-1 leading-snug">
                    {s.label}
                  </p>
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.55, delay: 0.1 }}
            className="lg:col-span-6"
          >
            <div className="rounded-3xl overflow-hidden shadow-2xl border border-[#4b6b32]/20 bg-black aspect-video relative">
              <iframe
                className="w-full h-full"
                src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0&mute=1&rel=0&modestbranding=1`}
                title="VeerNXT Introduction Video"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

// ─── PRIMARY SERVICE OFFERINGS ───────────────────────────────────────────────

const PrimaryServiceOfferings = () => {
  const { t } = useTranslation();
  const serviceOfferings = [
    {
      num: '01',
      image: '/homepage/F3A.png',
      title: t('landing.services.card1_title'),
      objective: t('landing.services.card1_obj'),
      bullets: [
        { title: t('landing.services.card1_b1_t'), desc: t('landing.services.card1_b1_d') },
        { title: t('landing.services.card1_b2_t'), desc: t('landing.services.card1_b2_d') },
        { title: t('landing.services.card1_b3_t'), desc: t('landing.services.card1_b3_d') },
      ],
    },
    {
      num: '02',
      image: '/homepage/F3_B.png',
      title: t('landing.services.card2_title'),
      objective: t('landing.services.card2_obj'),
      bullets: [
        { title: t('landing.services.card2_b1_t'), desc: t('landing.services.card2_b1_d') },
        { title: t('landing.services.card2_b2_t'), desc: t('landing.services.card2_b2_d') },
        { title: t('landing.services.card2_b3_t'), desc: t('landing.services.card2_b3_d') },
      ],
    },
  ];

  return (
    <section id="capabilities" className="py-20 md:py-24 bg-white text-gray-900">
      <div className="max-w-7xl mx-auto px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#4b6b32] tracking-[0.18em] mb-3 uppercase">
              <span className="w-7 h-[2px] bg-[#4b6b32]" />
              {t('landing.services.badge')}
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight">
              {t('landing.services.title_1')}{' '}
              <span className="text-[#4b6b32]">{t('landing.services.title_2')}</span>
            </h2>
          </div>

          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#4b6b32] hover:text-[#0d2216] transition-colors shrink-0"
          >
            {t('landing.hero.cta')} <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid md:grid-cols-2 gap-8">
          {serviceOfferings.map((service, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: i * 0.1 }}
              className="rounded-3xl bg-[#f7f9f5] border border-gray-200 p-6 md:p-8 hover:border-[#4b6b32]/40 hover:shadow-xl transition-all duration-300 group flex flex-col"
            >
              <div className="w-full aspect-video rounded-2xl overflow-hidden mb-6 relative bg-gray-900">
                <img
                  src={service.image}
                  alt={service.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                <span className="absolute top-3.5 left-3.5 px-3 py-1 rounded-full bg-[#09180f]/85 text-[#9fd372] text-xs font-black tracking-wider border border-white/15">
                  PILLAR {service.num}
                </span>
              </div>

              <h3 className="text-2xl font-black tracking-tight mb-2 text-[#0d2216]">
                {service.title}
              </h3>
              <p className="text-sm font-semibold text-[#4b6b32] mb-5">
                {service.objective}
              </p>

              <ul className="space-y-3.5 mt-auto">
                {service.bullets.map((b, j) => (
                  <li key={j} className="flex items-start gap-3 p-3 rounded-2xl bg-white border border-gray-200/80">
                    <CheckCircle2 className="w-4 h-4 text-[#4b6b32] shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-gray-900 text-sm block">{b.title}</strong>
                      <span className="text-gray-600 text-xs leading-relaxed">{b.desc}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};

// ─── ONBOARDING PROCESS ──────────────────────────────────────────────────────

const OnboardingProcess = () => {
  const { t } = useTranslation();
  const onboardingSteps = [
    { num: '01', title: t('landing.onboarding.s1_t'), desc: t('landing.onboarding.s1_d'), image: '/homepage/F4_A.png' },
    { num: '02', title: t('landing.onboarding.s2_t'), desc: t('landing.onboarding.s2_d'), image: '/homepage/F4B.png' },
    { num: '03', title: t('landing.onboarding.s3_t'), desc: t('landing.onboarding.s3_d'), image: '/homepage/F4C.png' },
    { num: '04', title: t('landing.onboarding.s4_t'), desc: t('landing.onboarding.s4_d'), image: '/homepage/F4D.png' },
  ];

  return (
    <section id="how-it-works" className="py-20 md:py-24 bg-[#f7f9f5] text-gray-900 border-t border-gray-200/70">
      <div className="max-w-7xl mx-auto px-6">
        <div className="mb-12">
          <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#4b6b32] tracking-[0.18em] mb-3 uppercase">
            <span className="w-7 h-[2px] bg-[#4b6b32]" />
            {t('landing.onboarding.badge')}
          </div>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight">
            {t('landing.onboarding.title_1')}{' '}
            <span className="text-[#4b6b32]">{t('landing.onboarding.title_2')}</span>
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {onboardingSteps.map((step, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, delay: i * 0.08 }}
              className="bg-white border border-gray-200 rounded-3xl p-5 hover:shadow-xl hover:border-[#4b6b32]/40 transition-all group flex flex-col"
            >
              <div className="w-full h-36 rounded-2xl overflow-hidden mb-5 relative bg-gray-900">
                <img
                  src={step.image}
                  alt={step.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                <span className="absolute bottom-2.5 left-3 text-xs font-black tracking-widest text-[#e7d28b]">
                  STEP {step.num}
                </span>
              </div>
              <h3 className="text-base font-extrabold tracking-tight mb-2 text-gray-900 group-hover:text-[#4b6b32] transition-colors">
                {step.title}
              </h3>
              <p className="text-gray-600 text-xs leading-relaxed flex-grow">
                {step.desc}
              </p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};

// ─── REGULATORY COMPLIANCE (DARK CONTRAST BAND) ──────────────────────────────

const RegulatoryCompliance = () => {
  const { t } = useTranslation();
  const validations = [
    { image: '/homepage/F5A.png', title: t('landing.regulatory.c1_t'), subtitle: t('landing.regulatory.c1_st'), desc: t('landing.regulatory.c1_d') },
    { image: '/homepage/F5B.png', title: t('landing.regulatory.c2_t'), subtitle: t('landing.regulatory.c2_st'), desc: t('landing.regulatory.c2_d') },
    { image: '/homepage/F5C.png', title: t('landing.regulatory.c3_t'), subtitle: t('landing.regulatory.c3_st'), desc: t('landing.regulatory.c3_d') },
  ];

  return (
    <section className="py-20 md:py-24 bg-[#09180f] text-white relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 relative z-10">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="inline-block text-[11px] font-bold uppercase tracking-[0.2em] text-[#C9A84C] mb-3">
            TRUST &amp; GOVERNANCE
          </span>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight">
            {t('landing.regulatory.title_1')}{' '}
            <span className="text-[#9fd372]">{t('landing.regulatory.title_2')}</span>
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {validations.map((val, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, delay: i * 0.08 }}
              className="rounded-3xl bg-white/[0.04] border border-white/10 p-6 hover:border-[#8BB85C]/45 transition-all group flex flex-col"
            >
              <div className="w-full aspect-video rounded-2xl overflow-hidden mb-5 bg-black/40 relative">
                <img
                  src={val.image}
                  alt={val.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
              </div>
              <h3 className="text-lg font-bold tracking-tight mb-1 text-white">{val.title}</h3>
              <p className="text-xs font-bold text-[#9fd372] mb-3 uppercase tracking-wider">{val.subtitle}</p>
              <p className="text-gray-300 text-xs leading-relaxed flex-grow">{val.desc}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};

// ─── EMPLOYER PORTAL ─────────────────────────────────────────────────────────

const EmployerPortal = () => {
  const { t } = useTranslation();
  return (
    <section id="employers" className="py-20 md:py-24 bg-white text-gray-900">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid lg:grid-cols-12 items-center gap-12">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="lg:col-span-6 space-y-5"
          >
            <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#4b6b32] tracking-[0.18em] uppercase">
              <span className="w-7 h-[2px] bg-[#4b6b32]" /> {t('landing.employer.badge')}
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-tight">
              {t('landing.employer.title_1')}{' '}
              <span className="text-[#4b6b32]">{t('landing.employer.title_2')}</span>
            </h2>
            <p className="text-gray-600 leading-relaxed text-base md:text-lg max-w-xl">
              {t('landing.employer.desc')}
            </p>
            <div className="pt-2">
              <Link
                to="/login"
                className="bg-[#4b6b32] hover:bg-[#3b5626] text-white px-7 py-4 rounded-full text-xs font-black tracking-widest uppercase inline-flex items-center gap-2.5 group shadow-lg shadow-[#4b6b32]/25 transition-all"
              >
                {t('landing.hero.cta')} <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </Link>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="lg:col-span-6"
          >
            <div className="aspect-video rounded-3xl overflow-hidden border border-gray-200 shadow-2xl bg-gray-900">
              <img
                src="/homepage/emplyer portal.png"
                alt="Employer Portal"
                className="w-full h-full object-cover"
              />
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

// ─── CTA SECTION ─────────────────────────────────────────────────────────────

const CTASection = () => {
  const { t } = useTranslation();
  return (
    <section className="py-20 md:py-24 bg-[#f7f9f5] border-t border-gray-200 text-gray-900">
      <div className="max-w-6xl mx-auto px-6">
        <div className="rounded-3xl bg-white border border-gray-200 shadow-xl p-8 md:p-12 grid md:grid-cols-12 items-center gap-10">
          <div className="md:col-span-7 space-y-6">
            <h2 className="text-3xl md:text-5xl font-black tracking-tight leading-tight">
              {t('landing.cta.title_1')}{' '}
              <span className="text-[#4b6b32]">{t('landing.cta.title_2')}</span>
            </h2>
            <p className="text-gray-600 text-base leading-relaxed">
              {t('landing.cta.desc')}
            </p>

            <div className="pt-2">
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-gray-900 mb-3">
                {t('landing.cta.steps_title')}
              </h3>
              <ol className="space-y-2.5 text-sm text-gray-600 list-decimal pl-5">
                <li>{t('landing.cta.step_1')}</li>
                <li>{t('landing.cta.step_2')}</li>
                <li>{t('landing.cta.step_3')}</li>
              </ol>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/login"
                className="bg-[#4b6b32] hover:bg-[#3b5626] text-white px-8 py-4 rounded-full text-xs font-black tracking-widest uppercase inline-flex items-center gap-2.5 group shadow-lg shadow-[#4b6b32]/25 transition-all"
              >
                {t('landing.onboarding.cta')} <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </Link>
              <div className="bg-gray-100 text-gray-600 border border-gray-200 rounded-full px-4 py-3 text-xs font-bold uppercase inline-flex items-center gap-2 select-none">
                {t('landing.cta.coming_apple')} <Apple className="w-4 h-4" />
              </div>
              <div className="bg-gray-100 text-gray-600 border border-gray-200 rounded-full px-4 py-3 text-xs font-bold uppercase inline-flex items-center gap-2 select-none">
                {t('landing.cta.coming_play')} <PlaySquare className="w-4 h-4" />
              </div>
            </div>
          </div>

          <div className="md:col-span-5 flex justify-center">
            <img
              src="/homepage/F6_Phone.png"
              alt="VeerNXT App Preview"
              className="max-h-[420px] w-auto object-contain drop-shadow-2xl"
            />
          </div>
        </div>
      </div>
    </section>
  );
};

// ─── FOOTER ──────────────────────────────────────────────────────────────────

const LandingFooter = () => {
  const { t } = useTranslation();
  return (
    <footer className="bg-[#09180f] text-white pt-16 pb-8 border-t border-white/10">
      <div className="max-w-7xl mx-auto px-6">
        <div className="grid md:grid-cols-3 gap-12 mb-12">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <img src="/logo.png" alt="VeerNXT" className="w-8 h-8 object-contain" />
              <span className="text-xl font-black tracking-tight">VeerNXT</span>
            </div>
            <p className="text-gray-300 text-sm leading-relaxed max-w-xs">
              {t('landing.footer.desc')}
            </p>
            <div className="flex flex-col gap-1 text-xs text-gray-400 max-w-xs">
              <span><span className="text-[#C9A84C] font-semibold">Social impact partner:</span> Antogattva Foundation</span>
              <span><span className="text-[#C9A84C] font-semibold">Strategic knowledge partner:</span> Bhism</span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-black uppercase tracking-widest text-[#C9A84C] mb-5">
              {t('landing.footer.contact')}
            </h4>
            <ul className="space-y-3.5 text-sm text-gray-300">
              <li className="flex items-start gap-3">
                <Mail className="w-4 h-4 text-[#8BB85C] mt-0.5 shrink-0" />
                <a href="mailto:support@veernxt.in" className="hover:text-[#9fd372] transition-colors">
                  support@veernxt.in
                </a>
              </li>
              <li className="flex items-start gap-3">
                <Phone className="w-4 h-4 text-[#8BB85C] mt-0.5 shrink-0" />
                <a href="tel:+917889530025" className="hover:text-[#9fd372] transition-colors">
                  +91-7889530025
                </a>
              </li>
              <li className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-[#8BB85C] mt-0.5 shrink-0" />
                <span>225, 3rd C Cross Rd, Block 2, 3rd Stage, Basaveshwar Nagar, Bengaluru, Karnataka 560079</span>
              </li>
              <li className="flex items-start gap-3">
                <Clock className="w-4 h-4 text-[#8BB85C] mt-0.5 shrink-0" />
                <span>Availability: 24/7</span>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-black uppercase tracking-widest text-[#C9A84C] mb-5">
              {t('landing.footer.legal')}
            </h4>
            <ul className="space-y-3 text-sm">
              <li>
                <Link to="/privacy" className="text-gray-300 hover:text-[#9fd372] transition-colors">
                  {t('landing.footer.privacy')}
                </Link>
              </li>
              <li>
                <Link to="/support" className="text-gray-300 hover:text-[#9fd372] transition-colors">
                  {t('landing.footer.support')}
                </Link>
              </li>
              <li>
                <Link to="/legal" className="text-gray-300 hover:text-[#9fd372] transition-colors">
                  {t('landing.footer.terms')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-white/10 flex flex-col md:flex-row justify-between items-center gap-4">
          <p className="text-xs text-gray-400">{t('landing.footer.copy')}</p>
        </div>
      </div>
    </footer>
  );
};

// ─── LANDING PAGE ─────────────────────────────────────────────────────────────

export const LandingPage = () => {
  useSeo({
    title: 'VeerNXT Portal | Empowering Ex-Servicemen',
    description:
      'VeerNXT Portal provides intelligent career profiling, skill mapping, and job recommendations for ex-servicemen transitioning to civilian life.',
    path: '/',
  });

  return (
    <div className="bg-white">
      <NavBar />
      <Hero />
      <WhatIsVeerNXT />
      <PrimaryServiceOfferings />
      <OnboardingProcess />
      <RegulatoryCompliance />
      <EmployerPortal />
      <CTASection />
      <LandingFooter />
    </div>
  );
};

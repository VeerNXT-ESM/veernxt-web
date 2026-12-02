import { MapPin, Shield, Clock, Medal, GraduationCap, Target } from 'lucide-react';

const CHARACTER_COPY = {
  Exemplary: 'An Exemplary discharge character strengthens your candidature across nearly every exam track.',
  'Very Good': 'A Very Good discharge character is a solid, positive signal for most recruiters and exams.',
  Good: 'A Good discharge character meets the bar for the large majority of government exams.',
};

const QUALIFICATION_COPY = {
  'Class 10': 'Class 10 opens Group C/D exams across SSC, Railways, and State PSCs.',
  'Class 12': 'Class 12 opens Group C and several Group B exams — a wide band of opportunity.',
  Graduate: 'Graduate-level qualification opens Group B exams across most departments.',
  'Post-Graduate': 'Post-Graduate qualification clears you for Group A/B exams, the widest band available.',
};

const CAREER_TRACK_LABELS = {
  POLICE_CAPF: 'Police & CAPF',
  SSC: 'Staff Selection Commission (SSC)',
  BANKING: 'Banking and Finance',
  RAILWAYS: 'Railways',
  CIVIL_SERVICES: 'Civil Services & State PSC',
  DEFENCE: 'Defence & Security Forces',
  PSU: 'Public Sector Undertakings (PSU)',
  ENGINEERING: 'Engineering & Technical Services',
  TEACHING: 'Teaching & Education',
  NURSING: 'Healthcare & Medical',
  GROUP_C: 'State Govt Services (Group C & D)',
  AGRICULTURE: 'Agriculture & Forest Services',
  JUDICIARY: 'Judiciary',
  METRO: 'Metro',
  OTHER_GOVT: 'Other Government Exams',
  PRIVATE: 'Corporate & Private Sector',
  ENTREPRENEURSHIP: 'Business & Entrepreneurship',
};

const TRANSFERABLE_SKILLS_BY_BRANCH = {
  'Indian Army': [
    'Leadership and team coordination under pressure',
    'Discipline and structured execution of complex tasks',
  ],
  'Indian Navy': [
    'Systems discipline and operating within strict protocols',
    'Teamwork in high-stakes, confined-crew environments',
  ],
  'Indian Air Force': [
    'Technical precision and adherence to safety-critical procedures',
    'Rapid decision-making under time pressure',
  ],
  'Paramilitary / CAPF': [
    'Border security, internal vigilance, and tactical public safety operations',
    'Crisis management, discipline, and counter-threat response protocols',
  ],
  'Indian Coast Guard (ICG)': [
    'Coastal surveillance, maritime security, and technical navigation systems',
    'Search & rescue operations and stringent maritime safety compliance',
  ],
};

/**
 * Client-side, qualitative "here's what we're learning about you" copy —
 * deliberately NOT a score. The real VeerScore/matches only ever come from
 * one place: the /api/profile/recommend call at the end of the journey.
 * This just reflects back what the user already told us, in the same
 * vocabulary ProfilingResults.jsx uses for its breakdown chips, so the
 * journey and the results page feel like one voice.
 *
 * Also reused (unmodified field names) by ProfilingResults.jsx, fed with
 * the persisted `raw_profile_data` row instead of live formData — that
 * object uses the same field names, except service duration only survives
 * as the combined `totalServiceDuration` string, handled below.
 *
 * @param {object} formData
 * @param {{ context?: 'journey' | 'results' }} [opts]
 */
export function getProfilingInsights(formData, opts = {}) {
  const { context = 'journey' } = opts;
  const insights = [];

  if (formData.stateOfDomicile) {
    insights.push({
      icon: MapPin,
      label: 'Home State Advantage',
      detail: `Many ${formData.stateOfDomicile} government exams reserve seats or give preference to local domicile holders.`,
    });
  }

  if (formData.serviceBranch && formData.armCorpsTrade && formData.roleAppointment) {
    insights.push({
      icon: Shield,
      label: 'Strong Trade Match',
      detail: `We're mapping your ${formData.roleAppointment} background in ${formData.armCorpsTrade} to relevant civilian career tracks.`,
    });
  }

  if (formData.characterOnDischarge && CHARACTER_COPY[formData.characterOnDischarge]) {
    insights.push({
      icon: Medal,
      label: `${formData.characterOnDischarge} Discharge Character`,
      detail: CHARACTER_COPY[formData.characterOnDischarge],
    });
  }

  if (formData.highestQualification && QUALIFICATION_COPY[formData.highestQualification]) {
    insights.push({
      icon: GraduationCap,
      label: 'Qualification Tier',
      detail: QUALIFICATION_COPY[formData.highestQualification],
    });
  }

  if (formData.careerPreferences && formData.careerPreferences.length > 0) {
    const labels = formData.careerPreferences.map((p) => CAREER_TRACK_LABELS[p] || p);
    const closing = context === 'results'
      ? 'This directly shaped your matched exams and VeerScore below.'
      : 'Your full VeerScore and matched exams are calculated on the last step.';
    insights.push({
      icon: Target,
      label: 'Career Alignment',
      detail: `Based on your answers, we're seeing strong alignment with: ${labels.join(', ')}. ${closing}`,
    });
  }

  return insights;
}

/**
 * Short, honest "transferable skills" bullets keyed off service branch —
 * distinct from getProfilingInsights()'s reflective copy, this is the one
 * genuinely new insight category the post-profiling results page needs.
 */
export function getTransferableSkills(formData) {
  const base = TRANSFERABLE_SKILLS_BY_BRANCH[formData.serviceBranch] || [
    'Leadership and team coordination under pressure',
    'Discipline and structured execution of complex tasks',
  ];
  const skills = [...base];
  if (formData.armCorpsTrade) {
    skills.push(`Technical proficiency in ${formData.armCorpsTrade}, transferable to related civilian trades`);
  }
  return skills;
}

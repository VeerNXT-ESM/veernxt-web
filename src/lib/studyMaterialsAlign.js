import { getBookCoverUrl } from './bookCatalogCovers.js';

const STATE_NAME_RE = /(Rajasthan|Madhya Pradesh|Maharashtra|Gujarat|Haryana|Himachal Pradesh|Himachal|Punjab|Odisha|West Bengal|Uttar Pradesh|Bihar|Jharkhand|Chhattisgarh|Assam|Karnataka|Kerala|Tamil Nadu|TamilNadu|Andhra Pradesh|Andhra|Telangana|Arunachal Pradesh|Arunachal|Delhi|Jammu & Kashmir|Jammu|Ladakh|Uttarakhand|Goa|Chandigarh|Puducherry|Lakshadweep|Manipur|Meghalaya|Mizoram|Tripura|Nagaland|Sikkim)/i;

const NON_EXISTENT_CENTRAL_GS_RE = /\bcentral\s*(gs|general\s*studies)\b/i;

function classifyBookVisuals(rawTitle, examStateName = '') {
  const title = String(rawTitle || '').trim();
  const t = title.toLowerCase();

  const isGeneralGS = /^(gs\s*&\s*gk|gk\s*[-&]\s*gs|general\s*(knowledge|awareness|science)|2026\s*gk[\s-]*gs|ssc\s*complete\s*gk|rrb\s*complete\s*gk)/i.test(t);
  const stateMatch = title.match(STATE_NAME_RE)?.[1] || '';
  const isStateGS = !isGeneralGS && Boolean(stateMatch) && /(gs|gk|book|si|constable|guide)/i.test(t);

  if (isStateGS) {
    const stSlug = stateMatch.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const customCover = getBookCoverUrl(title, stateMatch) || getBookCoverUrl(`${stSlug}-gs`, stateMatch);
    return {
      slug: `${stSlug}-gs`,
      subjectKey: 'general_studies',
      subjectLabel: `${stateMatch} General Studies`,
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#064e3b',
      thumbnail: customCover || '/thumbnails/General Knowledge.webp',
      customCover,
      isBestSeller: true,
      sortWeight: 1,
    };
  }

  if (isGeneralGS) {
    const customCover = '/thumbnails/books/gs-gk-complete-guide.webp';
    return {
      slug: 'gs-gk',
      subjectKey: 'gk_general_awareness',
      subjectLabel: 'GK & General Studies',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#78350f',
      thumbnail: customCover,
      customCover,
      isBestSeller: true,
      sortWeight: 2,
    };
  }

  if (t.includes('math') || t.includes('quant')) {
    const customCover = getBookCoverUrl('mathematics') || '/thumbnails/books/mathematics.webp';
    return {
      slug: 'mathematics',
      subjectKey: 'mathematics',
      subjectLabel: 'Mathematics',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#b45309',
      thumbnail: customCover,
      customCover,
      isBestSeller: false,
      sortWeight: 3,
    };
  }

  if (t.includes('reasoning')) {
    const customCover = getBookCoverUrl('reasoning') || '/thumbnails/books/reasoning.webp';
    return {
      slug: 'reasoning',
      subjectKey: 'reasoning',
      subjectLabel: 'Reasoning',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#991b1b',
      thumbnail: customCover,
      customCover,
      isBestSeller: false,
      sortWeight: 4,
    };
  }

  if (t.includes('english')) {
    const customCover = getBookCoverUrl('english') || '/thumbnails/books/english.webp';
    return {
      slug: 'english',
      subjectKey: 'english',
      subjectLabel: 'English',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#1e3a8a',
      thumbnail: customCover,
      customCover,
      isBestSeller: false,
      sortWeight: 5,
    };
  }

  if (t.includes('hindi')) {
    const customCover = getBookCoverUrl('hindi') || '/thumbnails/books/hindi.webp';
    return {
      slug: 'hindi',
      subjectKey: 'hindi',
      subjectLabel: 'Hindi',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#7c3aed',
      thumbnail: customCover,
      customCover,
      isBestSeller: false,
      sortWeight: 6,
    };
  }

  if (t.includes('computer')) {
    const customCover = getBookCoverUrl('computer-science') || '/thumbnails/books/computer-science.webp';
    return {
      slug: 'computer-science',
      subjectKey: 'computer',
      subjectLabel: 'Computer Science',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#0891b2',
      thumbnail: customCover,
      customCover,
      isBestSeller: false,
      sortWeight: 7,
    };
  }

  if (t.includes('descriptive') || t.includes('essay')) {
    const customCover = getBookCoverUrl('descriptive-writing') || '/thumbnails/books/descriptive-writing.webp';
    return {
      slug: 'descriptive-writing',
      subjectKey: 'descriptive_writing',
      subjectLabel: 'Descriptive Writing',
      spineTitle: title.toUpperCase().slice(0, 26),
      spineColor: '#065f46',
      thumbnail: customCover,
      customCover,
      isBestSeller: false,
      sortWeight: 8,
    };
  }

  const fallbackSlug = t.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'study-guide';
  const safeState = examStateName && !/^(central|all\s*india|national)$/i.test(examStateName.trim()) ? examStateName : '';
  const customCover = getBookCoverUrl(title, safeState) || getBookCoverUrl(fallbackSlug, safeState) || null;

  return {
    slug: fallbackSlug,
    subjectKey: fallbackSlug,
    subjectLabel: title,
    spineTitle: title.toUpperCase().slice(0, 26),
    spineColor: '#065f46',
    thumbnail: customCover || '/thumbnails/General Knowledge.webp',
    customCover,
    isBestSeller: false,
    sortWeight: 9,
  };
}

/**
 * Builds the exact 1:1 list of book cards for an exam directly from its Admin Portal
 * mappings (`lc_exam_resource_map` -> `resources`).
 *
 * Guarantees:
 *  - Every distinct book mapped in Admin Portal is preserved (including GS & GK on Central exams).
 *  - No unmapped/fake books (e.g. hardcoded English/Math/Reasoning) are fabricated.
 *  - Exact Admin Portal `resources.title` is used as the card displayTitle.
 *  - Duplicate mappings of the exact same title collapse to 1 entry (preferring Published & max chapters).
 */
const STATE_BOOK_PATTERNS = [
  { state: 'uttar pradesh', re: /uttar\s*pradesh|\bup\s*gs\b/i },
  { state: 'west bengal', re: /west\s*bengal|\bwb\s*gs\b/i },
  { state: 'bihar', re: /\bbihar\b/i },
  { state: 'rajasthan', re: /\brajasthan\b/i },
  { state: 'punjab', re: /\bpunjab\b/i },
  { state: 'haryana', re: /\bharyana\b/i },
  { state: 'gujarat', re: /\bgujarat\b/i },
  { state: 'maharashtra', re: /\bmaharashtra\b/i },
  { state: 'madhya pradesh', re: /madhya\s*pradesh|\bmp\s*gs\b/i },
  { state: 'tamil nadu', re: /tamil\s*nadu|\btamilnadu\b/i },
  { state: 'karnataka', re: /\bkarnataka\b/i },
  { state: 'kerala', re: /\bkerala\b/i },
  { state: 'andhra pradesh', re: /andhra\s*pradesh|\bandhra\b/i },
  { state: 'telangana', re: /\btelangana\b/i },
  { state: 'odisha', re: /\bodisha\b|\borissa\b/i },
  { state: 'jharkhand', re: /\bjharkhand\b/i },
  { state: 'chhattisgarh', re: /\bchhattisgarh\b/i },
  { state: 'assam', re: /\bassam\b/i },
  { state: 'himachal pradesh', re: /himachal/i },
  { state: 'uttarakhand', re: /\buttarakhand\b|\buttaranchal\b/i },
  { state: 'delhi', re: /\bdelhi\b/i },
  { state: 'jammu & kashmir', re: /jammu|kashmir/i },
  { state: 'ladakh', re: /\bladakh\b/i },
  { state: 'goa', re: /\bgoa\b/i },
  { state: 'chandigarh', re: /\bchandigarh\b/i },
  { state: 'puducherry', re: /puducherry|pondicherry/i },
  { state: 'lakshadweep', re: /\blakshadweep\b/i },
  { state: 'andaman & nicobar', re: /\bandaman\b|\bnicobar\b/i },
  { state: 'daman & diu', re: /daman|diu|dadra|nagar\s*haveli/i },
  { state: 'manipur', re: /\bmanipur\b/i },
  { state: 'mizoram', re: /\bmizoram\b/i },
  { state: 'meghalaya', re: /\bmeghalaya\b/i },
  { state: 'tripura', re: /\btripura\b/i },
  { state: 'nagaland', re: /\bnagaland\b/i },
  { state: 'arunachal pradesh', re: /arunachal/i },
  { state: 'sikkim', re: /\bsikkim\b/i },
];

const STATE_BOARD_HINT_PATTERNS = [
  { state: 'uttar pradesh', re: /\b(uptet|uppsc|upsssc|up\s*lt|up\s*police|upsi|super\s*tet)\b/i },
  { state: 'west bengal', re: /\b(wbtet|wbpsc|wbssc|wbcs|wbhrb|wb\s*police)\b/i },
  { state: 'bihar', re: /\b(bscb|bpsc|bpssc|btsc|bihar\s*police)\b/i },
  { state: 'rajasthan', re: /\b(rpsc|rsmssb|reet)\b/i },
  { state: 'punjab', re: /\b(pstet|psssb|ppsc)\b/i },
  { state: 'haryana', re: /\b(htet|hssc|hpsc)\b/i },
  { state: 'gujarat', re: /\b(gset|gpsc|gsssb)\b/i },
  { state: 'maharashtra', re: /\b(mpsc|mahatet|mahagenco)\b/i },
  { state: 'tamil nadu', re: /\b(tnpsc|tnusrb|tntet)\b/i },
  { state: 'andhra pradesh', re: /\b(appsc|aptet)\b/i },
  { state: 'telangana', re: /\b(tspsc|tslprb|tstet)\b/i },
  { state: 'uttarakhand', re: /\b(utet|ukpsc|uksssc)\b/i },
  { state: 'himachal pradesh', re: /\b(hppsc|hpssc|hptet)\b/i },
  { state: 'jammu & kashmir', re: /\b(jkpsc|jkssb|jktet|jk\s*police)\b/i },
  { state: 'odisha', re: /\b(opsc|ossc|osssc|otet)\b/i },
  { state: 'jharkhand', re: /\b(jpsc|jssc|jtet)\b/i },
  { state: 'chhattisgarh', re: /\b(cgpsc|cgvyapam|cgtet)\b/i },
  { state: 'assam', re: /\b(apsc)\b/i },
  { state: 'kerala', re: /\b(ktet|kerala\s*psc)\b/i },
  { state: 'karnataka', re: /\b(ksp)\b/i },
  { state: 'goa', re: /\b(goa\s*psc)\b/i },
  { state: 'mizoram', re: /\b(mzjs)\b/i },
  { state: 'sikkim', re: /\b(spsc)\b/i },
  { state: 'tripura', re: /\b(tpsc|trbt)\b/i },
  { state: 'nagaland', re: /\b(npsc)\b/i },
];

export function detectRegionInText(text, includeBoardHints = false) {
  const s = String(text || '');
  if (!s.trim()) return null;
  for (const { state, re } of STATE_BOOK_PATTERNS) {
    if (re.test(s)) return state;
  }
  if (includeBoardHints) {
    for (const { state, re } of STATE_BOARD_HINT_PATTERNS) {
      if (re.test(s)) return state;
    }
  }
  return null;
}

/**
 * Returns false if a book/resource title is clearly specific to a DIFFERENT Indian State/UT
 * than the exam's region (e.g. "Puducherry GS" under a "Ladakh" exam, or "Bihar GS" under a Central exam).
 * Generic subject books ("GS & GK", "Mathematics", "Reasoning", "ENGLISH", etc.) always return true.
 */
export function isResourceRegionCompatible(resourceTitle, examRegionName = '', examName = '', conductingBodyName = '') {
  const bookRegion = detectRegionInText(resourceTitle);
  if (!bookRegion) return true; // Generic / All-India subject book

  const rawRegion = String(examRegionName || '').trim();
  const isCentral = /^(central|all\s*india|national)$/i.test(rawRegion);
  // Even when lc_exams.region is flagged "Central", many state exams (e.g. JKSSB, HTET, BSCB Clerk, SSC Delhi Police)
  // carry their state/UT in examName or conducting_body — detect that before treating as pan-India Central.
  const examRegion = (!isCentral ? detectRegionInText(rawRegion, true) : null)
    || detectRegionInText(examName, true)
    || detectRegionInText(conductingBodyName, true);

  if (examRegion) return bookRegion === examRegion;
  // Genuine pan-India Central exams (no state/UT detected anywhere) should not show state-specific GS books
  if (isCentral || !rawRegion) return false;
  return true;
}

export function buildAlignedBooksForExam(mappedRows = [], { examStateName = '', examName = '', conductingBodyName = '' } = {}) {
  if (!Array.isArray(mappedRows) || mappedRows.length === 0) return [];

  // Deduplicate exact same resource titles (e.g. duplicate "Uttarakhand GS" map rows),
  // preferring Published rows and higher chapter_count.
  const bestByTitle = new Map();
  for (const r of mappedRows) {
    const title = String(r?.title || '').trim();
    if (!title) continue;
    if (NON_EXISTENT_CENTRAL_GS_RE.test(title)) continue;
    // Never show Draft/unpublished books (e.g. "Mathematics 2026 NEW" Draft duplicate) to end users
    if (r.status && String(r.status).toLowerCase() !== 'published') continue;
    if (r.chapter_count != null && Number(r.chapter_count) <= 0) continue;
    if ((examStateName || examName || conductingBodyName) && !isResourceRegionCompatible(title, examStateName, examName, conductingBodyName)) continue;

    const key = title.toLowerCase().replace(/\s+/g, ' ');
    const prev = bestByTitle.get(key);
    if (!prev) {
      bestByTitle.set(key, r);
      continue;
    }
    const prevScore = (prev.status === 'Published' ? 1000 : 0) + Number(prev.chapter_count || 0);
    const currScore = (r.status === 'Published' ? 1000 : 0) + Number(r.chapter_count || 0);
    if (currScore > prevScore) {
      bestByTitle.set(key, r);
    }
  }

  const books = [...bestByTitle.values()].map((r) => {
    const exactTitle = String(r.title).trim();
    const visuals = classifyBookVisuals(exactTitle, examStateName);
    return {
      id: `book-${visuals.slug}-${r.resource_id || exactTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      slug: visuals.slug,
      subjectKey: visuals.subjectKey,
      subjectLabel: visuals.subjectLabel,
      titleSuffix: exactTitle,
      displayTitle: exactTitle,
      shortCoverTitle: exactTitle,
      spineTitle: visuals.spineTitle,
      thumbnail: visuals.thumbnail,
      customCover: visuals.customCover,
      hasCustomCover: Boolean(visuals.customCover),
      resourceId: r.resource_id || null,
      chapterCount: Number(r.chapter_count || 0),
      status: r.status || 'Published',
      isBestSeller: visuals.isBestSeller,
      spineColor: visuals.spineColor,
      _sortWeight: visuals.sortWeight,
    };
  });

  books.sort((a, b) => {
    if (a._sortWeight !== b._sortWeight) return a._sortWeight - b._sortWeight;
    return a.displayTitle.localeCompare(b.displayTitle);
  });

  return books;
}

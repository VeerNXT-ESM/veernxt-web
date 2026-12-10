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
export function buildAlignedBooksForExam(mappedRows = [], { examStateName = '' } = {}) {
  if (!Array.isArray(mappedRows) || mappedRows.length === 0) return [];

  // Deduplicate exact same resource titles (e.g. duplicate "Uttarakhand GS" map rows),
  // preferring Published rows and higher chapter_count.
  const bestByTitle = new Map();
  for (const r of mappedRows) {
    const title = String(r?.title || '').trim();
    if (!title) continue;
    if (NON_EXISTENT_CENTRAL_GS_RE.test(title)) continue;
    if (r.chapter_count != null && Number(r.chapter_count) <= 0) continue;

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

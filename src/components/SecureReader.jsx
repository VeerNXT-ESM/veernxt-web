import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import {
  ArrowLeft, CheckCircle, Clock, BookOpen, Share2, RefreshCw, Lock, Crown, ChevronLeft, ChevronRight,
  Printer, Maximize, Minimize, ScrollText, BookText, FileText, Headphones, List,
} from 'lucide-react';
import 'react-quill-new/dist/quill.snow.css';
import { getEffectiveTier, canAccessResource, isTesterModeActive } from '../lib/subscriptionAccess';
import { awardPoints } from '../lib/awardPoints';
import { cleanContentTitle } from '../lib/contentTitle';
import { BlockRenderer } from './book/BlockRenderer';
import { ChapterHeader } from './book/BookBlocks';
import { ReaderThemeProvider } from './book/theme/ReaderThemeProvider';
import { useReaderTheme } from './book/theme/useReaderTheme';
import { normalizeReaderCategory } from './book/theme/customThemeStore';
import { FONT_SCALE_STEP, FONT_SCALE_MIN, FONT_SCALE_MAX } from './book/theme/readerThemeTokens';
import ThemeSwitcher from './book/theme/ThemeSwitcher';
import PaginatedReader from './book/reader/PaginatedReader';
import { BookTTSController, extractSpeechSegments } from './book/reader/ttsService';
import ReaderTTSBar from './book/reader/ReaderTTSBar';
import './book/BookBlocks.css';
import '../pages/sandbox/BookReaderV2.css';

// Reader preferences + resume position (per browser).
const LS_MODE = 'veernxt_reader_mode';
const LS_SOUND = 'veernxt_reader_sound';
const LS_SPEED = 'veernxt_reader_speed';
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const readPos = (id) => { try { return JSON.parse(localStorage.getItem(`veernxt_reader_pos_${id}`)) || null; } catch { return null; } };

// Font-size A-/A+ control -- separate from ThemeSwitcher's own popover
// (ThemeEditor_UI.md keeps the reader picker to just the theme list; this
// sits as its own compact control in the nav, same as the reference
// layout's "A- A+" pair next to the theme dropdown).
function FontSizeControl() {
  const { fontScale, setFontScale } = useReaderTheme();
  return (
    <div className="reader-fontsize-group">
      <button
        type="button"
        className="nav-icon-btn"
        onClick={() => setFontScale(fontScale - FONT_SCALE_STEP)}
        disabled={fontScale <= FONT_SCALE_MIN}
        aria-label="Decrease font size"
        title="Decrease font size"
      >
        A-
      </button>
      <button
        type="button"
        className="nav-icon-btn"
        onClick={() => setFontScale(fontScale + FONT_SCALE_STEP)}
        disabled={fontScale >= FONT_SCALE_MAX}
        aria-label="Increase font size"
        title="Increase font size"
      >
        A+
      </button>
    </div>
  );
}

const SecureReader = ({ resourceId, onBack, isEmbedded = false, isIntroFullPage = false }) => {
  const params = useParams();
  const id = resourceId || params?.id; // This is now resource_id
  const navigate = useNavigate();
  const location = useLocation();
  const readerTypeMode = new URLSearchParams(location.search).get('mode') || location.state?.mode || '';
  const posKey = readerTypeMode ? `${id}_${readerTypeMode}` : id;
  const [resource, setResource] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isRead, setIsRead] = useState(false);
  const [chapters, setChapters] = useState(null);
  const [tocOpen, setTocOpen] = useState(false); // chapter list drawer (phones/tablets & paged index)
  const [activeChapterIndex, setActiveChapterIndex] = useState(() => {
    if (lsGet(LS_MODE, 'scroll') === 'scroll') return 0;
    const pos = readPos(posKey);
    return pos && Number.isInteger(pos.chapter) ? pos.chapter : 0;
  });
  const [effectiveTier, setEffectiveTier] = useState(() => isTesterModeActive() ? 'TESTER' : 'FREE');
  const chapterCache = React.useRef({});

  // Reader modes are declared below (scroll / normal / traditional).
  // Modes: 'scroll' (continuous), 'normal' (PDF-style pages), 'book' (traditional flip book).
  const [readerMode, setReaderModeState] = useState(() => lsGet(LS_MODE, 'scroll'));
  const [soundOn, setSoundOn] = useState(() => lsGet(LS_SOUND, '1') === '1');
  const [flipSpeed, setFlipSpeed] = useState(() => lsGet(LS_SPEED, 'normal'));
  const [pagedInitial, setPagedInitial] = useState(null);
  const setReaderMode = (m) => { setReaderModeState(m); lsSet(LS_MODE, m); setPagedInitial(null); };
  const [isFullscreen, setIsFullscreen] = useState(false);
  const readerRootRef = React.useRef(null);

  // Natural Audio TTS Engine Controller & State
  const ttsControllerRef = React.useRef(null);
  if (!ttsControllerRef.current) {
    ttsControllerRef.current = new BookTTSController();
  }
  const [ttsOpen, setTtsOpen] = useState(false);
  const [ttsState, setTtsState] = useState('idle');
  const [activeBlockId, setActiveBlockId] = useState(null);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(!!(document.fullscreenElement || document.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    } else {
      const el = readerRootRef.current;
      (el?.requestFullscreen || el?.webkitRequestFullscreen)?.call(el);
    }
  };

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (location.state?.from) {
      // replace, not push -- otherwise this reader page stays on the
      // history stack and a second "back" press (browser button or this
      // same button again from the exam page) lands right back in it
      // instead of continuing on to Dashboard/Learning Center.
      navigate(location.state.from, { replace: true });
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/learning-center');
    }
  };

  // Fetch resource metadata from resources and user subscription
  useEffect(() => {
    const fetchResource = async () => {
      let tier = isTesterModeActive() ? 'TESTER' : 'FREE';

      // Fetch subscription tier and resource row in parallel (eliminates sequential waterfall)
      const [tierResult, directRes] = await Promise.all([
        (async () => {
          try {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user) {
              const { data: profile } = await supabase
                .from('user_profiles')
                .select('subscription_tier, subscription_expires_at')
                .eq('id', session.user.id)
                .maybeSingle();
              if (profile) {
                return getEffectiveTier(profile.subscription_tier, profile.subscription_expires_at);
              }
            }
          } catch (err) {
            console.error('Error fetching subscription tier:', err);
          }
          return tier;
        })(),
        supabase
          .from('resources')
          .select('*')
          .eq('resource_id', id)
          .maybeSingle(),
      ]);

      tier = tierResult;
      setEffectiveTier(tier);
      let { data } = directRes;

      // Fallback for slug-based or subject-based routes (e.g. /reader/english, /reader/gk-gs, /reader/assam-gs)
      if (!data && id) {
        const queryParams = new URLSearchParams(window.location.search);
        const stateContext = queryParams.get('state') || location.state?.stateName || location.state?.state || '';
        const idLower = id.toLowerCase().trim();

        // 1. If slug is explicitly state-focused (e.g. 'assam-gs', 'bihar-gs', 'state-gs') or stateContext exists for a GS slug
        const isStateSlug = idLower.endsWith('-gs') || idLower.includes('state') || (stateContext && ['gk-gs', 'gs-gk', 'gk', 'general-knowledge', 'general-studies'].includes(idLower));
        if (isStateSlug && !['gk-gs', 'gs-gk'].includes(idLower)) {
          const stateQuery = idLower.endsWith('-gs')
            ? idLower.replace(/-gs$/i, '').replace(/[-_]/g, ' ')
            : (stateContext || '').toLowerCase();

          if (stateQuery) {
            const { data: stateMatch } = await supabase
              .from('resources')
              .select('*')
              .ilike('title', `%${stateQuery}%GS%`)
              .eq('format', 'blocks')
              .eq('status', 'Published')
              .limit(1)
              .maybeSingle();

            if (stateMatch) {
              data = stateMatch;
            }
          }
        }

        // 2. Standard canonical title mapping fallback
        if (!data) {
          const SLUG_TO_TITLE = {
            'english': 'ENGLISH',
            'gk-gs': 'GS & GK',
            'gs-gk': 'GS & GK',
            'gk': 'GS & GK',
            'general-knowledge': 'GS & GK',
            'general-studies': 'GS & GK',
            'mathematics': 'MATHEMATICS',
            'maths': 'MATHEMATICS',
            'math': 'MATHEMATICS',
            'reasoning': 'REASONING',
            'computer-science': 'Computer Science',
            'computer': 'Computer Science',
            'hindi': 'HINDI',
          };
          const titleQuery = SLUG_TO_TITLE[idLower] || idLower.replace(/[-_]/g, ' ');

          // Try canonical blocks format first
          const { data: blocksMatch } = await supabase
            .from('resources')
            .select('*')
            .ilike('title', `%${titleQuery}%`)
            .eq('format', 'blocks')
            .eq('status', 'Published')
            .limit(1)
            .maybeSingle();

          if (blocksMatch) {
            data = blocksMatch;
          } else {
            const { data: fallbackRows } = await supabase
              .from('resources')
              .select('*')
              .ilike('title', `%${titleQuery}%`)
              .limit(1);

            if (fallbackRows && fallbackRows.length > 0) {
              data = fallbackRows[0];
            }
          }
        }
      }

      if (!data) {
        setLoading(false);
        return;
      }

      // Only scan for canonical blocks sibling if this row actually lacks blocks format or storage_base_url
      // (avoids a redundant 200-row scan on every book open when the row is already migrated)
      if (data.title && (data.format !== 'blocks' || !data.storage_base_url || Number(data.chapter_count || 0) <= 0)) {
        const { data: groupRows } = await supabase
          .from('resources')
          .select('resource_id, title, category, format, storage_base_url, chapter_count, status')
          .eq('category', data.category)
          .eq('format', 'blocks')
          .ilike('title', data.title.trim())
          .limit(200);
        if (groupRows && groupRows.length > 0) {
          const urlWeights = new Map();
          const urlMaxCh = new Map();
          for (const r of groupRows) {
            if (!r.storage_base_url) continue;
            const w = r.status === 'Published' ? 10 : 1;
            urlWeights.set(r.storage_base_url, (urlWeights.get(r.storage_base_url) || 0) + w);
            const ch = Number(r.chapter_count) || 0;
            if (ch > (urlMaxCh.get(r.storage_base_url) || 0)) urlMaxCh.set(r.storage_base_url, ch);
          }
          let canonicalUrl = null;
          let bestW = -1;
          let bestCh = -1;
          for (const [u, w] of urlWeights) {
            const ch = urlMaxCh.get(u) || 0;
            if (w > bestW || (w === bestW && ch > bestCh)) {
              canonicalUrl = u;
              bestW = w;
              bestCh = ch;
            }
          }
          if (canonicalUrl) {
            data.storage_base_url = canonicalUrl;
            data.format = 'blocks';
            if (bestCh > (Number(data.chapter_count) || 0)) {
              data.chapter_count = bestCh;
            }
          }
        }
      }

      // Authoritative chapter metadata resolution from R2 metadata.json (with server proxy fallback)
      let stubs = null;
      let meta = null;
      if (data.storage_base_url) {
        try {
          const base = data.storage_base_url.endsWith('/') ? data.storage_base_url : `${data.storage_base_url}/`;
          const metaResp = await fetch(`${base}metadata.json?t=${Date.now()}`);
          if (metaResp.ok) {
            meta = await metaResp.json();
          }
        } catch (mErr) {
          console.warn('Direct R2 metadata.json fetch failed, trying server fallback:', mErr);
        }
      }

      if (!meta && data.resource_id) {
        try {
          const apiMetaResp = await fetch(`/api/exams?fn=metadata&resourceId=${encodeURIComponent(data.resource_id)}`);
          if (apiMetaResp.ok) {
            const apiMetaJson = await apiMetaResp.json();
            if (apiMetaJson?.ok && apiMetaJson.metadata) {
              meta = apiMetaJson.metadata;
              if (apiMetaJson.storageBaseUrl) {
                data.storage_base_url = apiMetaJson.storageBaseUrl;
              }
            }
          }
        } catch (sErr) {
          console.warn('Server metadata fallback failed:', sErr);
        }
      }

      if (meta && Array.isArray(meta.chapters) && meta.chapters.length > 0) {
        const sortedMetaChapters = [...meta.chapters].sort(
          (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0)
        );
        data.chapter_count = sortedMetaChapters.length;
        if (meta.title && !data.title) {
          data.title = meta.title;
        }
        stubs = sortedMetaChapters.map((ch, idx) => ({
          index: idx,
          order: ch.order || idx + 1,
          fileName: ch.file_name || `chapters/chapter-${ch.order || idx + 1}.json`,
          title: ch.title || `Chapter ${idx + 1}`,
          part: ch.part || '',
          body_html: null,
          loaded: false,
          blocks: null,
        }));
      }

      // Fallback stubs from chapter_count if metadata.json was unreachable
      if (!stubs) {
        const count = data.chapter_count || 1;
        stubs = Array.from({ length: count }, (_, i) => ({
          index: i,
          order: i + 1,
          fileName: `chapters/chapter-${i + 1}.json`,
          title: `Chapter ${i + 1}`,
          part: '',
          body_html: null,
          loaded: false
        }));
      }

      setResource(data);
      awardPoints('RESOURCE_OPENED', { refId: data.resource_id });
      setChapters(stubs);
      setLoading(false);

      // Immediately load the first chapter if allowed
      if (canAccessResource(tier, data.category, 0).allowed) {
        loadChapter(data, 0, stubs);
      }
    };

    fetchResource();

    // Prevent context menu
    const handleContextMenu = (e) => e.preventDefault();
    document.addEventListener('contextmenu', handleContextMenu);
    
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
    };
  }, [id]);

  // Load a chapter from R2 storage
  const loadChapter = async (res, index, currentChapters) => {
    const stub = currentChapters?.[index];
    const stubFileName = stub?.fileName || `chapters/chapter-${index + 1}.json`;
    const cacheKey = `${res.resource_id}_${index}_${stubFileName}`;
    if (chapterCache.current[cacheKey]) {
      // Already cached — update chapters state with cached data
      setChapters(prev => {
        if (!prev) return prev;
        const updated = [...prev];
        const cached = chapterCache.current[cacheKey];
        updated[index] = {
          ...updated[index],
          title: cached.title || updated[index]?.title || `Chapter ${index + 1}`,
          part: cached.part || updated[index]?.part || '',
          body_html: cached.body_html || '',
          images: cached.images || [],
          blocks: Array.isArray(cached.blocks) ? cached.blocks : null,
          loaded: true
        };
        return updated;
      });
      return;
    }

    try {
      // 1. Try secure server-gated chapter API first (authenticates session & subscription)
      let chapterData = null;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        const testerKey = import.meta.env?.VITE_TESTER_KEY || import.meta.env?.VITE_TESTER_MODE || (isTesterModeActive() ? 'true' : '');
        const headers = {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(testerKey ? { 'x-tester-key': String(testerKey) } : {}),
        };
        const apiUrl = `/api/exams?fn=chapter&resourceId=${encodeURIComponent(res.resource_id)}&chapterIndex=${index}&fileName=${encodeURIComponent(stubFileName)}`;
        const apiResp = await fetch(apiUrl, { headers });
        if (apiResp.ok) {
          const payload = await apiResp.json();
          chapterData = payload.chapter;
        } else if (apiResp.status === 403 && !isTesterModeActive()) {
          // Explicit server-side paywall lock (skipped for tester mode)
          return;
        }
      } catch (gateErr) {
        console.warn('Gateway fetch fallback:', gateErr);
      }

      // 2. Fallback to direct storage fetch if server proxy is unavailable
      if (!chapterData && res.storage_base_url) {
        const base = res.storage_base_url.endsWith('/') ? res.storage_base_url : `${res.storage_base_url}/`;
        const chapterUrl = `${base}${stubFileName}?t=${Date.now()}`;
        const response = await fetch(chapterUrl);
        if (!response.ok) throw new Error(`Failed to load chapter ${index + 1}`);
        chapterData = await response.json();
      }

      // Cache the loaded chapter
      chapterCache.current[cacheKey] = chapterData;

      // Two chapter-N.json shapes can come back depending on
      // resources.format: 'html' (legacy) is {title, body_html, images};
      // 'blocks' (new enriched-content pipeline) is {title, order, blocks}.
      // Storing whichever fields are present lets the render branch below
      // pick the right one without needing to know format up front.
      setChapters(prev => {
        if (!prev) return prev;
        const updated = [...prev];
        updated[index] = {
          ...updated[index],
          title: chapterData.title || updated[index]?.title || `Chapter ${index + 1}`,
          part: chapterData.part || updated[index]?.part || '',
          body_html: chapterData.body_html || '',
          images: chapterData.images || [],
          blocks: Array.isArray(chapterData.blocks) ? chapterData.blocks : null,
          loaded: true
        };
        return updated;
      });
    } catch (err) {
      console.error(`Error loading chapter ${index + 1}:`, err);
      setChapters(prev => {
        if (!prev) return prev;
        const updated = [...prev];
        updated[index] = {
          ...updated[index],
          body_html: '<div class="empty-state"><p>Unable to load this chapter. Please try again.</p></div>',
          loaded: true
        };
        return updated;
      });
    }
  };

  // Load chapter content when user navigates to a new chapter
  useEffect(() => {
    if (resource && chapters && !chapters[activeChapterIndex]?.loaded) {
      if (canAccessResource(effectiveTier, resource.category, activeChapterIndex).allowed) {
        loadChapter(resource, activeChapterIndex, chapters);
      }
    }
  }, [activeChapterIndex, resource, effectiveTier, chapters]);

  // Pre-load the next chapter in the background so turning the last page transitions instantly
  useEffect(() => {
    if (resource && chapters && activeChapterIndex + 1 < chapters.length) {
      const nextIdx = activeChapterIndex + 1;
      if (!chapters[nextIdx]?.loaded && canAccessResource(effectiveTier, resource.category, nextIdx).allowed) {
        loadChapter(resource, nextIdx, chapters);
      }
    }
  }, [activeChapterIndex, resource, effectiveTier, chapters]);

  const handleMarkAsRead = () => {
    setIsRead(true);
  };

  const resolveImageSources = (html, baseUrl) => {
    if (!html || !baseUrl) return html;
    const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    return html.replace(
      /<img\s+([^>]*?)\bsrc=["']([^"']+)["']/gi,
      (match, attributes, src) => {
        if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:') || src.startsWith('/')) {
          return match;
        }
        return `<img ${attributes}src="${normalizedBaseUrl}${src}"`;
      }
    );
  };

  const activeChapter = chapters ? chapters[activeChapterIndex] : null;
  const rawBlocks = activeChapter?.blocks || null;
  const activeBlocks = React.useMemo(() => {
    if (!Array.isArray(rawBlocks)) return null;
    const chapTitlePlain = (activeChapter?.title || '').replace(/<[^>]+>/g, '').trim().toLowerCase();
    const isTocChapter = chapTitlePlain === 'table of contents' || chapTitlePlain === 'contents';
    const cleaned = [];
    for (const b of rawBlocks) {
      if (!b) continue;
      if (b.type === 'pullQuote') {
        const pqPlain = String(b.content || '').replace(/<[^>]+>/g, '').trim().toLowerCase();
        if (!pqPlain || pqPlain === 'table of contents' || pqPlain === chapTitlePlain || (chapTitlePlain && chapTitlePlain.includes(pqPlain) && pqPlain.length < 40)) {
          continue;
        }
      }
      if (isTocChapter) {
        if (b.type === 'statStrip' || b.type === 'keyFacts' || b.type === 'examAlert' || b.type === 'pullQuote') {
          continue;
        }
        if (b.type === 'heading' && /^chapter\s+\d+/i.test(String(b.content || '').replace(/<[^>]+>/g, '').trim())) {
          cleaned.push({ ...b, type: 'paragraph', content: `<strong>${String(b.content || '').replace(/^chapter\s+(\d+\.?)/i, 'Chapter $1</strong>')}` });
          continue;
        }
      }
      cleaned.push(b);
    }
    return cleaned;
  }, [rawBlocks, activeChapter?.title]);
  const rawContent = activeChapter?.body_html || '';
  const currentContent = resource ? resolveImageSources(rawContent, resource.storage_base_url) : rawContent;
  const isLastChapter = chapters ? activeChapterIndex === chapters.length - 1 : true;
  const access = resource ? canAccessResource(effectiveTier, resource.category, activeChapterIndex) : { allowed: true };
  const isBlocksFormat = resource?.format === 'blocks';

  // Keep TTS segments synced with the currently active chapter
  useEffect(() => {
    const contentToNarrate = activeBlocks || currentContent;
    if (!contentToNarrate) return;
    const segments = extractSpeechSegments(contentToNarrate, activeChapter?.title);
    ttsControllerRef.current?.loadSegments(segments);
  }, [activeBlocks, currentContent, activeChapter?.title]);

  const goToChapter = (index) => {
    setTocOpen(false);
    setActiveChapterIndex(index);
    if (document.fullscreenElement && readerRootRef.current) {
      readerRootRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // ---- Paged modes (normal / book) — enabled for ALL books including Exam Introductions ----
  const isIntroDoc = isIntroFullPage || /intro/i.test(resource?.category || '');
  const isPaged = readerMode !== 'scroll';
  const pagedItems = React.useMemo(() => {
    if (!isPaged) return [];
    if (isBlocksFormat && !activeChapter?.loaded) return [];
    if (!isBlocksFormat && !currentContent) return [];
    if (isBlocksFormat && activeBlocks) {
      const out = [
        { key: 'chapter-header', isHeading: true, el: <ChapterHeader title={activeChapter?.title} part={activeChapter?.part} order={activeChapterIndex + 1} /> },
      ];
      // Long lists flow naturally via line-level splitting (`splittable: true`) so items stay
      // in one continuous <ol>/<ul> without artificial block gaps. Very large tables (> 8 rows)
      // are split into chunks so they never get miniature-scaled.
      const LIST_CHUNK = 25;
      const TABLE_CHUNK = 8;
      activeBlocks.forEach((b) => {
        if ((b.type === 'list' || b.type === 'numberedList') && Array.isArray(b.items) && b.items.length > LIST_CHUNK) {
          for (let s = 0; s < b.items.length; s += LIST_CHUNK) {
            const part = { ...b, items: b.items.slice(s, s + LIST_CHUNK), start: (b.start || 1) + s };
            out.push({ key: `${b.id}-c${s}`, splittable: true, el: <BlockRenderer block={part} /> });
          }
        } else if (b.type === 'table' && Array.isArray(b.rows) && b.rows.length > TABLE_CHUNK + 1) {
          const head = b.rows[0];
          const isHeaderRow = !Array.isArray(head) ? !!head?.isHeader : true;
          const body = isHeaderRow ? b.rows.slice(1) : b.rows;
          for (let s = 0; s < body.length; s += TABLE_CHUNK) {
            const chunkRows = isHeaderRow ? [head, ...body.slice(s, s + TABLE_CHUNK)] : body.slice(s, s + TABLE_CHUNK);
            const part = { ...b, rows: chunkRows };
            out.push({ key: `${b.id}-c${s}`, el: <BlockRenderer block={part} /> });
          }
        } else if (b.type === 'comparisonTable' && Array.isArray(b.rows) && b.rows.length > TABLE_CHUNK) {
          for (let s = 0; s < b.rows.length; s += TABLE_CHUNK) {
            const part = { ...b, rows: b.rows.slice(s, s + TABLE_CHUNK) };
            out.push({ key: `${b.id}-c${s}`, el: <BlockRenderer block={part} /> });
          }
        } else {
          out.push({
            key: b.id,
            cls: '',
            isHeading: b.type === 'heading',
            splittable: b.type === 'paragraph' || b.type === 'list' || b.type === 'numberedList',
            el: <BlockRenderer block={b} />
          });
        }
      });
      return out;
    }
    const doc = new DOMParser().parseFromString(`<div>${currentContent}</div>`, 'text/html');
    return Array.from(doc.body.firstChild?.children || []).map((n, i) => ({
      key: `h${i}`,
      isHeading: ['H1', 'H2', 'H3', 'H4', 'H5'].includes(n.tagName),
      splittable: ['P', 'UL', 'OL'].includes(n.tagName),
      el: <div className="ql-snow"><div className="ql-editor" style={{ padding: 0 }} dangerouslySetInnerHTML={{ __html: n.outerHTML }} /></div>,
    }));
  }, [isPaged, activeChapter, activeBlocks, activeChapterIndex, currentContent, isBlocksFormat]);

  const handlePageChange = React.useCallback((page) => {
    try { localStorage.setItem(`veernxt_reader_pos_${posKey}`, JSON.stringify({ chapter: activeChapterIndex, page })); } catch { /* ignore */ }
  }, [posKey, activeChapterIndex]);

  const stepChapter = (dir) => {
    setPagedInitial(dir < 0 ? 'end' : 0);
    setActiveChapterIndex((i) => Math.max(0, Math.min((chapters?.length || 1) - 1, i + dir)));
  };

  // Handle TTS chapter completion (advance to next chapter automatically)
  useEffect(() => {
    const controller = ttsControllerRef.current;
    if (!controller) return;

    const unsubscribe = controller.subscribe({
      onStateChange: (st) => setTtsState(st),
      onFinish: () => {
        if (activeChapterIndex < (chapters?.length || 1) - 1) {
          stepChapter(1);
        }
      },
    });

    return unsubscribe;
  }, [activeChapterIndex, chapters]);

  const pagedInitialPage = (() => {
    if (pagedInitial !== null) return pagedInitial;
    const pos = readPos(posKey);
    return pos && pos.chapter === activeChapterIndex && Number.isInteger(pos.page) ? pos.page : 0;
  })();

  const lockedOverlay = (
    <div style={{
      padding: '4rem 2rem',
      textAlign: 'center',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '300px',
      background: 'rgba(255, 255, 255, 0.9)',
    }}>
      <div style={{
        width: '60px', height: '60px', borderRadius: '50%',
        background: 'rgba(239, 68, 68, 0.08)', display: 'flex',
        alignItems: 'center', justifyContent: 'center', marginBottom: '1.5rem'
      }}>
        <Lock size={30} color="#ef4444" />
      </div>
      <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.75rem' }}>
        Premium Content Locked
      </h3>
      <p style={{ color: '#64748b', fontSize: '0.9rem', maxWidth: '380px', margin: '0 auto 1.75rem', lineHeight: 1.5 }}>
        {access.reason || 'Upgrade to a paid plan to unlock full guidebooks, precis covers, and advanced mock test resources.'}
      </p>
      <Link to="/subscribe" className="btn-primary ios-pill" style={{
        textDecoration: 'none', padding: '0.85rem 2rem', fontSize: '0.95rem',
        display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
        color: 'white',
      }}>
        <Crown size={16} /> View Upgrade Options
      </Link>
    </div>
  );

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: isEmbedded ? '380px' : '100vh', background: 'var(--ios-bg)' }}>
      <RefreshCw className="animate-spin" size={32} color="var(--ios-olive)" />
    </div>
  );
  
  if (!resource) return (
    <div style={{ padding: '4rem', textAlign: 'center' }}>
      <p style={{ color: '#64748b', marginBottom: '1rem' }}>Document not found.</p>
      <button
        type="button"
        onClick={() => (onBack ? onBack() : navigate(location.state?.from || -1))}
        style={{
          padding: '8px 16px',
          borderRadius: '9999px',
          background: '#064e3b',
          color: '#fff',
          border: 'none',
          cursor: 'pointer',
          fontSize: '13px',
          fontWeight: 600,
        }}
      >
        {onBack ? 'Back to Exam Overview' : 'Go Back'}
      </button>
    </div>
  );

  return (
    <ReaderThemeProvider
      category={normalizeReaderCategory(resource?.category, resource?.title)}
      theme={resource?.reader_theme_id || undefined}
      subjectAccent={resource?.subject_accent || null}
      className={`reader-container animate-fade-in ${isEmbedded ? 'reader-container-embedded' : ''} ${isPaged ? 'reader-container-paged' : ''}`}
    >
      <div className="reader-body-root" ref={readerRootRef} style={isPaged ? { paddingBottom: 0, paddingTop: 0 } : { paddingTop: 0 }}>
      <div className={`reader-nav ${isPaged ? 'reader-nav-paged' : ''}`}>
        <div className="nav-inner">
          <div className="nav-left-group">
            <button
              type="button"
              onClick={handleBack}
              className="back-link"
              aria-label="Back to overview"
            >
              <ArrowLeft size={16} />
              <span>Back</span>
            </button>
            <div className="nav-title-group">
              <span className="nav-book-title" title={cleanContentTitle(resource?.title, resource?.exam_name)}>
                {cleanContentTitle(resource?.title, resource?.exam_name)}
              </span>
              {chapters && chapters.length > 1 && (
                <button type="button" className="nav-chapter-badge" onClick={() => setTocOpen(true)} aria-haspopup="dialog" aria-label="Open chapter list">
                  <span className="nb-long">Chapter {activeChapterIndex + 1} of {chapters.length}</span>
                  <span className="nb-short">Ch {activeChapterIndex + 1}/{chapters.length}</span>
                </button>
              )}
            </div>
          </div>
          <div className="nav-actions">
            {chapters && chapters.length > 1 && (
              <button
                type="button"
                onClick={() => setTocOpen((v) => !v)}
                className={`nav-listen-btn ${tocOpen ? 'active' : ''}`}
                title="Open Book Index / Table of Contents"
                aria-label="Open Book Index"
              >
                <List size={15} />
                <span>Index</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (ttsOpen && ttsState === 'playing') {
                  ttsControllerRef.current?.pause();
                } else if (ttsOpen && ttsState === 'paused') {
                  ttsControllerRef.current?.play();
                } else {
                  setTtsOpen(true);
                  ttsControllerRef.current?.play();
                }
              }}
              className={`nav-listen-btn ${ttsState === 'playing' ? 'active' : ''}`}
              title={ttsState === 'playing' ? 'Pause narration' : 'Listen to chapter (Natural Text-to-Speech)'}
              aria-label="Listen to chapter"
            >
              <Headphones size={15} />
              <span>{ttsState === 'playing' ? 'Listening' : 'Listen'}</span>
            </button>
            <ThemeSwitcher />
            <FontSizeControl />
            <div className="reader-mode-toggle">
              <button type="button" onClick={() => setReaderMode('scroll')} className={`reader-mode-btn ${readerMode === 'scroll' ? 'active' : ''}`} title="Continuous scroll">
                <ScrollText size={14} /> <span>Scroll</span>
              </button>
              <button type="button" onClick={() => setReaderMode('normal')} className={`reader-mode-btn ${readerMode === 'normal' ? 'active' : ''}`} title="Page by page (PDF style)">
                <FileText size={14} /> <span>Normal</span>
              </button>
              <button type="button" onClick={() => setReaderMode('book')} className={`reader-mode-btn ${readerMode === 'book' ? 'active' : ''}`} title="Traditional book with page-turn animation">
                <BookText size={14} /> <span>Traditional</span>
              </button>
            </div>
            <div className="nav-action-separator" />
            <button onClick={() => window.print()} className="nav-icon-btn" title="Print" aria-label="Print"><Printer size={16} /></button>
            <button className="nav-icon-btn" title="Share" aria-label="Share"><Share2 size={16} /></button>
            <button onClick={toggleFullscreen} className="nav-icon-btn" title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
              {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
            </button>
          </div>
        </div>
      </div>

      {isPaged ? (
        <div className="reader-paged-wrap">
          {tocOpen && chapters && chapters.length > 1 && (
            <>
              <div className="bk-toc-scrim" onClick={() => setTocOpen(false)} aria-hidden="true" style={{ zIndex: 90 }} />
              <aside
                className={`bk-sidebar open ${readerMode === 'book' ? 'bk-sidebar-book-blend' : ''}`}
                style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  bottom: 0,
                  zIndex: 95,
                  maxWidth: '320px',
                  width: '85vw',
                  overflowY: 'auto',
                  background: readerMode === 'book' ? '#f5efe2' : 'var(--reader-bg, #f8fafc)',
                  borderRight: readerMode === 'book' ? '1px solid #d9cbb3' : '1px solid var(--reader-border, #e2e8f0)',
                  color: readerMode === 'book' ? '#2c2015' : 'var(--reader-ink, #0f172a)',
                  boxShadow: '4px 0 24px rgba(0,0,0,0.22)',
                }}
              >
                <div
                  className="bk-sidebar-header"
                  style={readerMode === 'book' ? {
                    background: '#ede4d2',
                    borderBottom: '1px solid #d9cbb3',
                    color: '#2c2015',
                  } : undefined}
                >
                  <BookOpen size={20} style={{ color: readerMode === 'book' ? '#6b4f2e' : '#0f766e', flexShrink: 0 }} />
                  <h3>Index — {cleanContentTitle(resource.title, resource.exam_name)}</h3>
                </div>
                <nav className="bk-toc">
                  {chapters.map((chap, idx) => {
                    const chapAccess = canAccessResource(effectiveTier, resource.category, idx);
                    return (
                      <button
                        key={chap.id || idx}
                        onClick={() => { setPagedInitial(0); setActiveChapterIndex(idx); setTocOpen(false); }}
                        className={`bk-toc-item ${activeChapterIndex === idx ? 'active' : ''}`}
                      >
                        <span className="bk-toc-number">{chapAccess.allowed ? idx + 1 : <Lock size={11} />}</span>
                        <span className="bk-toc-title">{chap.title}</span>
                      </button>
                    );
                  })}
                </nav>
              </aside>
            </>
          )}
          {!access.allowed ? lockedOverlay : (isBlocksFormat && !activeChapter?.loaded) ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}>
              <RefreshCw className="animate-spin" size={28} color="var(--ios-olive)" />
            </div>
          ) : (
            <PaginatedReader
              key={`${readerMode}-${activeChapterIndex}`}
              mode={readerMode}
              items={pagedItems}
              bookTitle={cleanContentTitle(resource.title, resource.exam_name)}
              chapterIndex={activeChapterIndex}
              chapterCount={chapters?.length || 1}
              chapterTitle={activeChapter?.title}
              chapters={chapters}
              onChapterSelect={(i) => { setPagedInitial(0); setActiveChapterIndex(i); }}
              onOpenIndex={() => setTocOpen(true)}
              initialPage={pagedInitialPage}
              onPageChange={handlePageChange}
              onChapterStep={stepChapter}
              soundOn={soundOn}
              onSoundChange={(v) => { setSoundOn(v); lsSet(LS_SOUND, v ? '1' : '0'); }}
              speed={flipSpeed}
              onSpeedChange={(v) => { setFlipSpeed(v); lsSet(LS_SPEED, v); }}
              activeBlockId={activeBlockId}
            />
          )}
        </div>
      ) : isBlocksFormat ? (
        <div className="bk-reader-layout" style={{ minHeight: 'auto' }}>
          {!isIntroDoc && tocOpen && <div className="bk-toc-scrim" onClick={() => setTocOpen(false)} aria-hidden="true" />}
          {!isIntroDoc && (
            <aside className={`bk-sidebar ${tocOpen ? 'open' : ''}`} style={{ position: 'sticky', top: '80px', height: 'calc(100vh - 80px)', maxHeight: 'calc(100vh - 80px)', overflowY: 'auto', alignSelf: 'flex-start' }}>
              <div className="bk-sidebar-header">
                <BookOpen size={20} style={{ color: '#0f766e', flexShrink: 0 }} />
                <h3>{cleanContentTitle(resource.title, resource.exam_name)}</h3>
              </div>
              <nav className="bk-toc">
                {(chapters || []).map((chap, idx) => {
                  const chapAccess = canAccessResource(effectiveTier, resource.category, idx);
                  return (
                    <button
                      key={chap.id || idx}
                      onClick={() => goToChapter(idx)}
                      className={`bk-toc-item ${activeChapterIndex === idx ? 'active' : ''}`}
                    >
                      <span className="bk-toc-number">{chapAccess.allowed ? idx + 1 : <Lock size={11} />}</span>
                      <span className="bk-toc-title">{chap.title}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          )}

          <main className="bk-main-content">
            <article className="bk-article">
              {!access.allowed ? lockedOverlay : !activeChapter?.loaded ? (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '4rem' }}>
                  <RefreshCw className="animate-spin" size={28} color="var(--ios-olive)" />
                </div>
              ) : (
                <>
                  <ChapterHeader title={activeChapter?.title} part={activeChapter?.part} order={activeChapterIndex + 1} />
                  <div className="bk-blocks-container">
                    {(activeBlocks || []).map((block) => (
                      <BlockRenderer
                        key={block.id}
                        block={block}
                        isActive={activeBlockId === block.id}
                      />
                    ))}
                  </div>

                  <nav className="bk-pagination">
                    <button
                      className="bk-page-btn bk-page-prev"
                      onClick={() => goToChapter(activeChapterIndex - 1)}
                      disabled={activeChapterIndex === 0}
                    >
                      <ChevronLeft size={20} />
                      <span>
                        <small>Previous</small>
                        <strong>{activeChapterIndex > 0 ? chapters[activeChapterIndex - 1].title : ''}</strong>
                      </span>
                    </button>

                    <div className="bk-page-counter">
                      <span>{activeChapterIndex + 1}</span>
                      <span className="bk-page-sep">of</span>
                      <span>{chapters?.length || 1}</span>
                    </div>

                    {isLastChapter ? (
                      <button
                        className="bk-page-btn bk-page-next"
                        onClick={handleMarkAsRead}
                        disabled={isRead}
                      >
                        <span>
                          <small>{isRead ? 'Completed' : 'Finish'}</small>
                          <strong>{isRead ? 'Marked as read' : 'Mark as Finished'}</strong>
                        </span>
                        {isRead ? <CheckCircle size={20} /> : <BookOpen size={20} />}
                      </button>
                    ) : (
                      <button
                        className="bk-page-btn bk-page-next"
                        onClick={() => goToChapter(activeChapterIndex + 1)}
                      >
                        <span>
                          <small>Next</small>
                          <strong>{chapters[activeChapterIndex + 1]?.title || ''}</strong>
                        </span>
                        <ChevronRight size={20} />
                      </button>
                    )}
                  </nav>
                </>
              )}
            </article>
          </main>
        </div>
      ) : (
        <div className="reader-main">
          <header className="reader-header">
            <div className="resource-meta">
              <span className="subject-tag">{resource.subject}</span>
              <span className="category-tag">{resource.category}</span>
            </div>
            <h1 className="resource-title">{cleanContentTitle(resource.title, resource.exam_name)}</h1>
            <div className="reading-time">
              <Clock size={16} /> <span>{chapters ? `${chapters.length} Chapters` : '12 min read'}</span>
            </div>
          </header>

          <div className="reader-layout">
            {chapters && chapters.length > 1 && (
              <div className="toc-tabs">
                <div className="tabs-container">
                  {chapters.map((chap, idx) => {
                    const chapAccess = canAccessResource(effectiveTier, resource.category, idx);
                    return (
                      <button
                        key={chap.id || idx}
                        className={`tab-btn ${activeChapterIndex === idx ? 'active' : ''}`}
                        onClick={() => goToChapter(idx)}
                        style={!chapAccess.allowed ? { opacity: 0.6 } : {}}
                      >
                        <span className="chap-num" style={!chapAccess.allowed ? { background: '#ef4444' } : {}}>
                          {!chapAccess.allowed ? <Lock size={10} color="white" /> : idx + 1}
                        </span>
                        <span className="tab-title">{chap.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="glass-panel reader-card">
              <div className="reader-content ql-snow">
                {!access.allowed ? lockedOverlay : !chapters?.[activeChapterIndex]?.loaded ? (
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '4rem' }}>
                    <RefreshCw className="animate-spin" size={28} color="var(--ios-olive)" />
                  </div>
                ) : (
                  <div className="ql-editor" dangerouslySetInnerHTML={{ __html: currentContent || '<div class="empty-state"><p>Content is being securely processed. Please check back shortly.</p></div>' }} />
                )}
              </div>

              {access.allowed && (
                <div className="reader-footer">
                  {chapters && activeChapterIndex > 0 && (
                    <button
                      onClick={() => goToChapter(activeChapterIndex - 1)}
                      className="btn-paginate"
                    >
                      <ArrowLeft size={16} /> Previous
                    </button>
                  )}

                  {isLastChapter ? (
                    <button
                      onClick={handleMarkAsRead}
                      className={`mark-read-btn ${isRead ? 'completed' : ''}`}
                      disabled={isRead}
                    >
                      {isRead ? (
                        <><CheckCircle size={20} /> Completed</>
                      ) : (
                        <><BookOpen size={20} /> Mark as Finished</>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={() => goToChapter(activeChapterIndex + 1)}
                      className="btn-paginate primary"
                    >
                      Next Chapter <ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Natural Audio Reader Dock */}
      <ReaderTTSBar
        controller={ttsControllerRef.current}
        isOpen={ttsOpen}
        onClose={() => {
          setTtsOpen(false);
          setActiveBlockId(null);
        }}
        onBlockChange={(blockId) => {
          setActiveBlockId(blockId);
          if (readerMode === 'scroll') {
            const el = document.querySelector(`[data-block-id="${blockId}"]`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .reader-container {
          min-height: 100vh;
          background: var(--reader-background, #f8fafc);
        }
        .reader-container.reader-container-paged {
          background: #18100a;
        }
        .reader-body-root {
          padding-bottom: 5rem;
          padding-top: 0;
        }
        .reader-body-root:fullscreen,
        .reader-body-root:-webkit-full-screen {
          width: 100vw;
          height: 100vh;
          overflow-y: auto;
          overflow-x: hidden;
          -webkit-overflow-scrolling: touch;
          background: var(--reader-background, #f8fafc);
          padding-bottom: 3rem;
          box-sizing: border-box;
        }
        .reader-container.reader-container-paged .reader-body-root:fullscreen,
        .reader-container.reader-container-paged .reader-body-root:-webkit-full-screen {
          background: #18100a;
          padding-bottom: 1.5rem;
        }
        .reader-body-root:fullscreen .bk-sidebar,
        .reader-body-root:-webkit-full-screen .bk-sidebar {
          top: 56px !important;
          height: calc(100vh - 56px) !important;
          max-height: calc(100vh - 56px) !important;
        }
        .reader-paged-wrap { width: 100%; }
        .bk-sidebar-book-blend .bk-toc-item { color: #3b2d1f; }
        .bk-sidebar-book-blend .bk-toc-item:hover { background: #ebe1ce; }
        .bk-sidebar-book-blend .bk-toc-item.active { background: #e3d6be; color: #24190e; font-weight: 700; }
        .bk-sidebar-book-blend .bk-toc-number { color: #7a5c38; }

        /* Standard Reader Nav */
        .reader-nav {
          background: var(--reader-surface, rgba(255, 255, 255, 0.94));
          border-bottom: 1px solid var(--reader-border, rgba(0, 0, 0, 0.08));
          padding: 0.65rem 0;
          font-family: var(--reader-ui-font, 'Inter', -apple-system, BlinkMacSystemFont, sans-serif);
          position: sticky;
          top: 0;
          z-index: 50;
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          transition: background 0.25s ease, border-color 0.25s ease;
        }
        .nav-inner {
          max-width: 1400px;
          margin: 0 auto;
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 0 1.5rem;
          flex-wrap: wrap;
          gap: 0.75rem;
        }
        .nav-left-group {
          display: flex;
          align-items: center;
          gap: 0.85rem;
          flex-shrink: 0;
        }
        .nav-title-group {
          display: flex;
          align-items: center;
          gap: 0.65rem;
        }
        .nav-book-title {
          font-weight: 700;
          font-size: 0.95rem;
          color: var(--reader-text-main, #1e293b);
          max-width: 280px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .nav-chapter-badge {
          font-size: 0.72rem;
          font-weight: 700;
          padding: 0.2rem 0.65rem;
          border-radius: 9999px;
          background: var(--reader-surface-alt, #f1f5f9);
          color: var(--reader-text-muted, #64748b);
          letter-spacing: 0.03em;
        }
        .back-link {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          color: var(--reader-text-muted, #64748b);
          background: var(--reader-surface-alt, #f1f5f9);
          border: 1px solid var(--reader-border, #e2e8f0);
          border-radius: 9999px;
          padding: 0.42rem 0.9rem;
          font-weight: 600;
          font-size: 0.84rem;
          cursor: pointer;
          transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .back-link:hover {
          color: var(--reader-primary, #0f766e);
          border-color: var(--reader-primary, #0f766e);
          transform: translateX(-2px);
        }
        .nav-actions {
          display: flex;
          gap: 0.45rem;
          align-items: center;
          flex-wrap: wrap;
        }
        .nav-action-separator {
          width: 1px;
          height: 20px;
          background: var(--reader-border, #e2e8f0);
          margin: 0 0.15rem;
        }
        .nav-icon-btn {
          background: var(--reader-surface-alt, #f1f5f9);
          border: 1px solid var(--reader-border, #e2e8f0);
          color: var(--reader-text-muted, #64748b);
          cursor: pointer;
          padding: 0.45rem 0.55rem;
          border-radius: 8px;
          transition: all 0.2s ease;
          font-size: 0.82rem;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .nav-icon-btn:hover:not(:disabled) {
          background: var(--reader-surface, #ffffff);
          color: var(--reader-primary, #0f766e);
          border-color: var(--reader-primary, #0f766e);
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.06);
        }
        .nav-icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
        .reader-fontsize-group {
          display: inline-flex;
          gap: 2px;
          background: var(--reader-surface-alt, #f1f5f9);
          border: 1px solid var(--reader-border, #e2e8f0);
          border-radius: 8px;
          padding: 2px;
        }
        .reader-fontsize-group .nav-icon-btn {
          border: none;
          background: transparent;
          padding: 0.32rem 0.55rem;
          font-size: 0.78rem;
        }
        .reader-fontsize-group .nav-icon-btn:hover:not(:disabled) {
          background: var(--reader-surface, #ffffff);
          color: var(--reader-primary, #0f766e);
          border-radius: 6px;
        }
        .reader-mode-toggle {
          display: inline-flex;
          background: var(--reader-surface-alt, #f1f5f9);
          border: 1px solid var(--reader-border, #e2e8f0);
          border-radius: 9999px;
          padding: 3px;
          gap: 2px;
        }
        .reader-mode-btn {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          background: transparent;
          border: none;
          padding: 0.38rem 0.75rem;
          border-radius: 9999px;
          font-size: 0.78rem;
          font-weight: 600;
          color: var(--reader-text-muted, #64748b);
          cursor: pointer;
          transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .reader-mode-btn:hover:not(.active) {
          color: var(--reader-text-main, #1e293b);
        }
        .reader-mode-btn.active {
          background: #064e3b;
          color: #ffffff;
          box-shadow: 0 2px 8px rgba(6, 78, 59, 0.25);
          font-weight: 700;
        }

        /* ── Special Paged/Traditional Mode Dark Frosted-Glass Theme ── */
        .reader-nav.reader-nav-paged {
          background: rgba(22, 14, 9, 0.88);
          backdrop-filter: blur(24px) saturate(160%);
          -webkit-backdrop-filter: blur(24px) saturate(160%);
          border-bottom: 1px solid rgba(212, 165, 87, 0.16);
          box-shadow: 0 4px 28px rgba(0, 0, 0, 0.45);
          padding: 0.55rem 0;
          margin-bottom: 0;
        }
        .reader-nav-paged .nav-book-title {
          font-family: 'Playfair Display', 'Cinzel', Georgia, serif;
          font-size: 0.98rem;
          letter-spacing: 0.02em;
          color: #f7eedd;
          text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
        }
        .reader-nav-paged .nav-chapter-badge {
          background: rgba(212, 165, 87, 0.16);
          border: 1px solid rgba(212, 165, 87, 0.32);
          color: #e8ca92;
          font-family: 'Inter', sans-serif;
          font-size: 0.72rem;
          font-weight: 700;
          letter-spacing: 0.05em;
          padding: 0.22rem 0.65rem;
        }
        .reader-nav-paged .back-link {
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.15);
          color: #f1ede4;
        }
        .reader-nav-paged .back-link:hover {
          background: rgba(255, 255, 255, 0.16);
          border-color: rgba(212, 165, 87, 0.45);
          color: #ffffff;
          box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
        }
        .reader-nav-paged .nav-listen-btn {
          background: rgba(255, 255, 255, 0.1);
          border: 1px solid rgba(212, 165, 87, 0.32);
          color: #f7eedd;
        }
        .reader-nav-paged .nav-listen-btn:hover,
        .reader-nav-paged .nav-listen-btn.active {
          background: rgba(212, 165, 87, 0.24);
          border-color: rgba(212, 165, 87, 0.6);
          color: #ffffff;
        }
        .reader-nav-paged .rts-trigger {
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.16);
          color: #f5eedc;
          border-radius: 8px;
          padding: 0.4rem 0.8rem;
          font-size: 0.82rem;
          font-weight: 600;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
          transition: all 0.2s ease;
        }
        .reader-nav-paged .rts-trigger:hover {
          background: rgba(255, 255, 255, 0.14);
          border-color: rgba(212, 165, 87, 0.55);
          color: #ffffff;
        }
        .reader-nav-paged .rts-panel {
          background: #1e140d;
          border: 1px solid rgba(212, 165, 87, 0.28);
          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.06);
          color: #f5eedc;
        }
        .reader-nav-paged .rts-panel-heading {
          color: #d4a557;
          letter-spacing: 0.08em;
        }
        .reader-nav-paged .rts-theme-row:hover {
          background: rgba(255, 255, 255, 0.08);
        }
        .reader-nav-paged .rts-theme-row.active {
          background: rgba(212, 165, 87, 0.15);
          border-color: rgba(212, 165, 87, 0.45);
        }
        .reader-nav-paged .rts-theme-name {
          color: #f5eedc;
        }
        .reader-nav-paged .rts-theme-desc {
          color: #b5a999;
        }
        .reader-nav-paged .rts-radio.checked {
          background: #10b981;
          border-color: #10b981;
        }
        .reader-nav-paged .reader-fontsize-group {
          background: rgba(0, 0, 0, 0.35);
          border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .reader-nav-paged .reader-fontsize-group .nav-icon-btn {
          color: #d8cfc4;
        }
        .reader-nav-paged .reader-fontsize-group .nav-icon-btn:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.12);
          color: #ffffff;
        }
        .reader-nav-paged .reader-mode-toggle {
          background: rgba(0, 0, 0, 0.4);
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.4);
        }
        .reader-nav-paged .reader-mode-btn {
          color: #c4b9ac;
        }
        .reader-nav-paged .reader-mode-btn:hover:not(.active) {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.07);
        }
        .reader-nav-paged .reader-mode-btn.active {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: #ffffff;
          box-shadow: 0 2px 12px rgba(16, 185, 129, 0.4);
        }
        .reader-nav-paged .nav-action-separator {
          background: rgba(255, 255, 255, 0.12);
        }
        .reader-nav-paged .nav-icon-btn {
          background: rgba(255, 255, 255, 0.07);
          border: 1px solid rgba(255, 255, 255, 0.12);
          color: #d8cfc4;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
        }
        .reader-nav-paged .nav-icon-btn:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.15);
          color: #ffffff;
          border-color: rgba(212, 165, 87, 0.45);
        }

        .reader-main {
          max-width: var(--reader-content-width, 1000px);
          margin: 0 auto;
          padding: 0 1.5rem;
        }
        .reader-header {
          margin-bottom: 2.5rem;
          text-align: center;
        }
        .resource-meta {
          display: flex;
          justify-content: center;
          gap: 0.75rem;
          margin-bottom: 1rem;
        }
        .subject-tag {
          background: var(--reader-primary-soft, rgba(75, 107, 50, 0.1));
          color: var(--reader-primary, var(--ios-olive));
          padding: 0.25rem 0.75rem;
          border-radius: 99px;
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
        }
        .category-tag {
          color: var(--reader-text-muted, #94a3b8);
          font-size: 0.75rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }
        .resource-title {
          font-family: var(--reader-heading-font, 'Inter', sans-serif);
          font-size: var(--reader-h1-size, 2.5rem);
          font-weight: var(--reader-heading-weight, 800);
          color: var(--reader-heading, #1e293b);
          line-height: 1.2;
          margin-bottom: 1rem;
          letter-spacing: -0.03em;
        }
        .reading-time {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
          color: var(--reader-text-muted, #94a3b8);
          font-size: 0.85rem;
        }

        .reader-card {
          padding: 4rem 5rem;
          user-select: none;
          background: var(--reader-surface, #ffffff);
          box-shadow: var(--reader-shadow-md, 0 4px 6px -1px rgba(0, 0, 0, 0.05));
          border-radius: var(--reader-radius-lg, 12px);
          border: 1px solid var(--reader-border, #e2e8f0);
          min-width: 0;
          overflow-wrap: break-word;
          word-wrap: break-word;
        }
        .reader-content {
          font-family: var(--reader-body-font, 'Merriweather', serif);
          line-height: var(--reader-body-line-height, 1.8);
          font-size: var(--reader-body-size, 1.1rem);
          color: var(--reader-text, #1e293b);
        }
        .reader-content h1, .reader-content h2, .reader-content h3, .reader-content h4 {
          font-family: var(--reader-heading-font, 'Inter', sans-serif);
          color: var(--reader-primary, var(--ios-olive));
          font-weight: var(--reader-heading-weight, 700);
          letter-spacing: -0.02em;
          margin-top: 2.5rem;
          margin-bottom: 1.25rem;
          line-height: 1.3;
        }
        .reader-content h1 { font-size: var(--reader-h2-size, 2.25rem); border-bottom: 1px solid var(--reader-border, #e2e8f0); padding-bottom: 0.5rem; }
        .reader-content h2 { font-size: 1.75rem; }
        .reader-content h3 { font-size: var(--reader-h3-size, 1.4rem); }

        .reader-content p { margin-bottom: 1.5rem; }

        /* Drop Cap for first paragraph of a chapter */
        .reader-content > p:first-of-type::first-letter {
          float: left;
          font-size: 4.5rem;
          line-height: 0.8;
          padding-top: 4px;
          padding-right: 8px;
          padding-left: 3px;
          font-family: var(--reader-dropcap-font, 'Inter', sans-serif);
          font-weight: 800;
          color: var(--reader-primary, var(--ios-olive));
        }

        /* Premium Blockquote / Pull Quote styling */
        .reader-content blockquote {
          margin: 2.5rem -1.5rem;
          padding: 1.5rem 2rem;
          background: var(--reader-background, #f8fafc);
          border-left: 4px solid var(--reader-primary, var(--ios-olive));
          font-style: italic;
          color: var(--reader-text, #334155);
          font-size: 1.25rem;
          line-height: 1.6;
          box-shadow: var(--reader-shadow-sm, 0 4px 6px -1px rgba(0, 0, 0, 0.02));
        }

        /* Educational Callout Boxes (e.g. DID YOU KNOW?) */
        .reader-content blockquote:has(strong:first-child:contains('DID YOU KNOW')),
        .reader-content blockquote:has(strong:first-child:contains('💡')) {
          margin: 2.5rem 0;
          padding: 1.5rem;
          background: var(--reader-primary-soft, rgba(75, 107, 50, 0.05));
          border: 1px solid var(--reader-border-strong, rgba(75, 107, 50, 0.2));
          border-left: 4px solid var(--reader-primary, var(--ios-olive));
          border-radius: var(--reader-radius-md, 8px);
          font-style: normal;
          color: var(--reader-text, #1e293b);
          font-size: 1.05rem;
        }

        .reader-content blockquote p:last-child { margin-bottom: 0; }

        /* Highlight EX / Solution bolding */
        .reader-content p strong:first-child {
          color: var(--reader-primary, var(--ios-olive));
        }

        /* Lists */
        .reader-content ul, .reader-content ol {
          margin-bottom: 1.5rem;
          padding-left: 1.5rem;
        }
        .reader-content li { margin-bottom: 0.5rem; }
        .reader-content li::marker { color: var(--reader-primary, var(--ios-olive)); font-weight: 600; }

        /* Inline code */
        .reader-content code {
          background: var(--reader-surface-alt, #f1f5f9);
          padding: 0.2rem 0.4rem;
          border-radius: 4px;
          font-family: monospace;
          font-size: 0.9em;
          color: var(--reader-danger, #ef4444);
        }

        /* Image & Diagram Styling - Word document aligned layout */
        .reader-content img {
          max-width: 100%;
          height: auto;
          margin: 2rem auto;
          border-radius: var(--reader-radius-md, 8px);
          box-shadow: var(--reader-shadow-md, 0 4px 15px rgba(0, 0, 0, 0.08));
          display: block;
          object-fit: contain;
          clear: both;
        }

        .reader-content figure {
          margin: 2.2rem auto;
          text-align: center;
          max-width: 100%;
          display: block;
          clear: both;
        }

        .reader-content figure img {
          margin: 0 auto;
          display: block;
        }

        .reader-content svg {
          max-width: 100%;
          height: auto;
          display: block;
          margin: 1.5rem auto;
          clear: both;
        }

        /* Prevent text justification from disrupting paragraphs containing figures/images */
        .reader-content p:has(img) {
          text-align: center;
          margin: 1.8rem auto;
          clear: both;
        }

        .reader-content p img {
          display: block;
          margin: 1.5rem auto;
        }

        @media (min-width: 768px) {
          .reader-content img {
            border-radius: var(--reader-radius-lg, 12px);
          }
          .reader-content blockquote {
            margin: 2.5rem 0;
            border-radius: 0 var(--reader-radius-md, 8px) var(--reader-radius-md, 8px) 0;
          }
        }

        /* Image Captions (if italic text follows image) */
        .reader-content img + p > em,
        .reader-content figure figcaption {
          display: block;
          text-align: center;
          font-size: 0.9rem;
          color: var(--reader-text-muted, #64748b);
          margin-top: 0.75rem;
          margin-bottom: 2rem;
          font-style: italic;
        }

        .reader-content pre {
          white-space: pre-wrap;
          word-break: break-all;
          overflow-x: auto;
          max-width: 100%;
          background: var(--reader-heading, #0f172a);
          color: var(--reader-background, #f8fafc);
          padding: 1.5rem;
          border-radius: var(--reader-radius-md, 8px);
          font-family: monospace;
          font-size: 0.95rem;
          margin-bottom: 1.5rem;
        }

        /* Table Styling - Premium */
        .reader-content .table-responsive-wrapper {
          width: 100%;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          margin: 2.5rem 0;
          box-shadow: var(--reader-shadow-sm, 0 4px 6px -1px rgba(0,0,0,0.05));
          border-radius: var(--reader-radius-lg, 12px);
          border: 1px solid var(--reader-border, #e2e8f0);
        }

        .reader-content table {
          width: 100%;
          border-collapse: separate;
          border-spacing: 0;
          font-family: var(--reader-heading-font, 'Inter', sans-serif);
          font-size: 0.95rem;
          min-width: 600px;
        }
        .reader-content th, .reader-content td {
          padding: 1rem 1.25rem;
          text-align: left;
          border-bottom: 1px solid var(--reader-border, #e2e8f0);
          border-right: 1px solid var(--reader-border, #e2e8f0);
        }
        .reader-content th:last-child, .reader-content td:last-child {
          border-right: none;
        }
        .reader-content tr:last-child td {
          border-bottom: none;
        }
        .reader-content th {
          background-color: var(--reader-background, #f8fafc);
          font-weight: 600;
          color: var(--reader-secondary, #334155);
        }
        .reader-content tr:nth-child(even) td {
          background-color: var(--reader-surface-alt, #fcfcfd);
        }

        .reader-footer {
          margin-top: 4rem;
          padding-top: 2rem;
          border-top: 1px solid var(--reader-border, #f1f5f9);
          display: flex;
          justify-content: center;
        }
        .mark-read-btn {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 1rem 2.5rem;
          font-size: 1rem;
          font-weight: 700;
          border-radius: 99px;
          border: none;
          background: var(--reader-primary, var(--ios-olive));
          color: white;
          cursor: pointer;
          transition: all 0.3s;
          box-shadow: var(--reader-shadow-md, 0 10px 20px rgba(75, 107, 50, 0.2));
        }
        .mark-read-btn:hover { transform: translateY(-2px); box-shadow: var(--reader-shadow-lg, 0 15px 25px rgba(75, 107, 50, 0.3)); }
        .mark-read-btn.completed {
          background: var(--reader-success, #22c55e);
          cursor: default;
          box-shadow: none;
        }

        .empty-state {
          text-align: center;
          padding: 4rem 2rem;
          background: var(--reader-background, #f8fafc);
          border-radius: var(--reader-radius-lg, 16px);
          border: 2px dashed var(--reader-border, #e2e8f0);
          color: var(--reader-text-muted, #94a3b8);
        }

        .reader-layout { display: flex; flex-direction: column; gap: 1.5rem; align-items: stretch; }

        .toc-tabs {
          width: 100%;
          overflow-x: auto;
          scrollbar-width: none;
          -ms-overflow-style: none;
          padding-bottom: 0.5rem;
        }
        .toc-tabs::-webkit-scrollbar { display: none; }
        .tabs-container {
          display: flex;
          gap: 0.75rem;
          min-width: max-content;
        }
        .tab-btn {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.6rem 1.25rem;
          border-radius: 99px;
          border: 1px solid var(--reader-border, #e2e8f0);
          background: var(--reader-surface, white);
          color: var(--reader-secondary, #475569);
          font-size: 0.9rem;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s;
          white-space: nowrap;
          box-shadow: 0 2px 4px rgba(0,0,0,0.02);
        }
        .tab-btn:hover { background: var(--reader-background, #f8fafc); color: var(--reader-primary, var(--ios-olive)); border-color: var(--reader-border-strong, #cbd5e1); }
        .tab-btn.active { background: var(--reader-primary, var(--ios-olive)); color: white; border-color: var(--reader-primary, var(--ios-olive)); box-shadow: var(--reader-shadow-sm); }
        .tab-btn .chap-num { width: 22px; height: 22px; background: var(--reader-border, #e2e8f0); border-radius: 100px; display: flex; align-items: center; justify-content: center; font-size: 0.7rem; color: var(--reader-text-muted, #64748b); }
        .tab-btn.active .chap-num { background: rgba(255,255,255,0.25); color: white; }

        .chapter-title { font-size: 2rem; color: var(--reader-heading, #0f172a); margin-bottom: 2rem; padding-bottom: 1rem; border-bottom: 1px solid var(--reader-border, #f1f5f9); }

        .btn-paginate {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 1rem 2rem;
          border-radius: 99px;
          border: 1px solid var(--reader-border, #e2e8f0);
          background: var(--reader-surface, white);
          color: var(--reader-secondary, #475569);
          font-weight: 700;
          cursor: pointer;
          transition: all 0.2s;
        }
        .btn-paginate:hover { background: var(--reader-background, #f8fafc); color: var(--reader-primary, var(--ios-olive)); }
        .btn-paginate.primary { background: var(--reader-primary, var(--ios-olive)); color: white; border: none; box-shadow: var(--reader-shadow-sm); }
        .btn-paginate.primary:hover { transform: translateY(-2px); box-shadow: var(--reader-shadow-md); color: white; }

        /* Chapter badge is a button now; the long/short label swaps on phones */
        .nav-chapter-badge { border: none; font-family: inherit; cursor: default; }
        .nav-chapter-badge .nb-short { display: none; }
        .bk-toc-scrim { display: none; }

        /* Tablets and phones: the chapter list becomes a drawer opened from the chapter pill */
        @media (max-width: 900px) {
          .nav-chapter-badge { cursor: pointer; }
          .bk-reader-layout { display: block; }
          .reader-body-root .bk-sidebar {
            position: fixed !important; top: 0 !important; left: 0 !important; bottom: 0;
            width: min(320px, 86vw); height: 100% !important; max-height: none !important;
            z-index: 210; transform: translateX(-105%); transition: transform .22s ease; box-shadow: 0 0 40px rgba(0,0,0,.25);
          }
          .reader-body-root .bk-sidebar.open { transform: translateX(0); }
          .bk-toc-scrim { display: block; position: fixed; inset: 0; background: rgba(15,23,42,.45); z-index: 200; }
          .bk-main-content { padding-top: 0 !important; }
          .bk-article { padding: 1.25rem 1rem 2.5rem !important; }
        }

        /* Phones: two-row toolbar — [Back / chapter pill / Listen / share] then [theme / A- A+ / mode] */
        @media (max-width: 600px) {
          .reader-nav { padding: 0.5rem 0; }
          .nav-inner { padding: 0 0.6rem; gap: 0.4rem; flex-wrap: wrap; justify-content: flex-start; }
          .nav-left-group { order: 1; flex: 1 1 auto; min-width: 0; gap: 0.5rem; }
          .nav-title-group { min-width: 0; }
          .nav-book-title { display: none; }
          .nav-chapter-badge { font-size: 0.74rem; padding: 0.38rem 0.75rem; background: var(--reader-primary-soft, color-mix(in srgb, var(--reader-primary, #e11d48) 12%, transparent)); color: var(--reader-primary, #e11d48); border: 1px solid color-mix(in srgb, var(--reader-primary, #e11d48) 35%, transparent); }
          .nav-chapter-badge .nb-long { display: none; }
          .nav-chapter-badge .nb-short { display: inline; }
          .back-link { padding: 0.38rem 0.7rem; font-size: 0.8rem; }
          .nav-actions { display: contents; }
          .nav-listen-btn { order: 2; padding: 0.4rem 0.7rem; font-size: 0.78rem; }
          .nav-actions > .nav-icon-btn[aria-label="Share"] { order: 3; }
          .nav-actions > .nav-icon-btn[aria-label="Print"], .nav-actions > .nav-icon-btn[aria-label*="ullscreen"], .nav-action-separator { display: none; }
          .nav-inner::after { content: ''; order: 4; flex: 0 0 100%; height: 0; }
          .nav-actions > .rts-root { order: 5; }
          .nav-actions > .reader-fontsize-group { order: 6; }
          .nav-actions > .reader-mode-toggle { order: 7; margin-left: auto; }
          .reader-mode-btn { padding: 0.34rem 0.6rem; font-size: 0.74rem; }
          .reader-mode-btn svg { display: none; }
          .nav-actions > .rts-root .rts-trigger { padding: 0.36rem 0.6rem; font-size: 0.74rem; }
          .nav-actions > .reader-fontsize-group .nav-icon-btn { padding: 0.34rem 0.45rem; font-size: 0.74rem; }
          .nav-actions > .reader-mode-toggle { margin-left: 0; padding: 2px; }
          .reader-mode-btn { padding: 0.3rem 0.4rem; font-size: 0.68rem; }

          /* Chapter header + key takeaways, matching the phone design */
          .bk-chapter-header { text-align: center; padding-bottom: 0.9rem; }
          .bk-chapter-eyebrow {
            display: inline-block; padding: 0.3rem 0.9rem; border-radius: 999px; font-size: 0.7rem; letter-spacing: 0.14em;
            background: color-mix(in srgb, var(--reader-primary, #e11d48) 10%, transparent);
            border: 1px solid color-mix(in srgb, var(--reader-primary, #e11d48) 35%, transparent);
            color: var(--reader-primary, #e11d48); margin-bottom: 0.7rem;
          }
          .bk-chapter-title-wrapper { display: flex; flex-direction: column; align-items: center; }
          .bk-chapter-eyebrow { align-self: center; width: auto; }
          .bk-chapter-title { font-family: 'Merriweather', Georgia, 'Times New Roman', serif; font-size: 1.6rem; line-height: 1.25; text-transform: uppercase; text-align: center; }
          .bk-keyfacts {
            border: 1.5px solid color-mix(in srgb, var(--reader-primary, #e11d48) 30%, transparent) !important;
            border-radius: 16px !important; background: color-mix(in srgb, var(--reader-primary, #e11d48) 6%, transparent); padding: 1rem 1rem 0.6rem;
          }
          .bk-keyfacts-header { gap: 0.55rem; font-size: 0.82rem; letter-spacing: 0.08em; color: var(--reader-primary, #be123c); }
          .bk-keyfacts-header svg { width: 24px; height: 24px; padding: 5px; border-radius: 50%; background: var(--reader-primary, #e11d48); color: #fff; fill: #fff; flex: 0 0 24px; }
          .bk-keyfacts-list li { gap: 0.6rem; font-size: 0.92rem; line-height: 1.55; }
          .bk-keyfacts-bullet { font-size: 0 !important; width: 6px; height: 6px; min-width: 6px; padding: 0 !important; border-radius: 50%; background: var(--reader-primary, #e11d48) !important; margin-top: 0.6em; }
        }

        /* Phones, Normal/Book modes: the controls become a floating bottom dock (modes · Listen · A-/A+ · theme) */
        @media (max-width: 600px) {
          .reader-nav.reader-nav-paged { backdrop-filter: none; -webkit-backdrop-filter: none; }
          .reader-nav-paged .nav-inner { flex-wrap: nowrap; justify-content: flex-start; }
          .reader-nav-paged .nav-inner::after { display: none; }
          .reader-nav-paged .nav-left-group { flex: 1 1 auto; }
          .reader-nav-paged .nav-book-title { display: inline-block; max-width: 110px; text-transform: uppercase; font-size: 0.8rem; letter-spacing: 0.04em; }
          .reader-nav-paged .back-link span { display: none; }
          .reader-nav-paged .back-link { padding: 0.45rem 0.55rem; }
          .reader-nav-paged .nav-actions {
            display: flex; position: fixed; left: 10px; right: 10px; bottom: calc(66px + env(safe-area-inset-bottom, 0px)); z-index: 60;
            align-items: center; justify-content: space-between; gap: 0.25rem; padding: 0.45rem 0.5rem; border-radius: 20px;
            background: rgba(20, 16, 12, 0.94); border: 1px solid rgba(255, 255, 255, 0.1); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
          }
          .reader-nav-paged .nav-actions > .reader-mode-toggle { order: 1; margin: 0; background: transparent; border: none; padding: 0; gap: 2px; }
          .reader-nav-paged .nav-actions > .nav-action-separator { display: block; order: 2; height: 34px; }
          .reader-nav-paged .nav-actions > .nav-listen-btn { order: 3; flex-direction: column; gap: 2px; font-size: 0.66rem; padding: 0.4rem 0.55rem; border-radius: 12px; }
          .reader-nav-paged .nav-actions > .reader-fontsize-group { order: 4; }
          .reader-nav-paged .nav-actions > .rts-root { order: 5; }
          .reader-nav-paged .nav-actions > .nav-icon-btn { display: none; }
          .reader-nav-paged .reader-mode-btn { flex-direction: column; gap: 2px; font-size: 0.66rem; padding: 0.4rem 0.55rem; border-radius: 12px; }
          .reader-nav-paged .reader-mode-btn svg { display: block; width: 18px; height: 18px; }
          .reader-nav-paged .nav-actions > .rts-root { flex: 0 0 auto; }
          .reader-nav-paged .nav-actions > .rts-root .rts-trigger { padding: 0.45rem 0.5rem; font-size: 0; gap: 0; min-width: 0; }
          .reader-nav-paged .nav-actions > .rts-root .rts-trigger > :not(.rts-swatch):not(svg:first-child) { display: none; }
          .reader-nav-paged .nav-actions > .reader-mode-toggle .reader-mode-btn { padding: 0.4rem 0.4rem; }
          .reader-nav-paged .nav-actions > .nav-listen-btn { padding: 0.4rem 0.45rem; }
        }

        @media (max-width: 600px) {
          .reader-card { padding: 2rem 1.5rem; }
          .resource-title { font-size: 1.75rem; }
          .reader-footer { flex-direction: column; gap: 1rem; }
          .reader-footer button { width: 100%; justify-content: center; }
          .nav-inner { flex-wrap: wrap; }
        }
      `}} />
      </div>
    </ReaderThemeProvider>
  );
};

export default SecureReader;

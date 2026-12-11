#!/usr/bin/env node
/**
 * scripts/inject_esm_excapf_all.mjs
 *
 * Parses all 57 ESM & Ex-CAPF Excel workbooks (1,463 exam sheets across Central,
 * State, and UT exams) and injects structured "Key Benefits for Ex-Servicemen (ESM)"
 * and "Key Benefits for Ex-CAPF (Ex-Paramilitary) Personnel" blocks into each exam's
 * Introduction JSON (`chapters/chapter-1.json`) in Cloudflare R2 at the exact anchor
 * specified by the sheet's Position column.
 *
 * Dry-run by default! Always run `node scripts/backup_intros_r2.mjs` before `--execute`.
 * Use `node scripts/revert_intros_r2.mjs --latest --execute` (or `--strip-esm-v2 --execute`)
 * to roll back cleanly.
 *
 * Usage:
 *   node scripts/inject_esm_excapf_all.mjs --dir <extracted_zip_dir>
 *   node scripts/inject_esm_excapf_all.mjs --dir <dir> --only "SSC CGL"
 *   node scripts/inject_esm_excapf_all.mjs --dir <dir> --only "SSC CGL" --execute
 *   node scripts/inject_esm_excapf_all.mjs --dir <dir> --execute
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import pLimit from 'p-limit';
import { createClient } from '@supabase/supabase-js';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getS3Client, uploadToR2 } from './lib/ingest-drive-content.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
const EXECUTE = ARGS.includes('--execute');
const DIR_ARG = (() => {
  const i = ARGS.indexOf('--dir');
  return i >= 0 ? ARGS[i + 1] : null;
})();
const ONLY = (() => {
  const i = ARGS.indexOf('--only');
  return i >= 0 ? ARGS[i + 1] : null;
})();
const LIMIT = (() => {
  const i = ARGS.indexOf('--limit');
  return i >= 0 ? parseInt(ARGS[i + 1], 10) : Infinity;
})();

const DEFAULT_DIR = '/Users/souvik/.gemini/antigravity/brain/c5f7a811-6485-4f38-a14f-8158aff4f765/scratch/esm_zip/ESM_ExCAPF_Content';
const CONTENT_DIR = DIR_ARG || DEFAULT_DIR;

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL || '').replace(/\/+$/, '');
const R2_BUCKET = process.env.R2_BUCKET_NAME;

function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRegion(s) {
  const n = normalizeText(s);
  if (!n || n === 'central' || n === 'all india' || n === 'national') return 'central';
  if (n.includes('andaman') || n.includes('nicobar')) return 'andaman and nicobar islands';
  if (n.includes('dadra') || n.includes('daman') || n === 'dnh dd') return 'dadra and nagar haveli and daman and diu';
  if (n.includes('jammu') || n.includes('kashmir') || n === 'jk') return 'jammu and kashmir';
  if (n.includes('delhi')) return 'delhi';
  if (n.includes('puducherry') || n.includes('pondicherry')) return 'puducherry';
  if (n.includes('lakshadwee')) return 'lakshadweep';
  if (n.includes('orissa') || n.includes('odisha')) return 'odisha';
  if (n.includes('uttaranchal') || n.includes('uttarakhand')) return 'uttarakhand';
  return n;
}

function regionFromWorkbookName(scope, filename) {
  if (scope === 'central') return 'central';
  const cleaned = filename
    .replace(/^(State|UT)_\d+_/i, '')
    .replace(/_ESM_ExCAPF_Position_Content\.xlsx$/i, '')
    .replace(/_/g, ' ');
  return normalizeRegion(cleaned);
}

async function readXlsxSheets(filePath) {
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const wbXml = await zip.file('xl/workbook.xml').async('string');
  const wbDoc = new DOMParser().parseFromString(wbXml, 'text/xml');
  const sheetNames = Array.from(wbDoc.getElementsByTagName('sheet')).map((s) => s.getAttribute('name'));

  let sharedStrings = [];
  if (zip.file('xl/sharedStrings.xml')) {
    const ssXml = await zip.file('xl/sharedStrings.xml').async('string');
    const ssDoc = new DOMParser().parseFromString(ssXml, 'text/xml');
    sharedStrings = Array.from(ssDoc.getElementsByTagName('si')).map((si) =>
      Array.from(si.getElementsByTagName('t')).map((t) => t.textContent || '').join('')
    );
  }

  const sheets = [];
  for (let idx = 0; idx < sheetNames.length; idx++) {
    const sFile = zip.file(`xl/worksheets/sheet${idx + 1}.xml`);
    if (!sFile) continue;
    const sXml = await sFile.async('string');
    const sDoc = new DOMParser().parseFromString(sXml, 'text/xml');
    const rows = Array.from(sDoc.getElementsByTagName('row')).map((rowEl) => {
      const out = [];
      for (const c of Array.from(rowEl.getElementsByTagName('c'))) {
        const ref = c.getAttribute('r') || '';
        let colIdx = 0;
        for (const ch of ref.replace(/[0-9]/g, '')) colIdx = colIdx * 26 + (ch.charCodeAt(0) - 64);
        colIdx -= 1;
        const t = c.getAttribute('t');
        out[colIdx] =
          t === 's'
            ? (sharedStrings[Number(c.getElementsByTagName('v')[0]?.textContent)] ?? '')
            : t === 'inlineStr'
              ? Array.from(c.getElementsByTagName('t')).map((x) => x.textContent || '').join('')
              : (c.getElementsByTagName('v')[0]?.textContent ?? '');
      }
      return out;
    });
    sheets.push({ sheetName: sheetNames[idx], rows });
  }
  return sheets;
}

async function loadAllWorkbookSheets(rootDir) {
  const dirs = [
    { sub: '1_CENTRAL_EXAMS', scope: 'central' },
    { sub: '2_STATE_EXAMS', scope: 'state' },
    { sub: '3_UT_EXAMS', scope: 'ut' },
  ];
  const allSheets = [];
  for (const { sub, scope } of dirs) {
    const fullDir = path.join(rootDir, sub);
    if (!fs.existsSync(fullDir)) continue;
    const files = fs.readdirSync(fullDir).filter((f) => f.endsWith('.xlsx')).sort();
    for (const file of files) {
      const region = regionFromWorkbookName(scope, file);
      const categoryHint = scope === 'central'
        ? file.replace(/_ESM_ExCAPF_Position_Content\.xlsx$/i, '').replace(/_/g, ' ')
        : '';
      const sheets = await readXlsxSheets(path.join(fullDir, file));
      for (const s of sheets) {
        const headerRaw = String(s.rows[0]?.[0] || '').trim();
        const docxMatch = headerRaw.match(/\(([^)]+\.docx)\)/i);
        const docxHint = docxMatch ? docxMatch[1].trim() : '';
        const examTitle = headerRaw.replace(/\([^)]+\.docx\)/gi, '').trim() || s.sheetName;
        const entries = s.rows
          .slice(2)
          .map((r) => ({ position: String(r[0] || '').trim(), content: String(r[1] || '').trim() }))
          .filter((e) => e.content.length > 0);
        if (entries.length === 0) continue;
        allSheets.push({
          scope,
          region,
          categoryHint,
          workbook: file,
          sheetName: s.sheetName,
          examTitle,
          docxHint,
          entries,
        });
      }
    }
  }
  return allSheets;
}

async function fetchAll(table, select) {
  let all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select(select).range(from, from + 999);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  return all;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function stripTags(html) {
  return String(html || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'of', 'in', 'to', 'by', 'on', 'with', 'or', 'at', 'as',
  'exam', 'exams', 'examination', 'recruitment', 'recuitment', 'entry', 'post', 'posts',
  'india', 'indian', 'govt', 'government', 'department', 'dept', 'board', 'commission',
  'service', 'services', 'combined', 'direct', 'various', 'cadre', 'level', 'test',
  'introduction', 'intro', 'state', 'ut', 'union', 'territory', 'public',
]);

function significantTokens(s) {
  return new Set(
    normalizeText(s)
      .split(' ')
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
  );
}

const STATE_NAME_LIST = [
  'andhra pradesh', 'arunachal pradesh', 'assam', 'bihar', 'chhattisgarh', 'goa', 'gujarat',
  'haryana', 'himachal pradesh', 'jharkhand', 'karnataka', 'kerala', 'madhya pradesh',
  'maharashtra', 'manipur', 'meghalaya', 'mizoram', 'nagaland', 'odisha', 'punjab',
  'rajasthan', 'sikkim', 'tamil nadu', 'telangana', 'tripura', 'uttar pradesh',
  'uttarakhand', 'west bengal', 'delhi', 'jammu and kashmir', 'ladakh', 'chandigarh',
  'puducherry', 'lakshadweep', 'andaman and nicobar islands',
];

function inferSheetExplicitRegion(sheet) {
  if (sheet.scope !== 'central') return sheet.region;
  const hay = normalizeText(`${sheet.examTitle} ${sheet.sheetName}`);
  for (const st of STATE_NAME_LIST) {
    if (hay.includes(st)) return st;
  }
  return 'central';
}

function scoreMatch(sheet, candidate) {
  // Strict scope & region isolation — allow state-named sheets inside Central Judiciary/Banking workbooks
  // to match their own state (never another state!)
  const sheetRegion = inferSheetExplicitRegion(sheet);
  if (sheetRegion === 'central') {
    if (candidate.region !== 'central') return 0;
  } else {
    if (candidate.region !== sheetRegion && !(sheet.scope === 'central' && candidate.region === 'central')) return 0;
  }

  // 1. Exact .docx source_file match
  if (sheet.docxHint && candidate.sourceFile) {
    const a = normalizeText(sheet.docxHint.replace(/\.docx$/i, ''));
    const b = normalizeText(candidate.sourceFile.replace(/\.docx$/i, ''));
    if (a && b && a === b) return 110;
  }

  const sheetNames = [sheet.examTitle, sheet.sheetName]
    .map((x) => normalizeText(x))
    .filter(Boolean);
  const candNames = [candidate.examName, candidate.resourceTitle, candidate.resourceExamName]
    .map((x) => normalizeText(x))
    .filter(Boolean);

  let best = 0;
  for (const s of sheetNames) {
    for (const c of candNames) {
      if (s === c) return 100;
      const sNoParen = normalizeText(s.replace(/\([^)]*\)/g, ''));
      const cNoParen = normalizeText(c.replace(/\([^)]*\)/g, ''));
      if (sNoParen && cNoParen && sNoParen === cNoParen) best = Math.max(best, 94);

      if (s.length >= 4 && c.length >= 4 && (c.includes(s) || s.includes(c))) {
        const ratio = Math.min(s.length, c.length) / Math.max(s.length, c.length);
        if (ratio >= 0.35) best = Math.max(best, 72 + Math.round(ratio * 20));
      }

      const aWords = significantTokens(s);
      const bWords = significantTokens(c);
      if (aWords.size > 0 && bWords.size > 0) {
        let overlap = 0;
        for (const w of aWords) if (bWords.has(w)) overlap++;
        if (overlap === 0) continue;
        const union = new Set([...aWords, ...bWords]).size;
        const jaccard = overlap / union;
        const minContainment = overlap / Math.min(aWords.size, bWords.size);
        if (jaccard >= 0.45) {
          best = Math.max(best, Math.round(jaccard * 90));
        } else if (overlap >= 2 && minContainment >= 0.75) {
          best = Math.max(best, Math.round(minContainment * 82));
        }
      }
    }
  }
  return best;
}

function detectSectionHeadingLevel(blocks) {
  const counts = new Map();
  for (const b of blocks) {
    if (b.type === 'heading' && b.level) counts.set(b.level, (counts.get(b.level) || 0) + 1);
  }
  let bestLevel = 3;
  let bestCount = -1;
  for (const [lvl, cnt] of counts) {
    if (cnt > bestCount) { bestLevel = lvl; bestCount = cnt; }
  }
  return bestLevel;
}

function buildSectionBlocks(entries, sectionLevel) {
  const blocks = [];
  let sectionPrefix = 'esm-v2';
  let idx = 0;

  for (const { content } of entries) {
    idx++;
    const text = content.trim();
    if (!text) continue;

    // Detect top section headings ("Key Benefits for Ex-Servicemen (ESM)" / "Key Benefits for Ex-CAPF...")
    const esmHeadMatch = text.match(/^(Key Benefits for Ex-Servicemen \(ESM\))\s*([\s\S]*)$/i);
    const capfHeadMatch = text.match(/^(Key Benefits for Ex-CAPF[^\n.]*(?:Personnel)?)\s*([\s\S]*)$/i);

    if (esmHeadMatch) {
      sectionPrefix = 'esm-v2';
      blocks.push({
        id: `${sectionPrefix}-heading`,
        type: 'heading',
        level: sectionLevel,
        content: escapeHtml(esmHeadMatch[1].trim()),
      });
      if (esmHeadMatch[2] && esmHeadMatch[2].trim()) {
        blocks.push({
          id: `${sectionPrefix}-intro`,
          type: 'paragraph',
          content: escapeHtml(esmHeadMatch[2].trim()),
        });
      }
      continue;
    }

    if (capfHeadMatch) {
      sectionPrefix = 'excapf-v2';
      blocks.push({
        id: `${sectionPrefix}-heading`,
        type: 'heading',
        level: sectionLevel,
        content: escapeHtml(capfHeadMatch[1].trim()),
      });
      if (capfHeadMatch[2] && capfHeadMatch[2].trim()) {
        blocks.push({
          id: `${sectionPrefix}-intro`,
          type: 'paragraph',
          content: escapeHtml(capfHeadMatch[2].trim()),
        });
      }
      continue;
    }

    // Format numbered points with optional • bullet items
    const parts = text.split(/\s*•\s+/).map((p) => p.trim()).filter(Boolean);
    const lead = parts[0] || text;
    // Bold the numbered title prefix if present (e.g. "1. Who is an Ex-Serviceman", "2. Age Relaxation")
    const formattedLead = lead.replace(
      /^(\d+\.\s+[^:.?\n]{3,60}?)(?:\s{2,}|\n|:|\s+(?=(?:A |An |The |In |For |Ex-|ESM|Retired|There |Posts |No |Military|Select |Discharge|All |Many )))/,
      (m, title) => `<strong>${escapeHtml(title.trim())}:</strong> `
    );
    const leadHtml = formattedLead.startsWith('<strong>')
      ? formattedLead.replace(/^<strong>([^<]+)<\/strong>\s*([\s\S]*)$/, (_, h, rest) => `<strong>${h}</strong> ${escapeHtml(rest.trim())}`)
      : escapeHtml(lead);

    blocks.push({
      id: `${sectionPrefix}-p${idx}`,
      type: 'paragraph',
      content: leadHtml,
    });

    if (parts.length > 1) {
      blocks.push({
        id: `${sectionPrefix}-list-${idx}`,
        type: 'list',
        items: parts.slice(1).map((item) => escapeHtml(item)),
      });
    }
  }

  return blocks;
}

const FOOTER_HEADING_RE = /^(?:\d+\.\s*)?(?:important\s+(?:website\s+)?links?|website|official\s+website|preparation\s+tips|pro-?tips|important\s+note)\b/i;

function findInsertionIndex(blocks, firstPosition) {
  const pos = String(firstPosition || '');

  // Tier 1: Exact "before 'Key Benefits for Agniveers'" or "BEFORE ... 'Ex-Agniveer ...'"
  const beforeMatch = pos.match(/before(?:\s+the\s+paragraph\s+starting)?\s+['"]([^'"]+)['"]/i);
  if (beforeMatch) {
    const needle = normalizeText(beforeMatch[1]);
    const hit = blocks.findIndex((b) => normalizeText(stripTags(b.content || '')).includes(needle));
    if (hit >= 0) return { index: hit, tier: 'tier1-before-anchor' };
  }

  // Fallback Tier 1b: any Agniveer heading/paragraph
  const agniHit = blocks.findIndex((b) => /\b(key benefits for agniveer|ex-?agniveer\s+(?:reservation|considerations|benefits|quota))/i.test(stripTags(b.content || '')));
  if (agniHit >= 0) return { index: agniHit, tier: 'tier1b-agniveer' };

  // Tier 2: "After '<section>'" or "In '<section>'"
  const secMatch = pos.match(/(?:after|in)\s+['"]([^'"]+)['"]/i);
  if (secMatch) {
    const secNeedle = normalizeText(secMatch[1].replace(/^\d+\.\s*/, ''));
    const headIdx = blocks.findIndex(
      (b) => b.type === 'heading' && normalizeText(stripTags(b.content || '')).includes(secNeedle)
    );
    if (headIdx >= 0) {
      const headLvl = blocks[headIdx].level || 3;
      let insertAt = blocks.length;
      for (let i = headIdx + 1; i < blocks.length; i++) {
        if (blocks[i].type === 'heading' && (blocks[i].level || 3) <= headLvl) {
          insertAt = i;
          break;
        }
      }
      return { index: insertAt, tier: 'tier2-section-end' };
    }
  }

  // Tier 3: Before footer headings
  const footerIdx = blocks.findIndex((b) => b.type === 'heading' && FOOTER_HEADING_RE.test(stripTags(b.content || '')));
  if (footerIdx >= 0) return { index: footerIdx, tier: 'tier3-before-footer' };

  return { index: blocks.length, tier: 'tier3-append' };
}

function keyPrefixFromUrl(storageBaseUrl) {
  if (!storageBaseUrl) return null;
  const clean = storageBaseUrl.replace(/\/+$/, '') + '/';
  const prefix = `${R2_PUBLIC_URL}/`;
  if (!clean.startsWith(prefix)) return null;
  return clean.slice(prefix.length);
}

async function main() {
  console.log(`Mode: ${EXECUTE ? 'EXECUTE (writing to Cloudflare R2)' : 'DRY RUN'}`);
  console.log(`Source Dir: ${CONTENT_DIR}\n`);

  const [sheets, exams, intros, mapRows, resources] = await Promise.all([
    loadAllWorkbookSheets(CONTENT_DIR),
    fetchAll('lc_exams', 'id, name, category, region:lc_regions(name, level)'),
    fetchAll('lc_exam_intro', 'exam_id, source, resource_id'),
    fetchAll('lc_exam_resource_map', 'exam_id, resource_id, category').then((r) =>
      r.filter((x) => (x.category || '').toLowerCase().trim() === 'intro')
    ),
    fetchAll('resources', 'resource_id, title, source_file, exam_name, category, storage_base_url, chapter_count'),
  ]);

  const resById = new Map(resources.map((r) => [r.resource_id, r]));
  const introResByExam = new Map();
  for (const i of intros) {
    if (i.source === 'auto' && i.resource_id && resById.has(i.resource_id)) {
      introResByExam.set(i.exam_id, resById.get(i.resource_id));
    }
  }
  for (const m of mapRows) {
    if (!introResByExam.has(m.exam_id) && m.resource_id && resById.has(m.resource_id)) {
      introResByExam.set(m.exam_id, resById.get(m.resource_id));
    }
  }

  const candidates = [];
  for (const ex of exams) {
    const res = introResByExam.get(ex.id);
    if (!res?.storage_base_url) continue;
    const keyPrefix = keyPrefixFromUrl(res.storage_base_url);
    if (!keyPrefix) continue;
    const region = ex.region?.level === 'central' || !ex.region?.name ? 'central' : normalizeRegion(ex.region.name);
    candidates.push({
      examId: ex.id,
      examName: ex.name,
      category: ex.category,
      region,
      resourceId: res.resource_id,
      resourceTitle: res.title,
      resourceExamName: res.exam_name,
      sourceFile: res.source_file,
      keyPrefix,
    });
  }

  console.log(`Loaded ${sheets.length} Excel sheets across 57 workbooks.`);
  console.log(`Loaded ${candidates.length} R2-backed Exam Intro targets.\n`);

  const matched = [];
  const unmatched = [];
  const usedPrefixes = new Set();

  for (const sh of sheets) {
    if (ONLY) {
      const q = ONLY.toLowerCase();
      if (!`${sh.examTitle} ${sh.sheetName} ${sh.workbook}`.toLowerCase().includes(q)) continue;
    }
    let bestCand = null;
    let bestScore = 0;
    for (const c of candidates) {
      const sc = scoreMatch(sh, c);
      if (sc > bestScore) {
        bestScore = sc;
        bestCand = c;
      }
    }
    if (bestCand && bestScore >= 60) {
      if (usedPrefixes.has(bestCand.keyPrefix)) continue;
      usedPrefixes.add(bestCand.keyPrefix);
      matched.push({ sheet: sh, candidate: bestCand, score: bestScore });
    } else {
      unmatched.push({
        scope: sh.scope,
        region: sh.region,
        workbook: sh.workbook,
        sheetName: sh.sheetName,
        examTitle: sh.examTitle,
        bestScore,
        bestCandidate: bestCand?.examName || null,
      });
    }
  }

  const targets = matched.slice(0, LIMIT);
  console.log(`Matched: ${matched.length} | Unmatched: ${unmatched.length} | Processing: ${targets.length}`);

  const reportDir = path.join(__dirname, 'backups');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, 'esm_excapf_match_report.json'),
    JSON.stringify({ totalSheets: sheets.length, matched: matched.length, unmatchedCount: unmatched.length, unmatched }, null, 2)
  );

  if (targets.length === 0) {
    console.log('No targets to process.');
    return;
  }

  const s3 = getS3Client();
  const limit = pLimit(10);
  const tierStats = {};
  let updated = 0;
  let failed = 0;

  await Promise.all(
    targets.map(({ sheet, candidate, score }) =>
      limit(async () => {
        const key = `${candidate.keyPrefix}chapters/chapter-1.json`;
        try {
          const out = await s3.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key }));
          const raw = Buffer.from(await out.Body.transformToByteArray()).toString('utf8');
          const chapter = JSON.parse(raw);
          if (!Array.isArray(chapter.blocks)) {
            failed++;
            return;
          }

          // Remove any previous legacy ESM table or prior esm-v2/excapf-v2 blocks (100% idempotent)
          const cleanBlocks = chapter.blocks.filter(
            (b) => !/^(esm-heading-1|esm-table-1|esm-v2-|excapf-v2-)/.test(String(b?.id || ''))
          );
          const sectionLevel = detectSectionHeadingLevel(cleanBlocks);
          const newBlocks = buildSectionBlocks(sheet.entries, sectionLevel);
          const { index, tier } = findInsertionIndex(cleanBlocks, sheet.entries[0]?.position || '');
          tierStats[tier] = (tierStats[tier] || 0) + 1;

          if (EXECUTE) {
            cleanBlocks.splice(index, 0, ...newBlocks);
            chapter.blocks = cleanBlocks;
            await uploadToR2(s3, R2_BUCKET, key, Buffer.from(JSON.stringify(chapter, null, 2)), 'application/json');
          }
          updated++;
          if (ONLY || updated <= 5 || updated % 100 === 0) {
            console.log(`  [${updated}/${targets.length}] ${candidate.examName} (${candidate.region}) | score=${score} | ${tier} | +${newBlocks.length} blocks`);
          }
        } catch (err) {
          failed++;
          console.warn(`  [FAIL] ${candidate.examName} (${key}): ${err.message}`);
        }
      })
    )
  );

  console.log('\nAnchor placement breakdown:', tierStats);
  console.log(`Done! ${EXECUTE ? 'Updated' : 'Dry-run verified'}: ${updated} | Failed: ${failed}`);
  console.log(`Match report saved to: scripts/backups/esm_excapf_match_report.json`);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

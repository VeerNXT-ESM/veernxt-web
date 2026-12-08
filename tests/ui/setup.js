import { vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { fakeSupabase, log, resetLog } from './fakeSupabase.js';

// ── Replace the real Supabase client everywhere ─────────────────────────────
vi.mock('../../src/lib/supabase.js', () => ({
  supabase: fakeSupabase,
  getEngineUrl: () => '',
}));

// axios is used for /api/profile/recommend etc. — never hit the network.
vi.mock('axios', () => {
  const ok = (url) => {
    if (url) log.fetches.push(String(url));
    return Promise.resolve({ data: { ok: true, jobs: [], recommendations: [], exams: [] } });
  };
  const api = { get: ok, post: ok, put: ok, delete: ok, patch: ok };
  return { default: { ...api, create: () => api }, ...api };
});

// Flip-book lib touches canvas/DOM APIs jsdom lacks.
vi.mock('react-pageflip', () => ({
  default: ({ children }) => children,
}));

// ── Browser APIs jsdom does not implement ───────────────────────────────────
window.matchMedia = window.matchMedia || ((q) => ({
  matches: false, media: q, onchange: null,
  addListener() {}, removeListener() {},
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; },
}));
class NoopObserver { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
window.IntersectionObserver = window.IntersectionObserver || NoopObserver;
window.ResizeObserver = window.ResizeObserver || NoopObserver;
window.scrollTo = () => {};
Element.prototype.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};
HTMLMediaElement.prototype.play = () => Promise.resolve();
HTMLMediaElement.prototype.pause = () => {};
URL.createObjectURL = URL.createObjectURL || (() => 'blob:fake');

// ── Network: record every request, answer API calls with a benign payload ───
globalThis.fetch = vi.fn(async (input) => {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  log.fetches.push(url);
  const body = { ok: true, jobs: [], exams: [], exam: null, resources: [], recommendations: [], chapters: [], metadata: null };
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => '',
    blob: async () => new Blob([]),
  };
});

// Silence expected noise but keep real errors visible to the tests.
const origError = console.error;
console.error = (...args) => {
  const msg = String(args[0] ?? '');
  if (msg.includes('not wrapped in act(')) return;
  log.consoleErrors = log.consoleErrors || [];
  log.consoleErrors.push(msg.slice(0, 300));
  origError(...args);
};

afterEach(() => {
  cleanup();
  resetLog();
  log.consoleErrors = [];
  window.history.pushState({}, '', '/');
  localStorage.clear();
});

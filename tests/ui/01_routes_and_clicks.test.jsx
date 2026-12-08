import React from 'react';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { log, resetLog, setFakeSession } from './fakeSupabase.js';
import { mountAt } from './00_harness.test.jsx';

const LEGACY = 'C-12b48ae1eb';
const UUID = '8d2f0a3e-5b1c-4c8e-9a47-3f1d2b6a7c90';

// Every user-facing route a tester can reach (params filled with realistic values).
const ROUTES = [
  '/dashboard',
  '/profiling',
  '/profiling/results',
  '/subscribe',
  '/learning-center',
  `/learning-center?exam=${LEGACY}`,
  `/learning-center?exam=${UUID}`,
  `/exam/${LEGACY}`,
  '/jobs',
  '/network',
  '/network?tab=veterans',
  '/network?tab=mentors',
  '/network?tab=recruiters',
  '/messaging',
  '/quiz-center',
  `/quiz-center?exam=${LEGACY}`,
  '/pyq-center',
  '/study-materials',
  `/study-materials?exam=${LEGACY}`,
  '/financial-guidance',
  '/financial-guidance?topic=loans',
  '/financial-guidance?topic=startup',
  '/financial-guidance?topic=pension',
  '/cv',
  '/rewards',
  '/legal-aid',
  '/private-sector',
  '/private-sector/profile',
  '/private-sector/opportunities',
  '/privacy',
  '/support',
  '/legal',
  '/v2',
  '/v2/learning',
];

let errors;
beforeEach(() => {
  resetLog();
  setFakeSession(true);
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => {
    const msg = a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ');
    // ignore noisy-but-harmless jsdom/React warnings
    if (/not wrapped in act|Not implemented|validateDOMNesting|Each child in a list|unique "key"|act\(/.test(msg)) return;
    errors.push(msg.slice(0, 200));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Every route mounts with no crash and no invalid DB query', () => {
  for (const route of ROUTES) {
    it(`GET ${route}`, async () => {
      const { container } = await mountAt(route);
      expect(container.innerHTML.length, `${route} rendered nothing`).toBeGreaterThan(20);
      expect(log.violations, `DB violations on ${route}`).toEqual([]);
      expect(errors, `console.error on ${route}`).toEqual([]);
    });
  }
});

describe('Logged-out visitors', () => {
  it('landing page renders and CTA links go to /login', async () => {
    setFakeSession(false);
    const { container } = await mountAt('/');
    expect(container.querySelector('a[href="/login"]')).toBeTruthy();
    expect(log.violations).toEqual([]);
  });

  it('protected route redirects to /login', async () => {
    setFakeSession(false);
    await mountAt('/dashboard');
    expect(window.location.pathname).toBe('/login');
  });
});

describe('Dashboard clicks (as a tester would)', () => {
  const clickText = (re) => {
    const el = screen.getAllByText(re)[0];
    fireEvent.click(el.closest('a,button,[role=button],.dash-hub-row,.category-card') || el);
  };
  const settle = async () => { await new Promise((r) => setTimeout(r, 120)); };

  const CASES = [
    [/^Peers$/, '/network', 'tab=veterans'],
    [/^Mentorship$/, '/network', 'tab=mentors'],
    [/^Recruiters$/, '/network', 'tab=recruiters'],
    [/^Education Loans$/, '/financial-guidance', 'topic=loans'],
    [/^Start-up Funding$/, '/financial-guidance', 'topic=startup'],
    [/^Pension Guidance$/, '/financial-guidance', 'topic=pension'],
    [/^Study Guides$/, '/learning-center', ''],
    [/^PYQ Center$/, '/pyq-center', ''],
    [/^Quiz Center$/, '/quiz-center', ''],
    [/^Browse Jobs$/, '/jobs', ''],
    [/^ATS CV Builder$/, '/cv', ''],
  ];

  for (const [label, path, query] of CASES) {
    it(`click "${label}" -> ${path}${query ? '?' + query : ''}`, async () => {
      await mountAt('/dashboard');
      clickText(label);
      await settle();
      expect(window.location.pathname).toBe(path);
      if (query) expect(window.location.search).toContain(query);
      expect(log.violations).toEqual([]);
    });
  }

  it('clicking a Top-10 recommendation opens learning-center without a DB 400', async () => {
    await mountAt('/dashboard');
    const link = document.querySelector('a.recommendation-item');
    expect(link, 'no recommendation rows rendered').toBeTruthy();
    fireEvent.click(link);
    await settle();
    expect(window.location.pathname).toBe('/learning-center');
    for (let i = 0; i < 6; i++) await settle();
    expect(log.violations).toEqual([]);
  });
});

describe('Header navigation (every nav item)', () => {
  const NAV = [
    ['Network', '/network'],
    ['Learning', '/learning-center'],
    ['Jobs', '/jobs'],
    ['Messages', '/messaging'],
    ['Finance', '/financial-guidance'],
    ['Legal Aid', '/legal-aid'],
    ['Private Sector', '/private-sector'],
  ];
  for (const [label, path] of NAV) {
    it(`header "${label}" -> ${path}`, async () => {
      await mountAt('/dashboard');
      const link = [...document.querySelectorAll('.header-nav-pills a')].find((a) => a.textContent.trim() === label);
      expect(link, `nav link ${label} missing`).toBeTruthy();
      fireEvent.click(link);
      await new Promise((r) => setTimeout(r, 150));
      expect(window.location.pathname.startsWith(path)).toBe(true);
      expect(log.violations).toEqual([]);
    });
  }
});

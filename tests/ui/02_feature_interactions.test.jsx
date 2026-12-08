import React from 'react';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { log, resetLog, setFakeSession } from './fakeSupabase.js';
import { mountAt, clickAndSettle, changeAndSettle, settle } from './renderApp.jsx';

let errors;
beforeEach(() => {
  resetLog();
  setFakeSession(true);
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => {
    const msg = a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ');
    if (/not wrapped in act|Not implemented|validateDOMNesting|Each child in a list|unique "key"|act\(/.test(msg)) return;
    errors.push(msg.slice(0, 200));
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function assertHealthy(context) {
  expect(log.violations, `DB violations in ${context}`).toEqual([]);
  expect(errors, `console.error in ${context}`).toEqual([]);
}

describe('Dashboard interactions', () => {
  it('opens and closes Edit Profile modal cleanly', async () => {
    await mountAt('/dashboard');
    const editBtn = screen.getAllByRole('button', { name: /Edit Profile/i })[0];
    await clickAndSettle(editBtn);

    expect(screen.getByText(/Edit Profile Details/i)).toBeInTheDocument();

    // Close via Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    await settle(4);
    assertHealthy('Dashboard Edit Profile modal');
  });

  it('triggers Recalculate cleanly and calls /api/profile/recommend', async () => {
    await mountAt('/dashboard');
    const recalcBtn = screen.getByRole('button', { name: /Recalculate/i });
    await clickAndSettle(recalcBtn, 8);

    const calledRecommend = log.fetches.some((url) => String(url).includes('/api/profile/recommend'));
    expect(calledRecommend).toBe(true);
    expect(window.location.pathname).toBe('/profiling/results');
    assertHealthy('Dashboard Recalculate');
  });
});

describe('ProfilingResults interactions', () => {
  it('expands Study Guides & Mock Tests drawer for a legacy C-xxxx exam without DB 400', async () => {
    await mountAt('/profiling/results');
    const prepButtons = screen.queryAllByRole('button', { name: /Study Guides & Mock Tests/i });
    if (prepButtons.length > 0) {
      await clickAndSettle(prepButtons[0], 6);
    }
    assertHealthy('ProfilingResults ExamPrepSection');
  });
});

describe('QuizCenter interactions', () => {
  it('switches tabs, searches, and toggles Show all tests cleanly', async () => {
    const { container } = await mountAt('/quiz-center');

    for (const label of [/Full Mock/i, /Sectional/i, /Topic/i, /Previous Year/i]) {
      const btn = screen.queryAllByRole('button', { name: label })[0];
      if (btn) await clickAndSettle(btn, 3);
    }

    const searchInput = container.querySelector('input[type="search"], input[type="text"], input[placeholder*="Search" i]');
    if (searchInput) {
      await changeAndSettle(searchInput, 'SSC');
      await changeAndSettle(searchInput, '');
    }

    const showAllBtn = screen.queryByRole('button', { name: /Show all tests/i });
    if (showAllBtn) {
      await clickAndSettle(showAllBtn, 4);
    }

    assertHealthy('QuizCenter tabs/search/showAll');
  });
});

describe('StudyMaterialsPage interactions', () => {
  it('hides Central GS book and opens View Details & Compare Books modals cleanly', async () => {
    const { container } = await mountAt('/study-materials');

    expect(container.textContent).not.toMatch(/Central GS Complete Guide/i);

    const viewBtns = screen.queryAllByRole('button', { name: /View Details/i });
    if (viewBtns.length > 0) {
      await clickAndSettle(viewBtns[0], 4);
      fireEvent.keyDown(window, { key: 'Escape' });
      await settle(3);
    }

    const compareBtn = screen.queryByRole('button', { name: /Compare Books/i });
    if (compareBtn) {
      await clickAndSettle(compareBtn, 4);
      fireEvent.keyDown(window, { key: 'Escape' });
      await settle(3);
    }

    assertHealthy('StudyMaterialsPage modals');
  });
});

describe('CVBuilder interactions', () => {
  it('defaults to Corporate Executive template and runs Autogenerate cleanly', async () => {
    const { container } = await mountAt('/cv');
    expect(container.textContent).toMatch(/Corporate Executive/i);

    const autoBtn = screen.queryByRole('button', { name: /Autogenerate/i });
    if (autoBtn) {
      await clickAndSettle(autoBtn, 4);
    }

    assertHealthy('CVBuilder default & Autogenerate');
  });
});

describe('Network & Messaging interactions', () => {
  it('switches Network tabs and searches cleanly', async () => {
    const { container } = await mountAt('/network');

    for (const label of [/Veterans|Peers/i, /Mentors/i, /Recruiters/i]) {
      const btn = screen.queryAllByRole('button', { name: label })[0];
      if (btn) await clickAndSettle(btn, 3);
    }

    const searchInput = container.querySelector('input[type="search"], input[type="text"], input[placeholder*="Search" i]');
    if (searchInput) {
      await changeAndSettle(searchInput, 'Col');
    }

    assertHealthy('Network tabs & search');
  });

  it('clicks Messaging filter chips and searches without querying missing messages table', async () => {
    const { container } = await mountAt('/messaging');

    for (const label of [/^Focused$/i, /^Connections$/i, /^Jobs$/i, /^Unread$/i]) {
      const btn = screen.queryByRole('button', { name: label });
      if (btn) await clickAndSettle(btn, 3);
    }

    const searchInput = container.querySelector('input[type="search"], input[type="text"], input[placeholder*="Search" i]');
    if (searchInput) {
      await changeAndSettle(searchInput, 'mentor');
    }

    assertHealthy('MessagingWorkspace chips & search');
  });
});

describe('JobBoard & FinancialGuidance interactions', () => {
  it('interacts with JobBoard details and Help me stand out cleanly', async () => {
    await mountAt('/jobs');

    const detailsBtn = screen.queryAllByRole('button', { name: /View Details/i })[0];
    if (detailsBtn) await clickAndSettle(detailsBtn, 4);

    const standOutBtn = screen.queryAllByRole('button', { name: /Help me stand out/i })[0];
    if (standOutBtn) await clickAndSettle(standOutBtn, 4);

    assertHealthy('JobBoard interactions');
  });

  it('switches FinancialGuidance topic spotlights cleanly', async () => {
    await mountAt('/financial-guidance?topic=loans');

    const startupBtn = screen.queryAllByRole('button', { name: /Start-up Funding/i })[0];
    if (startupBtn) await clickAndSettle(startupBtn, 4);

    const pensionBtn = screen.queryAllByRole('button', { name: /Pension Guidance/i })[0];
    if (pensionBtn) await clickAndSettle(pensionBtn, 4);

    assertHealthy('FinancialGuidance spotlight switcher');
  });
});

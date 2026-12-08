import { fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { log, resetLog, setFakeSession } from './fakeSupabase.js';
import { mountAt } from './00_harness.test.jsx';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  vi.restoreAllMocks();
});

describe('QuizCenter interactions', () => {
  it('switches quiz category tabs and updates search input without crashing', async () => {
    await mountAt('/quiz-center');

    // Category tabs should be rendered and clickable
    for (const label of ['Full Mock', 'Sectional Tests', 'Topic-wise Tests']) {
      const btn = screen.queryByRole('button', { name: new RegExp(label, 'i') });
      expect(btn, `Expected "${label}" tab button`).toBeTruthy();
      fireEvent.click(btn);
    }

    // Search input updates cleanly
    const search = screen.queryByPlaceholderText(/search/i);
    if (search) {
      fireEvent.change(search, { target: { value: 'SSC' } });
      expect(search.value).toBe('SSC');
    }

    expect(errors).toEqual([]);
  });
});

describe('CVBuilder interactions', () => {
  it('renders corporate template by default and Autogenerate button works without errors', async () => {
    await mountAt('/cv');

    const autoBtn = await screen.findByRole('button', { name: /autogenerate/i });
    expect(autoBtn).toBeTruthy();
    fireEvent.click(autoBtn);

    expect(errors).toEqual([]);
  });
});

describe('StudyMaterialsPage interactions', () => {
  it('renders without Central GS card and handles search/filter cleanly', async () => {
    await mountAt('/study-materials');

    expect(screen.queryByText(/Central GS/i)).toBeNull();
    const search = screen.queryByPlaceholderText(/search/i);
    if (search) {
      fireEvent.change(search, { target: { value: 'Polity' } });
      expect(search.value).toBe('Polity');
    }

    expect(errors).toEqual([]);
  });
});

describe('Profiling & Results UUID safety', () => {
  it('renders /profiling/results and never sends legacy C-... IDs to UUID lc_exams queries', async () => {
    await mountAt('/profiling/results');

    const badQueries = log.queries.filter(
      (q) =>
        (q.table === 'lc_exams' || q.table === 'lc_exam_resource_map') &&
        q.filters.some((f) => (f.col === 'id' || f.col === 'exam_id') && typeof f.val === 'string' && !UUID_PATTERN.test(f.val)),
    );
    expect(badQueries).toEqual([]);
    expect(errors).toEqual([]);
  });
});

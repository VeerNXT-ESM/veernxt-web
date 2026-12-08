import React from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import App from '../../src/App.jsx';
import { log, fakeSupabase, UUID_RE } from './fakeSupabase.js';

export async function mountAt(path) {
  window.history.pushState({}, '', path);
  let utils;
  await act(async () => {
    utils = render(<App />);
  });
  // let effects / fetches / redirects settle
  for (let i = 0; i < 6; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  }
  return utils;
}

describe('Harness self-check (proves the fake DB would have caught the 400 bug)', () => {
  it('flags a legacy C-xxxx id sent to a uuid column', async () => {
    const res = await fakeSupabase.from('lc_exams').select('id').eq('id', 'C-12b48ae1eb').maybeSingle();
    expect(res.error?.code).toBe('22P02');
    expect(log.violations.join()).toContain('lc_exams.id');
  });

  it('accepts a real uuid', async () => {
    const res = await fakeSupabase.from('lc_exams').select('id').eq('id', '8d2f0a3e-5b1c-4c8e-9a47-3f1d2b6a7c90').maybeSingle();
    expect(res.error).toBeNull();
    expect(UUID_RE.test('8d2f0a3e-5b1c-4c8e-9a47-3f1d2b6a7c90')).toBe(true);
  });

  it('flags a query to a table that does not exist', async () => {
    await fakeSupabase.from('messages').select('id', { count: 'exact', head: true });
    expect(log.violations.join()).toContain('non-existent table "messages"');
  });
});

describe('App mounts', () => {
  it('renders the logged-in dashboard without crashing', async () => {
    const { container } = await mountAt('/dashboard');
    expect(container.textContent.length).toBeGreaterThan(50);
    expect(log.violations).toEqual([]);
  });
});

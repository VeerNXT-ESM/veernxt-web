import { fireEvent, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetLog, setFakeSession } from './fakeSupabase.js';
import { mountAt } from './00_harness.test.jsx';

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

describe('Network page interactions', () => {
  it('switches between Peers, Mentors, and Recruiters tabs cleanly', async () => {
    await mountAt('/network?tab=veterans');

    for (const label of [/peers|veterans/i, /mentor/i, /recruiter/i]) {
      const tabs = screen.queryAllByRole('button', { name: label });
      if (tabs.length > 0) fireEvent.click(tabs[0]);
    }

    expect(errors).toEqual([]);
  });
});

describe('MessagingWorkspace interactions', () => {
  it('switches Focused/Connections/Jobs/Unread tabs and filters conversations', async () => {
    await mountAt('/messaging');

    for (const tabName of ['Focused', 'Connections', 'Jobs', 'Unread']) {
      const btn = screen.queryByRole('button', { name: new RegExp(`^${tabName}$`, 'i') });
      expect(btn, `Expected Messaging tab "${tabName}"`).toBeTruthy();
      fireEvent.click(btn);
    }

    const search = screen.queryByPlaceholderText(/search/i);
    if (search) {
      fireEvent.change(search, { target: { value: 'mentor' } });
      expect(search.value).toBe('mentor');
    }

    expect(errors).toEqual([]);
  });
});

describe('FinancialGuidance topic switching', () => {
  it('renders Education Loans, Start-up Funding, and Pension Guidance spotlights and switches on click', async () => {
    await mountAt('/financial-guidance?topic=loans');
    expect(screen.getByText(/Education Loans & Upskilling Support/i)).toBeTruthy();

    const startupBtn = screen.getByRole('button', { name: /Start-up Funding/i });
    fireEvent.click(startupBtn);
    expect(screen.getByText(/Start-up Funding & Veteran Entrepreneurship/i)).toBeTruthy();

    const pensionBtn = screen.getByRole('button', { name: /Pension Guidance/i });
    fireEvent.click(pensionBtn);
    expect(screen.getByText(/Defence Pension & SPARSH Guidance/i)).toBeTruthy();

    expect(errors).toEqual([]);
  });
});

describe('JobBoard & AuthGuard edge cases', () => {
  it('renders /jobs and handles search input without crashing', async () => {
    await mountAt('/jobs');

    const search = screen.queryByPlaceholderText(/search/i);
    if (search) {
      fireEvent.change(search, { target: { value: 'Security' } });
      expect(search.value).toBe('Security');
    }

    expect(errors).toEqual([]);
  });

  it('redirects unauthenticated visitor on /dashboard to /login', async () => {
    setFakeSession(false);
    await mountAt('/dashboard');
    expect(window.location.pathname).toBe('/login');
    expect(errors).toEqual([]);
  });

  it('opens AccountMenu from Header avatar and signs out cleanly', async () => {
    await mountAt('/dashboard');
    const avatarTrigger = document.querySelector('.account-menu-trigger, .profile-trigger, button[aria-label*="account" i], button[aria-label*="profile" i]');
    if (avatarTrigger) {
      fireEvent.click(avatarTrigger);
      const signOutBtn = screen.queryByRole('button', { name: /sign out|logout/i });
      if (signOutBtn) fireEvent.click(signOutBtn);
    }
    expect(errors).toEqual([]);
  });
});

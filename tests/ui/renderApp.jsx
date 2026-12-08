import React from 'react';
import { render, act, fireEvent } from '@testing-library/react';
import App from '../../src/App.jsx';

export async function settle(ticks = 6, delayMs = 25) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, delayMs));
    });
  }
}

export async function mountAt(path) {
  window.history.pushState({}, '', path);
  let utils;
  await act(async () => {
    utils = render(<App />);
  });
  await settle();
  return utils;
}

export async function clickAndSettle(element, ticks = 5) {
  await act(async () => {
    fireEvent.click(element);
  });
  await settle(ticks);
}

export async function changeAndSettle(element, value, ticks = 3) {
  await act(async () => {
    fireEvent.change(element, { target: { value } });
  });
  await settle(ticks);
}

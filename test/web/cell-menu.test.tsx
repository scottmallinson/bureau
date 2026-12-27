// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CellMenu } from '../../src/web/components/CellMenu.js';

// The desktop bridge is read from the window when the module loads, so tests
// swap it through this holder instead of re-importing the module.
const bridge: { current: unknown } = { current: undefined };
vi.mock('../../src/web/desktop.js', () => ({
  get desktop() {
    return bridge.current;
  },
}));

const at = new Date('2027-01-05T09:30:00.000Z');

function fakeDesktop(installed: boolean) {
  return {
    platform: 'darwin',
    updates: {
      state: vi.fn(),
      check: vi.fn(),
      install: vi.fn(),
      onChange: vi.fn(() => () => undefined),
    },
    openDispatch: vi.fn(async () => undefined),
    dispatchInstalled: vi.fn(async () => installed),
  };
}

afterEach(() => {
  cleanup();
  bridge.current = undefined;
});

describe('CellMenu in a browser', () => {
  it('offers the compose action and says where to get Dispatch', () => {
    render(<CellMenu at={at} />);

    const action = screen.getByRole('link', { name: 'New post in Dispatch' });
    expect(action.getAttribute('href')).toBe(
      `dispatch://compose?at=${encodeURIComponent(at.toISOString())}`,
    );
    expect(screen.getByRole('link', { name: 'Get Dispatch' })).toBeTruthy();
    expect(screen.getByText(/Nothing opened\? Dispatch may not be installed\./)).toBeTruthy();
  });
});

describe('CellMenu in the desktop app', () => {
  it('shows only the action once Dispatch is found', async () => {
    bridge.current = fakeDesktop(true);
    render(<CellMenu at={at} />);

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'New post in Dispatch' })).toBeTruthy(),
    );
    expect(screen.queryByRole('link', { name: 'Get Dispatch' })).toBeNull();
  });

  it('shows only the download link when Dispatch is not installed', async () => {
    bridge.current = fakeDesktop(false);
    render(<CellMenu at={at} />);

    await waitFor(() => expect(screen.getByRole('link', { name: 'Get Dispatch' })).toBeTruthy());
    expect(screen.queryByRole('link', { name: 'New post in Dispatch' })).toBeNull();
    expect(screen.getByText('Dispatch is not installed.')).toBeTruthy();
  });

  it('opens the compose link through the main process instead of the page', async () => {
    const desktopBridge = fakeDesktop(true);
    bridge.current = desktopBridge;
    render(<CellMenu at={at} />);

    const action = await screen.findByRole('link', { name: 'New post in Dispatch' });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    action.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(desktopBridge.openDispatch).toHaveBeenCalledWith(action.getAttribute('href'));
  });
});

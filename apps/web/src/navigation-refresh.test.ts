// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Membership } from '@quartermaster/contracts';
import { EstateNavigation, useNavigation } from './navigation';
import { confirmAction } from './ConfirmDialog';

vi.mock('./ConfirmDialog', () => ({ confirmAction: vi.fn() }));

const reader: Membership = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  name: 'Synthetic estate',
  synthetic: true,
  capabilities: ['assets:read'],
};
const writer: Membership = {
  ...reader,
  capabilities: ['assets:read', 'assets:write'],
};
let root: Root;
let container: HTMLDivElement;
let navigation: ReturnType<typeof useNavigation>;

function Probe({ dirty }: { dirty: boolean }) {
  navigation = useNavigation();
  return createElement(
    'div',
    { 'data-dirty': dirty ? 'true' : undefined },
    navigation.route.section,
  );
}

async function render(membership: Membership, dirty = false) {
  await act(async () => {
    root.render(
      createElement(EstateNavigation, {
        membership,
        children: createElement(Probe, { dirty }),
      }),
    );
  });
}

beforeEach(() => {
  // jsdom provides in-memory location/history; no server or browser is used.
  window.history.replaceState(null, '', '/#assets');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.mocked(confirmAction).mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('membership refresh in mounted estate navigation', () => {
  it('removes Capture immediately when the same member loses write access', async () => {
    await render(writer);
    await act(async () => {
      await navigation.go('#capture');
    });
    expect(container.textContent).toBe('Capture');

    await render(reader);
    expect(container.textContent).toBe('Assets');
    expect(window.location.hash).toBe('#assets?workspace=' + reader.tenantId);
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('rechecks access when confirmation resolves after a role refresh', async () => {
    let confirm!: (accepted: boolean) => void;
    vi.mocked(confirmAction).mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          confirm = resolve;
        }),
    );
    await render(writer, true);
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = navigation.go('#capture');
    });
    expect(confirmAction).toHaveBeenCalledOnce();
    expect(container.textContent).toBe('Assets');

    await render(reader, true);
    await act(async () => {
      confirm(true);
      await pending;
    });
    expect(container.textContent).toBe('Assets');
    expect(window.location.hash).toBe('#assets?workspace=' + reader.tenantId);
    expect(confirmAction).toHaveBeenCalledOnce();
  });

  it('uses newly granted write access in the existing Back handler', async () => {
    await render(reader);
    await render(writer);
    await act(async () => {
      await navigation.go('#capture');
    });
    await act(async () => {
      await navigation.go('#maintenance');
    });
    expect(container.textContent).toBe('Maintenance');

    await act(async () => {
      const popped = new Promise<void>((resolve) => {
        window.addEventListener('popstate', () => resolve(), { once: true });
      });
      window.history.back();
      await popped;
    });
    expect(container.textContent).toBe('Capture');
    expect(window.location.hash).toBe('#capture?workspace=' + writer.tenantId);
  });
});

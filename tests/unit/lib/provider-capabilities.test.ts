import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getProviderCapability,
  registerProvider,
  unregisterProvider,
} from '@/lib/providers/registry';
import type { IAgentProvider } from '@/lib/providers/types';

const providerId = 'test-capability-provider';

const provider = {
  id: providerId,
  displayName: 'Test Provider',
  panelType: 'terminal',
  matchesProcess: vi.fn(() => false),
  isValidSessionId: (id: unknown): id is string => typeof id === 'string',
  detectActiveSession: vi.fn(async () => ({
    status: 'not-running' as const,
    sessionId: null,
    jsonlPath: null,
    pid: null,
    startedAt: null,
    cwd: null,
  })),
  isAgentRunning: vi.fn(async () => false),
  watchSessions: vi.fn(() => ({ stop: vi.fn() })),
} as unknown as IAgentProvider;

afterEach(() => {
  unregisterProvider(providerId);
});

describe('provider capability registry', () => {
  it('returns a small session detection interface without requiring launch methods', async () => {
    registerProvider(provider);

    const detection = getProviderCapability(providerId, 'sessionDetection');
    expect(await detection.detectActiveSession(10)).toMatchObject({ status: 'not-running' });
    expect(detection.isAgentRunning).toBe(provider.isAgentRunning);
  });

  it('reports a stable error when the requested capability is absent', () => {
    registerProvider(provider);

    expect(() => getProviderCapability(providerId, 'sessionLaunch')).toThrow(
      'PROVIDER_CAPABILITY_MISSING · test-capability-provider · sessionLaunch',
    );
  });

  it('reports a stable error when the provider is absent', () => {
    expect(() => getProviderCapability('missing-provider', 'sessionDetection')).toThrow(
      'PROVIDER_CAPABILITY_MISSING · missing-provider · sessionDetection',
    );
  });
});

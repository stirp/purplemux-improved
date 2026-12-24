import { getProviderCapability, listProviders } from '@/lib/providers/registry';
import type { IAgentProvider } from '@/lib/providers/types';
import type { ISessionInfo } from '@/types/timeline';

export interface IProviderSessionScan {
  provider: IAgentProvider | null;
  info: ISessionInfo;
}

const NOT_RUNNING: ISessionInfo = {
  status: 'not-running',
  sessionId: null,
  jsonlPath: null,
  pid: null,
  startedAt: null,
  cwd: null,
};

const NOT_INSTALLED: ISessionInfo = {
  status: 'not-installed',
  sessionId: null,
  jsonlPath: null,
  pid: null,
  startedAt: null,
  cwd: null,
};

export const detectAnyActiveSession = async (
  panePid: number,
  childPids?: number[],
): Promise<IProviderSessionScan> => {
  const providers = listProviders();
  let allNotInstalled = providers.length > 0;

  for (const provider of providers) {
    const detection = getProviderCapability(provider.id, 'sessionDetection');
    const info = await detection.detectActiveSession(panePid, childPids);
    if (info.status === 'running') return { provider, info };
    if (info.status !== 'not-installed') allNotInstalled = false;
  }

  return { provider: null, info: allNotInstalled ? NOT_INSTALLED : NOT_RUNNING };
};

export const isAnyAgentRunning = async (
  panePid: number,
  childPids?: number[],
): Promise<boolean> => {
  for (const provider of listProviders()) {
    const detection = getProviderCapability(provider.id, 'sessionDetection');
    if (await detection.isAgentRunning(panePid, childPids)) return true;
  }
  return false;
};

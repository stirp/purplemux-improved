import type { IAgentProvider } from '@/lib/providers/types';
import { RpcError } from '@/lib/plugins/rpc';
import type { IAgentProviderCapabilities } from '@/lib/providers/types';

const g = globalThis as unknown as { __ptAgentProviders?: Map<string, IAgentProvider> };
if (!g.__ptAgentProviders) g.__ptAgentProviders = new Map();
const providers = g.__ptAgentProviders;

export const registerProvider = (provider: IAgentProvider): void => {
  providers.set(provider.id, provider);
};

export const unregisterProvider = (id: string): boolean => providers.delete(id);

export const getProvider = (id: string): IAgentProvider | null => providers.get(id) ?? null;

const capabilityMethods = {
  identity: ['matchesProcess', 'isValidSessionId'],
  sessionDetection: ['detectActiveSession', 'isAgentRunning', 'watchSessions'],
  sessionLaunch: ['buildResumeCommand', 'buildLaunchCommand'],
  sessionPersistence: [
    'readSessionId', 'writeSessionId', 'readJsonlPath', 'writeJsonlPath',
    'readSummary', 'writeSummary', 'sessionIdFromJsonlPath',
  ],
  runtimeInspection: ['parsePaneTitle', 'readRuntimeSnapshot', 'readSessionHistoryStats', 'preflight'],
  workspaceIntegration: [],
} as const satisfies Record<keyof IAgentProviderCapabilities, readonly string[]>;

const isCapabilityAvailable = (
  provider: IAgentProvider,
  capability: keyof IAgentProviderCapabilities,
): boolean => capabilityMethods[capability].every((key) => typeof provider[key] === 'function');

export const getProviderCapability = <C extends keyof IAgentProviderCapabilities>(
  id: string,
  capability: C,
): IAgentProviderCapabilities[C] => {
  const provider = getProvider(id);
  if (!provider || !isCapabilityAvailable(provider, capability)) {
    throw new RpcError('PROVIDER_CAPABILITY_MISSING', `${id} · ${capability}`);
  }
  return provider as IAgentProviderCapabilities[C];
};

export const getProviderByPanelType = (panelType: string | undefined): IAgentProvider | null => {
  if (!panelType) return null;
  for (const provider of providers.values()) {
    if (provider.panelType === panelType) return provider;
  }
  return null;
};

export const getProviderByProcessName = (
  commandName: string,
  args?: string[],
): IAgentProvider | null => {
  for (const provider of providers.values()) {
    if (provider.matchesProcess(commandName, args)) return provider;
  }
  return null;
};

export const listProviders = (): IAgentProvider[] => Array.from(providers.values());

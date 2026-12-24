import { claudeProvider } from '@/lib/providers/claude';
import { codexProvider } from '@/lib/providers/codex';
import { registerProvider } from '@/lib/providers/registry';

registerProvider(claudeProvider);
registerProvider(codexProvider);

export {
  detectAnyActiveSession,
  isAnyAgentRunning,
} from '@/lib/providers/session-scan';
export type {
  IProviderSessionScan,
} from '@/lib/providers/session-scan';

export {
  getProvider,
  getProviderByPanelType,
  getProviderByProcessName,
  getProviderCapability,
  listProviders,
  registerProvider,
  unregisterProvider,
} from '@/lib/providers/registry';
export type {
  IAgentProviderCapabilities,
  IAgentProvider,
  IAgentLaunchCommandOptions,
  IAgentResumeCommandOptions,
  IAgentSessionWatchOptions,
  IAgentProviderIdentity,
  IAgentSessionDetection,
  IAgentSessionLaunch,
  IAgentSessionPersistence,
  IAgentRuntimeInspection,
  IAgentWorkspaceIntegration,
} from '@/lib/providers/types';

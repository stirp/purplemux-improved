import { getTabAgentProviderId } from '@/lib/tab-agent-identity';
import { getPluginHost } from '@/lib/plugins/rpc-server';
import fs from 'fs/promises';
import type { TAppUpdateTarget } from '@/types/app-update';
import { isStableVersion } from '@/lib/app-update-version';
import { DEFAULT_IDLE_TAB_POLICY, idleTabPolicySchema, type TIdleTabPolicy } from '@/lib/idle-tab-policy';
import { isTaskRunning } from '@/lib/scheduled-tasks';
import { MAX_TERMINAL_COMMANDS, type ITerminalCommand } from '@/lib/terminal-custom-commands';
import { normalizeTerminalKeys, terminalKeysSchema, type ITerminalKeySetting } from '@/lib/terminal-keys';
import { applySessionTagUpdate, forgetSessionTags, type TSessionTagUpdate } from '@/lib/session-tags';
import type { ISessionWorkflow, TWorkStatus } from '@/lib/session-workflow';
import { collectWorkSessions, reconcileSessionWorkflow, sessionWorkKey, type IWorkflowTab } from '@/lib/session-workflow';
import type { ISessionHistoryEntry, TSessionHistoryProvider } from '@/types/session-history';
import { readHiddenSessions } from '@/lib/hidden-sessions';
import path from 'path';
import os from 'os';
import { nanoid } from 'nanoid';
import { listSessions, killSession, getAllPanesInfo } from '@/lib/tmux';
import { createLogger } from '@/lib/logger';
import { broadcastSync } from '@/lib/sync-server';
import {
  readLayoutFile,
  writeLayoutFile,
  resolveLayoutDir,
  resolveLayoutFile,
  removeLayoutFile,
  crossCheckLayout,
  collectAllTabs,
  createDefaultLayout,
} from '@/lib/layout-store';
import type { ICreateLayoutOptions } from '@/lib/layout-store';
import { listProviders } from '@/lib/providers/registry';
import { getVisuallyOrderedWorkspaces } from '@/lib/workspace-order';
import type { IWorkspace, IWorkspaceGroup, IWorkspacesData, ILayoutData } from '@/types/terminal';
import { mergeWorkbench, readStoredWorkbench, validateViewLayout, type TUpdate } from '@/lib/plugins/workbench';
import { readExtensions, type TExtensions } from '@/lib/plugins/extensions';
import { protectWorkspace, retainUnavailable, withTerminalLock } from '@/lib/plugins/terminal-resources';
import { extensionRuntime } from '@/lib/plugins/extension-runtime';
import { RpcError } from '@/lib/plugins/rpc';

const log = createLogger('workspace');

const WORKSPACE_PREFIX = 'Workspace ';

export const writeWorkspacePrompts = async (ws: IWorkspace): Promise<void> => {
  const tasks: Promise<void>[] = [];
  for (const provider of listProviders()) {
    const task = provider.writeWorkspacePrompt?.(ws);
    if (task) tasks.push(task);
  }
  await Promise.all(tasks);
};

export const writeAllWorkspacePrompts = async (workspaces: IWorkspace[]): Promise<void> => {
  await Promise.all(workspaces.map(writeWorkspacePrompts));
};

const nextWorkspaceName = (workspaces: IWorkspace[]): string => {
  let max = 0;
  for (const ws of workspaces) {
    if (ws.name.startsWith(WORKSPACE_PREFIX)) {
      const n = parseInt(ws.name.slice(WORKSPACE_PREFIX.length), 10);
      if (n > max) max = n;
    }
  }
  return `${WORKSPACE_PREFIX}${max + 1}`;
};

const BASE_DIR = path.join(os.homedir(), '.purplemux');
const WORKSPACES_FILE = path.join(BASE_DIR, 'workspaces.json');
const LEGACY_LAYOUT_FILE = path.join(BASE_DIR, 'layout.json');
const LEGACY_TABS_FILE = path.join(BASE_DIR, 'tabs.json');

const g = globalThis as unknown as {
  __purplemuxWorkspaceLock?: Promise<void>;
  __ptWorkspaceDeletionLock?: Promise<void>;
  __purplemuxWorkspacesContentCache?: string;
};
if (!g.__purplemuxWorkspaceLock) g.__purplemuxWorkspaceLock = Promise.resolve();

const withLock = async <T>(
  fn: () => Promise<T>,
  key: '__purplemuxWorkspaceLock' | '__ptWorkspaceDeletionLock' = '__purplemuxWorkspaceLock',
): Promise<T> => {
  let release: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  const prev = g[key];
  g[key] = next;
  await prev;
  try {
    return await fn();
  } finally {
    release!();
  }
};

const emptyState = (): IWorkspacesData => ({
  workspaces: [],
  groups: [],
  sidebarCollapsed: false,
  sidebarWidth: 240,
  updatedAt: new Date().toISOString(),
});

const ensureGroups = (data: IWorkspacesData): IWorkspaceGroup[] => {
  if (!data.groups) data.groups = [];
  return data.groups;
};

const normalizeWorkspaceOrder = (data: IWorkspacesData): void => {
  const groups = ensureGroups(data);
  data.workspaces = getVisuallyOrderedWorkspaces(data.workspaces, groups);
};

const readWorkspacesFile = async (strict = false): Promise<IWorkspacesData | null> => {
  let raw: string;
  try {
    raw = await fs.readFile(WORKSPACES_FILE, 'utf-8');
  } catch (error) {
    if (strict && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return null;
  }

  try {
    const data = JSON.parse(raw) as IWorkspacesData;
    for (const ws of data.workspaces) {
      const legacy = ws as unknown as { directory?: string; order?: number };
      if (!ws.directories && legacy.directory) {
        ws.directories = [legacy.directory];
        delete legacy.directory;
      }
      delete legacy.order;
    }
    if (!Array.isArray(data.groups)) data.groups = [];
    for (const g of data.groups) {
      delete (g as unknown as { order?: number }).order;
    }
    const validGroupIds = new Set(data.groups.map((g) => g.id));
    for (const ws of data.workspaces) {
      if (ws.groupId && !validGroupIds.has(ws.groupId)) {
        ws.groupId = null;
      }
    }
    return data;
  } catch (error) {
    if (strict) throw error;
    log.warn('Failed to parse workspaces.json, starting empty');
    try {
      await fs.copyFile(WORKSPACES_FILE, WORKSPACES_FILE.replace(/\.json$/, '.json.bak'));
    } catch {}
    return null;
  }
};

const cleanOrphanScheduledTasks = (data: IWorkspacesData): void => {
  if (!data.scheduledTasks) return;
  const workspaceIds = new Set(data.workspaces.map((workspace) => workspace.id));
  data.scheduledTasks = data.scheduledTasks.filter((task) => {
    if (workspaceIds.has(task.workspaceId)) return true;
    if (!isTaskRunning(task)) return false;
    // Retain the claim until execution finishes and its result is saved.
    task.enabled = false;
    task.nextRunAt = null;
    return true;
  });
};

const writeWorkspacesFile = async (data: IWorkspacesData, event: 'workspace' | 'workbench' | 'extensions' = 'workspace'): Promise<void> => {
  cleanOrphanScheduledTasks(data);
  normalizeWorkspaceOrder(data);
  const { workspaces, groups, activeWorkspaceId, sidebarCollapsed, sidebarWidth, sessionWorkflow, terminalCommands, terminalKeys, idleTabPolicy, scheduledTasks, skippedAppVersions } = data;
  const contentKey = JSON.stringify({ workspaces, groups: groups ?? [], activeWorkspaceId, sidebarCollapsed, sidebarWidth, sessionWorkflow, terminalCommands, terminalKeys, idleTabPolicy, scheduledTasks, skippedAppVersions, workbench: data.workbench, extensions: data.extensions });

  if (event === 'workspace' && g.__purplemuxWorkspacesContentCache === contentKey) return;

  data.updatedAt = new Date().toISOString();
  const tmpFile = WORKSPACES_FILE + '.tmp';
  try {
    await fs.writeFile(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(tmpFile, WORKSPACES_FILE);
  } catch (err) {
    await fs.unlink(tmpFile).catch(() => {});
    throw err;
  }

  g.__purplemuxWorkspacesContentCache = contentKey;
  broadcastSync({ type: event });
};

export const withExtensions = <T>(fn: (state: TExtensions, workspaces: IWorkspace[]) => T, journal = false) => withLock(async () => {
  const data = await readWorkspacesFile(true);
  if (!data) throw new RpcError('UNAVAILABLE');
  const state = readExtensions(data.extensions);
  const before = state.revision;
  const result = fn(state, data.workspaces);
  if (state.revision !== before) {
    if (journal) {
      data.extensions = state;
      await writeWorkspacesFile(data, 'extensions');
      return result;
    }
    const previous = readExtensions(data.extensions);
    if (state.stops?.length) {
      for (const op of state.stops) {
        for (const id of new Set([op.id, ...op.targets.map((t) => t.id)])) {
          if (JSON.stringify(previous.plugins[id]) !== JSON.stringify(state.plugins[id])) throw new RpcError('CONFLICT');
        }
      }
    }
    if (!state.safeMode && extensionRuntime.snapshot(state).frozen.some(({ id }) =>
      JSON.stringify(previous.plugins[id]) !== JSON.stringify(state.plugins[id]))) throw new RpcError('CONFLICT');
    // Finish a previous interrupted cleanup before a plugin can be re-enabled.
    if (!state.safeMode) await retainUnavailable(previous);
    data.extensions = state;
    const commit = async () => {
      await writeWorkspacesFile(data, 'extensions');
      void extensionRuntime.reconcile(state);
    };
    if (state.safeMode) await commit();
    else await extensionRuntime.jobs.protect((id, ws) => extensionRuntime.affected(state, id, ws), commit);
    await retainUnavailable(state).catch(() => log.warn('Pending terminal binding reconciliation'));
  }
  return result;
});

export const updateExtensions = (fn: (state: TExtensions, workspaces: IWorkspace[]) => TExtensions) =>
  withTerminalLock(() => withExtensions(fn));

export const getWorkbench = async () =>
  readStoredWorkbench((await readWorkspacesFile(true))?.workbench);

export const updateWorkbench = (update: TUpdate) => withLock(async () => {
  const data = await readWorkspacesFile(true);
  if (!data) throw new RpcError('UNAVAILABLE');
  if (update.scope.startsWith('workspace:') && !data.workspaces.some((ws) => update.scope === `workspace:${ws.id}`)) {
    throw new RpcError('NOT_FOUND');
  }
  if (update.patch?.views || update.patch?.viewOrder || update.patch?.slots ||
    update.patch?.primary !== undefined || update.patch?.renderers) {
    validateViewLayout(readExtensions(data.extensions), update);
  }
  data.workbench = mergeWorkbench(readStoredWorkbench(data.workbench), update);
  await writeWorkspacesFile(data, 'workbench');
  return data.workbench;
});

const migrateFromPhase4 = async (): Promise<IWorkspacesData | null> => {
  const legacyLayout = await readLayoutFile(LEGACY_LAYOUT_FILE);
  if (!legacyLayout) return null;

  const wsId = 'ws-default';
  await fs.mkdir(resolveLayoutDir(wsId), { recursive: true });
  await writeLayoutFile(legacyLayout, resolveLayoutFile(wsId));

  const data: IWorkspacesData = {
    workspaces: [{
      id: wsId,
      name: 'default',
      directories: [os.homedir()],
    }],
    sidebarCollapsed: false,
    sidebarWidth: 240,
    updatedAt: legacyLayout.updatedAt || new Date().toISOString(),
  };

  await writeWorkspacesFile(data);
  log.info(`Phase 4 layout.json → Workspace 'default' migration complete`);
  return data;
};

const migrateFromTabs = async (): Promise<IWorkspacesData | null> => {
  try {
    const raw = await fs.readFile(LEGACY_TABS_FILE, 'utf-8');
    const data = JSON.parse(raw);
    if (!Array.isArray(data.tabs) || data.tabs.length === 0) return null;

    const paneId = `pane-${nanoid(6)}`;
    const legacyLayout: ILayoutData = {
      root: {
        type: 'pane',
        id: paneId,
        tabs: data.tabs,
        activeTabId: data.activeTabId ?? null,
      },
      activePaneId: paneId,
      updatedAt: new Date().toISOString(),
    };

    const tmpFile = LEGACY_LAYOUT_FILE + '.tmp';
    try {
      await fs.writeFile(tmpFile, JSON.stringify(legacyLayout, null, 2), { mode: 0o600 });
      await fs.rename(tmpFile, LEGACY_LAYOUT_FILE);
    } catch (err) {
      await fs.unlink(tmpFile).catch(() => {});
      throw err;
    }
    log.info('tabs.json → layout.json migration complete');

    return await migrateFromPhase4();
  } catch {
    return null;
  }
};

export const initWorkspaceStore = async (): Promise<void> => {
  await fs.mkdir(path.join(BASE_DIR, 'workspaces'), { recursive: true });

  let data = await readWorkspacesFile();

  if (!data) {
    const layoutExists = await fs.access(LEGACY_LAYOUT_FILE).then(() => true).catch(() => false);
    if (layoutExists) {
      data = await migrateFromPhase4();
    } else {
      const tabsExists = await fs.access(LEGACY_TABS_FILE).then(() => true).catch(() => false);
      if (tabsExists) {
        data = await migrateFromTabs();
      }
    }
  }

  if (!data) {
    const state = emptyState();
    await writeWorkspacesFile(state);
    data = state;
    log.info('Initial workspaces.json created');
  }

  if (data.workspaces.length === 0) {
    return;
  }

  const allTmuxSessions = await listSessions();

  for (const ws of data.workspaces) {
    const layoutFile = resolveLayoutFile(ws.id);
    let layout = await readLayoutFile(layoutFile);

    if (!layout) {
      log.warn(`Workspace '${ws.name}': layout.json corrupted, reset to default pane`);
      layout = await createDefaultLayout(ws.id, ws.directories[0]);
      await writeLayoutFile(layout, layoutFile);
      continue;
    }

    const wsTabs = collectAllTabs(layout.root);
    const wsSessionNames = wsTabs.map((t) => t.sessionName);

    const wsPrefix = `pt-${ws.id}-`;
    const relevantTmuxSessions = allTmuxSessions.filter(
      (s) => wsSessionNames.includes(s) || s.startsWith(wsPrefix),
    );

    try {
      const changed = await crossCheckLayout(layout, relevantTmuxSessions, ws.id, ws.directories[0]);
      if (changed) {
        await writeLayoutFile(layout, layoutFile);
      }
    } catch (err) {
      log.error(`Workspace '${ws.name}': tmux consistency check failed: ${err instanceof Error ? err.message : err}`);
    }

  }
};

export const getWorkspaces = async (options?: { strict?: boolean }): Promise<{
  sessionWorkflow?: ISessionWorkflow;
  workspaces: IWorkspace[];
  groups: IWorkspaceGroup[];
  activeWorkspaceId: string | null;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
}> => {
  const data = await readWorkspacesFile(options?.strict);
  if (!data) return { workspaces: [], groups: [], activeWorkspaceId: null, sidebarCollapsed: false, sidebarWidth: 220 };

  return {
    sessionWorkflow: data.sessionWorkflow,
    workspaces: data.workspaces,
    groups: data.groups ?? [],
    activeWorkspaceId: data.activeWorkspaceId ?? null,
    sidebarCollapsed: data.sidebarCollapsed,
    sidebarWidth: data.sidebarWidth,
  };
};

export const getActiveWorkspaceId = async (): Promise<string | null> => {
  const data = await readWorkspacesFile();
  if (data?.activeWorkspaceId && data.workspaces.some((w) => w.id === data.activeWorkspaceId)) {
    return data.activeWorkspaceId;
  }
  return data?.workspaces[0]?.id ?? null;
};

export const getTerminalCommands = async (): Promise<ITerminalCommand[]> =>
  (await readWorkspacesFile(true))?.terminalCommands ?? [];

export const getIdleTabPolicy = async (): Promise<TIdleTabPolicy> => {
  const value = (await readWorkspacesFile(true))?.idleTabPolicy;
  return value === undefined ? { ...DEFAULT_IDLE_TAB_POLICY } : idleTabPolicySchema.parse(value);
};

export const saveIdleTabPolicy = async (policy: TIdleTabPolicy): Promise<TIdleTabPolicy> => withLock(async () => {
  const parsed = idleTabPolicySchema.parse(policy);
  const data = (await readWorkspacesFile(true)) ?? emptyState();
  data.idleTabPolicy = parsed;
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeWorkspacesFile(data);
  return parsed;
});

export const retainReclaimedSession = async (
  tabId: string, tab: IWorkflowTab & { agentSessionId: string; workspaceDir: string; tabName: string },
): Promise<void> => withLock(async () => {
  const data = await readWorkspacesFile(true);
  const workspace = data?.workspaces.find((item) => item.id === tab.workspaceId);
  if (!data || !workspace) throw new Error('Workspace no longer exists');
  const key = sessionWorkKey(tab.agentProviderId ?? '', tab.agentSessionId, '');
  const current = data.sessionWorkflow ?? { statuses: {}, collapsed: {} };
  if (current.deleted?.includes(key) || (await readHiddenSessions()).has(key)) {
    throw new Error('Session is hidden or deleted; it cannot be retained for resume');
  }
  data.sessionWorkflow = reconcileSessionWorkflow(current, [], {
    [tabId]: { ...tab, workspaceName: workspace.name },
  });
  if (tab.tabName && !data.sessionWorkflow.titles?.[key]) {
    data.sessionWorkflow.titles ??= {};
    data.sessionWorkflow.titles[key] = tab.tabName;
  }
  await writeWorkspacesFile(data);
});

export const getSkippedAppVersion = async (target: TAppUpdateTarget): Promise<string | null> => {
  const version = (await readWorkspacesFile(true))?.skippedAppVersions?.[target];
  return isStableVersion(version) ? version : null;
};

export const saveSkippedAppVersion = async (target: TAppUpdateTarget, version: string): Promise<void> => withLock(async () => {
  if (!isStableVersion(version)) throw new Error('Invalid update version');
  const data = (await readWorkspacesFile(true)) ?? emptyState();
  data.skippedAppVersions = { ...data.skippedAppVersions, [target]: version };
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeWorkspacesFile(data);
});

export const getTerminalKeys = async (): Promise<ITerminalKeySetting[]> =>
  normalizeTerminalKeys((await readWorkspacesFile(true))?.terminalKeys);

export const updateTerminalKeys = async (keys: ITerminalKeySetting[]): Promise<ITerminalKeySetting[]> => withLock(async () => {
  const parsed = terminalKeysSchema.parse(keys);
  const data = (await readWorkspacesFile(true)) ?? emptyState();
  data.terminalKeys = parsed;
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeWorkspacesFile(data);
  return parsed;
});

export const updateTerminalCommand = async (update:
  | { action: 'create'; value: Omit<ITerminalCommand, 'id'> }
  | { action: 'edit'; id: string; value: Omit<ITerminalCommand, 'id'> }
  | { action: 'delete'; id: string }
  | { action: 'reorder'; ids: string[] }
): Promise<ITerminalCommand[]> => withLock(async () => {
  const data = (await readWorkspacesFile(true)) ?? emptyState();
  let commands = data.terminalCommands ?? [];
  if (update.action === 'create') {
    if (commands.length >= MAX_TERMINAL_COMMANDS) {
      throw Object.assign(new Error('Terminal command limit reached'), { status: 409 });
    }
    commands.push({ ...update.value, id: nanoid() });
  } else if (update.action === 'reorder') {
    const byId = new Map(commands.map((command) => [command.id, command]));
    if (update.ids.length !== commands.length || new Set(update.ids).size !== update.ids.length
      || update.ids.some((id) => !byId.has(id))) {
      throw Object.assign(new Error('Terminal commands changed'), { status: 409 });
    }
    commands = update.ids.map((id) => byId.get(id)!);
  } else {
    const index = commands.findIndex((command) => command.id === update.id);
    if (index === -1) throw Object.assign(new Error('Terminal command not found'), { status: 404 });
    if (update.action === 'delete') commands.splice(index, 1);
    else commands[index] = { ...commands[index], ...update.value, id: update.id };
  }
  data.terminalCommands = commands;
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeWorkspacesFile(data);
  return commands;
});

export const getWorkspaceById = async (wsId: string): Promise<IWorkspace | undefined> => {
  const data = await readWorkspacesFile();
  return data?.workspaces.find((w) => w.id === wsId);
};

export const saveAgentProcessTransfer = async (
  workspaceId: string,
  transfer: import('@/types/agent-process').IAgentProcessTransfer,
): Promise<void> => withLock(async () => {
  const data = await readWorkspacesFile(true);
  const workspace = data?.workspaces.find((item) => item.id === workspaceId);
  if (!data || !workspace) throw new Error('Workspace no longer exists');
  const entries = workspace.agentProcessTransfers ?? [];
  workspace.agentProcessTransfers = [...entries.filter((item) =>
    item.pid !== transfer.pid || item.startedAt !== transfer.startedAt), transfer];
  await writeWorkspacesFile(data);
});

export const readScheduledTasks = async () => (await readWorkspacesFile(true))?.scheduledTasks ?? [];

export const readWorkspaceScheduledTasks = async (workspaceId: string) => {
  const data = await readWorkspacesFile(true);
  if (!data?.workspaces.some((workspace) => workspace.id === workspaceId)) return null;
  return (data.scheduledTasks ?? []).filter((task) => task.workspaceId === workspaceId);
};

export const mutateScheduledTasks = async <T>(update: (
  tasks: NonNullable<IWorkspacesData['scheduledTasks']>, workspaces: IWorkspace[],
) => T | Promise<T>): Promise<T> => withLock(async () => {
  const data = await readWorkspacesFile(true);
  if (!data) throw new Error('Workspace storage unavailable');
  cleanOrphanScheduledTasks(data);
  const tasks = data.scheduledTasks ?? [];
  const result = await update(tasks, data.workspaces);
  data.scheduledTasks = tasks;
  await writeWorkspacesFile(data);
  return result;
});

export const createWorkspace = async (directory: string, name?: string, layoutOptions?: ICreateLayoutOptions,
  taskOptions?: Pick<IWorkspace, 'parentWorkspaceId' | 'worktree'>): Promise<IWorkspace> =>
  withLock(async () => {
    let stat;
    try {
      stat = await fs.stat(directory);
    } catch {
      throw new Error('Directory does not exist');
    }

    if (!stat.isDirectory()) {
      throw new Error('Please enter a directory path, not a file');
    }

    const data = (await readWorkspacesFile()) ?? emptyState();

    const wsId = `ws-${nanoid(6)}`;
    const parent = taskOptions?.parentWorkspaceId ? data.workspaces.find((ws) => ws.id === taskOptions.parentWorkspaceId) : undefined;
    if (taskOptions?.parentWorkspaceId && !parent) throw new Error('Parent workspace not found');
    const wsName = name?.trim() || nextWorkspaceName(data.workspaces);

    const layout = await createDefaultLayout(wsId, directory, {
      ...layoutOptions,
      empty: layoutOptions?.empty ?? !layoutOptions?.panelType,
    });
    await fs.mkdir(resolveLayoutDir(wsId), { recursive: true });
    await writeLayoutFile(layout, resolveLayoutFile(wsId));

    const workspace: IWorkspace = { id: wsId, name: wsName, directories: [directory], ...taskOptions,
      ...(parent ? { groupId: parent.groupId } : {}) };
    data.workspaces.push(workspace);
    await writeWorkspacesFile(data);
    await writeWorkspacePrompts(workspace);

    log.debug(`Created: ${wsId} (${wsName}, ${directory})`);
    return workspace;
  });

export const deleteWorkspace = async (workspaceId: string, deleteSessions = true): Promise<boolean> =>
  withTerminalLock(() => extensionRuntime.jobs.protect((_, ws) => ws === workspaceId, () => withLock(async () => {
    await protectWorkspace(workspaceId);
    const { collectWorkspaceSessions, deleteWorkspaceSessions } = await import('@/lib/workspace-sessions');
    const preparation = await withLock(async () => {
      const data = await readWorkspacesFile(true);
      if (!data?.workspaces.some((workspace) => workspace.id === workspaceId)) return null;
      if (data.extensions?.stops?.some((s) => s.targets.some((t) => t.workspaceId === workspaceId))) throw new RpcError('CONFLICT');
      const layout = await readLayoutFile(resolveLayoutFile(workspaceId));
      const tabs = layout ? collectAllTabs(layout.root) : [];
      const sessions = deleteSessions ? await collectWorkspaceSessions(workspaceId, tabs) : [];
      const panes = await getAllPanesInfo({ strict: true });
      const terminalNames = new Set([
        ...tabs.map((tab) => tab.sessionName),
        ...[...panes.keys()].filter((name) => name.startsWith(`pt-${workspaceId}-`)).map((name) => name.split(':')[0]),
      ]);
      for (const name of terminalNames) await killSession(name);
      const remaining = await getAllPanesInfo({ strict: true });
      if ([...remaining.keys()].some((name) => terminalNames.has(name.split(':')[0]) || name.startsWith(`pt-${workspaceId}-`))) {
        throw new Error('Workspace sessions are still running');
      }
      return { sessions, terminalNames };
    });
    if (!preparation) return false;

    // Session cleanup acquires the workspace lock when persisting deletion markers.
    if (deleteSessions) await deleteWorkspaceSessions(workspaceId, preparation.sessions);
    const deleted = await withLock(async () => {
      const data = await readWorkspacesFile(true);
      const idx = data?.workspaces.findIndex((workspace) => workspace.id === workspaceId) ?? -1;
      if (!data || idx === -1) return false;
      const ws = data.workspaces[idx];
      const remaining = await getAllPanesInfo({ strict: true });
      if ([...remaining.keys()].some((name) => preparation.terminalNames.has(name.split(':')[0]) || name.startsWith(`pt-${workspaceId}-`))) {
        throw new Error('Workspace sessions are still running');
      }
      const state = data.extensions && readExtensions(data.extensions);
      await removeLayoutFile(workspaceId);

      data.workspaces.splice(idx, 1);
      if (state) {
        for (const plugin of Object.values(state.plugins)) {
          delete plugin.overrides[workspaceId];
          for (const policies of Object.values(plugin.closePolicies ?? {})) delete policies[workspaceId];
          for (const policies of Object.values(plugin.previousClosePolicies ?? {})) delete policies[workspaceId];
        }
        state.revision++;
        data.extensions = state;
      }
      const saved = readStoredWorkbench(data.workbench);
      const removedPreferences = !!saved.scopes[`workspace:${workspaceId}`];
      if (removedPreferences) {
        delete saved.scopes[`workspace:${workspaceId}`];
        saved.revision++;
        data.workbench = saved;
      }
      if (data.activeWorkspaceId === workspaceId) data.activeWorkspaceId = data.workspaces[0]?.id;
      if (deleteSessions && data.sessionWorkflow?.sessions) {
        for (const [key, record] of Object.entries(data.sessionWorkflow.sessions)) {
          if (record.workspaceId !== workspaceId) continue;
          data.sessionWorkflow.deleted = [...new Set([...(data.sessionWorkflow.deleted ?? []), key])];
          delete data.sessionWorkflow.sessions[key];
          delete data.sessionWorkflow.statuses[key];
          delete data.sessionWorkflow.titles?.[key];
          forgetSessionTags(data.sessionWorkflow, key);
        }
      }
      for (const child of data.workspaces) {
        if (child.parentWorkspaceId === workspaceId) delete child.parentWorkspaceId;
      }

      await writeWorkspacesFile(data);
      if (data.extensions) {
        void extensionRuntime.reconcile(data.extensions, workspaceId);
        broadcastSync({ type: 'extensions' });
      }
      if (removedPreferences) broadcastSync({ type: 'workbench' });
      log.info(`Deleted: ${workspaceId} (${ws.name})`);
      return true;
    });
    if (deleted) await getPluginHost()?.deleteWorkspace(workspaceId);
    return deleted;
  }, '__ptWorkspaceDeletionLock')));

export const renameWorkspace = async (workspaceId: string, name: string): Promise<IWorkspace | null> =>
  withLock(async () => {
    const data = await readWorkspacesFile();
    if (!data) return null;

    const ws = data.workspaces.find((w) => w.id === workspaceId);
    if (!ws) return null;

    ws.name = name;
    await writeWorkspacesFile(data);
    await writeWorkspacePrompts(ws);

    log.debug(`Renamed: ${workspaceId} → "${name}"`);
    return { ...ws };
  });

export const updateActive = async (updates: {
  activeWorkspaceId?: string;
  sidebarCollapsed?: boolean;
  sidebarWidth?: number;
}): Promise<void> =>
  withLock(async () => {
    const data = (await readWorkspacesFile()) ?? emptyState();
    if (updates.activeWorkspaceId !== undefined) {
      const workspace = data.workspaces.find((item) => item.id === updates.activeWorkspaceId);
      if (workspace) {
        data.activeWorkspaceId = workspace.id;
        workspace.lastOpenedAt = new Date().toISOString();
      }
    }
    if (updates.sidebarCollapsed !== undefined) data.sidebarCollapsed = updates.sidebarCollapsed;
    if (updates.sidebarWidth !== undefined) data.sidebarWidth = updates.sidebarWidth;
    await writeWorkspacesFile(data);
  });

export const updateWorkspaceDirectories = async (workspaceId: string, directories: string[]): Promise<void> =>
  withLock(async () => {
    const data = await readWorkspacesFile();
    if (!data) return;
    const ws = data.workspaces.find((w) => w.id === workspaceId);
    if (!ws) return;
    const current = JSON.stringify(ws.directories);
    if (current === JSON.stringify(directories)) return;
    ws.directories = directories;
    await writeWorkspacesFile(data);
    await writeWorkspacePrompts(ws);
  });

export interface IReorderItem {
  id: string;
  groupId?: string | null;
}

export const reorderWorkspaces = async (items: IReorderItem[]): Promise<boolean> =>
  withLock(async () => {
    if (new Set(items.map((item) => item.id)).size !== items.length) return false;
    const data = (await readWorkspacesFile()) ?? emptyState();
    const byId = new Map(data.workspaces.map((w) => [w.id, w]));
    const validGroupIds = new Set((data.groups ?? []).map((g) => g.id));

    const reordered: IWorkspace[] = [];
    for (const item of items) {
      const ws = byId.get(item.id);
      if (!ws) return false;
      if (item.groupId !== undefined) {
        ws.groupId = item.groupId && validGroupIds.has(item.groupId) ? item.groupId : null;
      }
      reordered.push(ws);
    }

    if (reordered.length !== data.workspaces.length) return false;

    data.workspaces = reordered;
    await writeWorkspacesFile(data);
    return true;
  });

export const createGroup = async (name: string): Promise<IWorkspaceGroup> =>
  withLock(async () => {
    const data = (await readWorkspacesFile()) ?? emptyState();
    const groups = ensureGroups(data);
    const trimmed = name.trim() || `Group ${groups.length + 1}`;
    const group: IWorkspaceGroup = {
      id: `grp-${nanoid(6)}`,
      name: trimmed,
      collapsed: false,
    };
    groups.push(group);
    await writeWorkspacesFile(data);
    log.debug(`Group created: ${group.id} (${group.name})`);
    return group;
  });

export const renameGroup = async (groupId: string, name: string): Promise<IWorkspaceGroup | null> =>
  withLock(async () => {
    const data = await readWorkspacesFile();
    if (!data) return null;
    const group = (data.groups ?? []).find((g) => g.id === groupId);
    if (!group) return null;
    const trimmed = name.trim();
    if (!trimmed) return group;
    group.name = trimmed;
    await writeWorkspacesFile(data);
    return { ...group };
  });

export const setGroupCollapsed = async (groupId: string, collapsed: boolean): Promise<boolean> =>
  withLock(async () => {
    const data = await readWorkspacesFile();
    if (!data) return false;
    const group = (data.groups ?? []).find((g) => g.id === groupId);
    if (!group) return false;
    if (group.collapsed === collapsed) return true;
    group.collapsed = collapsed;
    await writeWorkspacesFile(data);
    return true;
  });

export const ungroupGroup = async (groupId: string): Promise<boolean> =>
  withLock(async () => {
    const data = await readWorkspacesFile();
    if (!data) return false;
    const groups = ensureGroups(data);
    const idx = groups.findIndex((g) => g.id === groupId);
    if (idx === -1) return false;
    for (const ws of data.workspaces) {
      if (ws.groupId === groupId) ws.groupId = null;
    }
    groups.splice(idx, 1);
    await writeWorkspacesFile(data);
    log.info(`Group ungrouped: ${groupId}`);
    return true;
  });

export const reorderGroups = async (groupIds: string[]): Promise<boolean> =>
  withLock(async () => {
    if (new Set(groupIds).size !== groupIds.length) return false;
    const data = await readWorkspacesFile();
    if (!data) return false;
    const groups = ensureGroups(data);
    const byId = new Map(groups.map((g) => [g.id, g]));
    const reordered: IWorkspaceGroup[] = [];
    for (const id of groupIds) {
      const g = byId.get(id);
      if (!g) return false;
      reordered.push(g);
    }
    if (reordered.length !== groups.length) return false;
    data.groups = reordered;
    await writeWorkspacesFile(data);
    return true;
  });

export const setWorkspaceGroup = async (workspaceId: string, groupId: string | null): Promise<boolean> =>
  withLock(async () => {
    const data = await readWorkspacesFile();
    if (!data) return false;
    const ws = data.workspaces.find((w) => w.id === workspaceId);
    if (!ws) return false;
    const validGroupIds = new Set((data.groups ?? []).map((g) => g.id));
    const nextGroupId = groupId && validGroupIds.has(groupId) ? groupId : null;
    if ((ws.groupId ?? null) === nextGroupId) return true;
    ws.groupId = nextGroupId;
    await writeWorkspacesFile(data);
    return true;
  });

export const validateDirectory = async (directory: string): Promise<{
  valid: boolean;
  error?: string;
  suggestedName?: string;
}> => {
  try {
    const stat = await fs.stat(directory);
    if (!stat.isDirectory()) {
      return { valid: false, error: 'Please enter a directory path, not a file' };
    }
  } catch {
    return { valid: false, error: 'Directory does not exist' };
  }

  return { valid: true, suggestedName: path.basename(directory) };
};

export const updateSessionWorkflow = async (update:
  | { key: string; status: TWorkStatus | null }
  | { key: string; title: string; tabId?: string }
  | { section: TWorkStatus; collapsed: boolean }
): Promise<ISessionWorkflow> => withLock(async () => {
  const data = (await readWorkspacesFile()) ?? emptyState();
  const workflow = data.sessionWorkflow ?? { statuses: {}, collapsed: {} };
  if ('title' in update) {
    workflow.titles ??= {};
    if (update.title.trim() && !workflow.deleted?.includes(update.key)) workflow.titles[update.key] = update.title.trim();
    else delete workflow.titles[update.key];
    if (update.tabId && !workflow.deleted?.includes(update.key)) {
      workflow.renamedTabs ??= {};
      workflow.renamedTabs[update.tabId] = true;
    }
  } else if ('key' in update) {
    if (update.status === null) delete workflow.statuses[update.key];
    else if (!workflow.deleted?.includes(update.key)) workflow.statuses[update.key] = update.status;
  } else workflow.collapsed[update.section] = update.collapsed;
  data.sessionWorkflow = workflow;
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeWorkspacesFile(data);
  return workflow;
});

const workflowTabDirectory = (tab: IWorkflowTab, workflow: ISessionWorkflow, workspace: IWorkspace): string | null => {
  const provider = getTabAgentProviderId(tab) ?? '';
  const saved = workflow.sessions?.[sessionWorkKey(provider, tab.agentSessionId, '')]?.navigation;
  return tab.workspaceDir ?? (saved?.workspaceId === workspace.id ? saved.workspaceDir : null) ?? workspace.directories[0] ?? null;
};

export const updateSessionTags = async (
  update: TSessionTagUpdate, getTabs: () => Record<string, IWorkflowTab> = () => ({}),
): Promise<ISessionWorkflow> => withLock(async () => {
  const data = (await readWorkspacesFile(true)) ?? emptyState();
  const current = data.sessionWorkflow ?? { statuses: {}, collapsed: {} };
  const hidden = await readHiddenSessions();
  if (hidden.size) current.deleted = [...new Set([...(current.deleted ?? []), ...hidden])];
  const workspaces = new Map(data.workspaces.map((workspace) => [workspace.id, workspace]));
  const tabs = Object.fromEntries(Object.entries(getTabs()).flatMap(([id, tab]) => {
    const workspace = workspaces.get(tab.workspaceId);
    return workspace ? [[id, { ...tab, workspaceName: workspace.name, workspaceDir: workflowTabDirectory(tab, current, workspace) }]] : [];
  }));
  const workflow = reconcileSessionWorkflow(current, [], tabs);
  if (update.action === 'assign' && !workflow.sessions?.[update.key]) {
    const session = collectWorkSessions([], tabs, workflow).find((item) => item.key === update.key);
    if (session) workflow.sessions![session.key] = {
      workspaceId: session.workspaceId, tabId: session.tabId, status: session.status,
      entry: session.entry, navigation: session.navigation,
    };
  }
  data.sessionWorkflow = applySessionTagUpdate(workflow, update);
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeWorkspacesFile(data);
  return data.sessionWorkflow;
});

export const synchronizeSessionWorkflow = async (
  entries: ISessionHistoryEntry[], tabs: Record<string, IWorkflowTab> = {},
): Promise<void> => withLock(async () => {
  const data = await readWorkspacesFile();
  if (!data) return;
  const current = data.sessionWorkflow ?? { statuses: {}, collapsed: {} };
  const previous = JSON.stringify(current);
  const hidden = await readHiddenSessions();
  if (hidden.size) current.deleted = [...new Set([...(current.deleted ?? []), ...hidden])];
  const workspaces = new Map(data.workspaces.map((workspace) => [workspace.id, workspace]));
  for (const [key, record] of Object.entries(current.sessions ?? {})) {
    const identity = /^(claude|codex):([a-zA-Z0-9_-]+)$/.exec(key);
    const workspace = workspaces.get(record.workspaceId);
    if (record.navigation || record.entry || !identity || !workspace) continue;
    record.navigation = {
      providerId: identity[1] as TSessionHistoryProvider, agentSessionId: identity[2],
      workspaceId: workspace.id, workspaceName: workspace.name, workspaceDir: workspace.directories[0] ?? null,
      tabId: record.tabId,
    };
  }
  const currentTabs = Object.fromEntries(Object.entries(tabs).flatMap(([tabId, tab]) => {
    const workspace = workspaces.get(tab.workspaceId);
    return workspace ? [[tabId, { ...tab, workspaceName: workspace.name,
      workspaceDir: workflowTabDirectory(tab, current, workspace) }]] : [];
  }));
  const next = reconcileSessionWorkflow(current, entries, currentTabs);
  if (previous === JSON.stringify(next)) return;
  data.sessionWorkflow = next;
  await writeWorkspacesFile(data);
});

export const removeSessionWorkflow = async (
  provider: TSessionHistoryProvider, sessionId: string | null, historyEntryId?: string,
): Promise<void> => withLock(async () => {
  const data = await readWorkspacesFile();
  if (!data) return;
  data.sessionWorkflow ??= { statuses: {}, collapsed: {} };
  const key = sessionWorkKey(provider, sessionId, `history:${historyEntryId}`);
  data.sessionWorkflow.deleted = [...new Set([...(data.sessionWorkflow.deleted ?? []), key])];
  delete data.sessionWorkflow.statuses[key];
  delete data.sessionWorkflow.titles?.[key];
  delete data.sessionWorkflow.sessions?.[key];
  forgetSessionTags(data.sessionWorkflow, key);
  await writeWorkspacesFile(data);
});

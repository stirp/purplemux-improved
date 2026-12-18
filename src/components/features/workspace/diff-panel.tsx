import { useState, useMemo, useCallback, useLayoutEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { RefreshCw, GitBranch, Columns2, Rows2, ArrowUp, ArrowDown, ArrowDownUp, Archive, X, Folder, GitPullRequest } from 'lucide-react';
import UnavailablePanel from '@/components/plugins/unavailable-panel';
import { useGitView } from '@/components/plugins/use-git-view';
import { useLayoutStore } from '@/hooks/use-layout';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { collectAllTabs } from '@/lib/layout-tree';
import { usesTerminal } from '@/lib/plugins/panels';
import { createGitClient } from '@/lib/plugins/rpc-client';
import { cn } from '@/lib/utils';
import Spinner from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { copyToClipboard } from '@/lib/clipboard';
import useIsMobile from '@/hooks/use-is-mobile';
import useDiffViewMode from '@/hooks/use-diff-view-mode';
import useConfigStore, { type TGitAskProvider } from '@/hooks/use-config-store';
import DiffHistoryView from '@/components/features/workspace/diff-history-view';
import DiffFileList from '@/components/features/workspace/diff-file-list';
import GitCommitDialog from '@/components/features/workspace/git-commit-dialog';
import type { IDiffSettings, TDiffTab } from '@/types/terminal';
import type { ICommitRepository } from '@/types/git-commit';

interface IDiffPanelProps {
  binding?: { workspaceId: string; tabId: string };
  onBusyChange?: (busy: boolean) => void;
  sessionName: string;
  onSendToAgent?: (text: string, provider: TGitAskProvider) => void;
  onClose?: () => void;
  settings?: IDiffSettings;
  onSettingsChange?: (patch: Partial<IDiffSettings>) => void;
}

interface ISyncStep {
  name: 'fetch' | 'pull' | 'push';
  ok: boolean;
  skipped: boolean;
  stdout: string;
  stderr: string;
}

type TSyncErrorKind = 'no-upstream' | 'auth' | 'diverged' | 'rejected' | 'local-changes' | 'timeout' | 'unknown';

const ERROR_TOAST_DURATION = 15_000;
const MAX_STDERR_LENGTH = 800;
const HOME_PATH_RE = /^\/Users\/[^/]+(?=\/|$)/;

const ERROR_MESSAGE_KEYS = {
  'no-upstream': 'syncErrorNoUpstream',
  auth: 'syncErrorAuth',
  diverged: 'syncErrorDiverged',
  rejected: 'syncErrorRejected',
  'local-changes': 'syncErrorLocalChanges',
  timeout: 'syncErrorTimeout',
  unknown: 'syncErrorGeneric',
} as const;

const AGENT_PROMPT_KEYS = {
  'no-upstream': 'agentPromptNoUpstream',
  auth: 'agentPromptAuth',
  diverged: 'agentPromptDiverged',
  rejected: 'agentPromptRejected',
  'local-changes': 'agentPromptLocalChanges',
  timeout: 'agentPromptTimeout',
  unknown: 'agentPromptGeneric',
} as const;

const shortenHomePath = (value: string) => value.replace(HOME_PATH_RE, '~');

const getPathBaseName = (value: string) => {
  const parts = value.split('/').filter(Boolean);
  return parts[parts.length - 1] || value;
};

const getCompactRepoPath = (value: string) => {
  const shortened = shortenHomePath(value);
  const parts = shortened.split('/').filter(Boolean);
  const hasHomePrefix = shortened.startsWith('~/');
  const hasRootPrefix = shortened.startsWith('/');

  if (parts.length <= 4) return shortened;

  const prefix = hasHomePrefix
    ? parts.slice(0, 2).join('/')
    : hasRootPrefix
      ? `/${parts[0]}`
      : parts[0];
  return `${prefix}/.../${parts.slice(-2).join('/')}`;
};

const GitLoading = () => (
  <div className="flex h-full items-center justify-center bg-card">
    <Spinner className="h-5 w-5 text-muted-foreground" />
  </div>
);

const DiffPanel = (props: IDiffPanelProps) => {
  const { sessionName } = props;
  const nodeId = useActiveNodeIdStable();
  const workspaceId = useLayoutStore((state) => props.binding?.workspaceId ?? state.workspaceId);
  const tabId = useLayoutStore(({ layout }) => props.binding?.tabId ?? (layout && collectAllTabs(layout.root)
    .find((tab) => tab.sessionName === sessionName && usesTerminal(tab.panelType))?.id));
  const client = useMemo(() => workspaceId && tabId ? createGitClient(workspaceId, nodeId, tabId, sessionName) : null,
    [workspaceId, nodeId, tabId, sessionName]);
  if (!client) return <GitLoading />;
  return <DiffView key={JSON.stringify([nodeId, workspaceId, tabId, sessionName])} {...props} client={client} />;
};

const DiffView = ({ sessionName, onSendToAgent, onClose, settings, onSettingsChange, client, onBusyChange }:
  IDiffPanelProps & { client: ReturnType<typeof createGitClient> }) => {
  const t = useTranslations('diff');
  const common = useTranslations('common');
  const tt = useTranslations('terminal');
  const isMobile = useIsMobile();
  const gitAskProvider = useConfigStore((s) => s.gitAskProvider);

  const { snapshot, loading, hasUpdate, historyRefreshToken, refresh, getSignal } = useGitView(client);
  const { isGitRepo = null, diff = '', ahead = 0, behind = 0, branch = '', upstream = null,
    isDetached = false, stash = 0, headCommit = null, repoRoot = '' } = snapshot ?? {};
  const [viewMode, setViewMode] = useDiffViewMode();
  const activeTab: TDiffTab = settings?.activeTab ?? 'changes';
  const [syncing, setSyncing] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [commitRepository, setCommitRepository] = useState<ICommitRepository | undefined>();
  useLayoutEffect(() => {
    onBusyChange?.(syncing || commitOpen);
    return () => onBusyChange?.(false);
  }, [syncing, commitOpen, onBusyChange]);

  const handleTabChange = useCallback((tab: TDiffTab) => {
    onSettingsChange?.({ activeTab: tab });
  }, [onSettingsChange]);

  const handleSync = useCallback(async () => {
    const signal = getSignal();
    if (syncing || !signal || signal.aborted) return;
    setSyncing(true);
    try {
      const data = await client.sync(signal);
      if (signal.aborted) return;

      if (data.ok) {
        const { pulled, pushed } = data.summary ?? { pulled: 0, pushed: 0 };
        if (pulled === 0 && pushed === 0) {
          toast.success(t('syncUpToDate'));
        } else {
          const parts: string[] = [];
          if (pulled > 0) parts.push(`↓${pulled}`);
          if (pushed > 0) parts.push(`↑${pushed}`);
          toast.success(`${t('syncSuccess')} · ${parts.join(' ')}`);
        }
      } else {
        const kind: TSyncErrorKind = data.errorKind ?? 'unknown';
        const messageKey = ERROR_MESSAGE_KEYS[kind];
        const failedStep = (data.steps as ISyncStep[] | undefined)?.find((s) => !s.ok && !s.skipped);
        const stderr = failedStep?.stderr ?? failedStep?.stdout ?? '';

        toast.error(t(messageKey), {
          duration: ERROR_TOAST_DURATION,
          action: onSendToAgent ? {
            label: t(gitAskProvider === 'codex' ? 'askCodex' : 'askClaude'),
            onClick: () => {
              if (signal.aborted) return;
              const promptKey = AGENT_PROMPT_KEYS[kind];
              const intro = t(promptKey, {
                branch: branch || 'HEAD',
                upstream: data.upstream ?? '',
              });
              const trimmedStderr = stderr.length > MAX_STDERR_LENGTH
                ? stderr.slice(0, MAX_STDERR_LENGTH) + '\n...(truncated)'
                : stderr;
              const body = trimmedStderr
                ? `${intro}\n\n\`\`\`\n${trimmedStderr.trim()}\n\`\`\``
                : intro;
              onSendToAgent(body, gitAskProvider);
            },
          } : undefined,
        });
      }

      refresh();
    } catch {
      if (!signal.aborted) toast.error(t('syncErrorGeneric'));
    } finally {
      if (!signal.aborted) setSyncing(false);
    }
  }, [client, getSignal, syncing, t, refresh, onSendToAgent, gitAskProvider, branch]);

  const handleCopyRepoRoot = useCallback(async () => {
    if (!repoRoot) return;
    const ok = await copyToClipboard(repoRoot);
    if (ok) {
      toast.success(tt('copyPaneSuccess'), { duration: 1500 });
    } else {
      toast.error(tt('copyPaneCopyFailed'));
    }
  }, [repoRoot, tt]);

  if (loading && isGitRepo === null) return <GitLoading />;

  if (!snapshot) return <UnavailablePanel onRetry={() => refresh()} onClose={onClose} />;

  if (isGitRepo === false) {
    return (
      <div className="flex h-full items-center justify-center bg-card">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <GitBranch className="h-10 w-10 opacity-20" />
          <span className="text-sm">{t('notGitRepo')}</span>
          {onClose && <Button variant="ghost" onClick={onClose}>{common('close')}</Button>}
        </div>
      </div>
    );
  }

  const branchLabel = isDetached && headCommit
    ? `(detached @ ${headCommit.shortHash})`
    : branch || '—';

  const hasSyncWork = ahead > 0 || behind > 0;
  const SyncIcon = behind > 0 && ahead === 0
    ? ArrowDown
    : ahead > 0 && behind === 0
      ? ArrowUp
      : ArrowDownUp;
  const syncCountLabel = [
    behind > 0 ? `↓${behind}` : '',
    ahead > 0 ? `↑${ahead}` : '',
  ].filter(Boolean).join(' ');
  const syncTitle = syncing
    ? t('syncing')
    : hasSyncWork ? `${t('sync')} · ${syncCountLabel}` : t('sync');
  const repoBaseName = repoRoot ? getPathBaseName(repoRoot) : '';
  const repoDisplayPath = repoRoot ? getCompactRepoPath(repoRoot) : '';

  return (
    <div className="flex h-full flex-col bg-card">
      <div className="flex shrink-0 flex-col border-b border-border">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
            <Tabs
              value={activeTab}
            onValueChange={(value) => handleTabChange(value as TDiffTab)}
            className="gap-0"
          >
            <TabsList className="h-7 w-auto min-w-40">
              <TabsTrigger value="changes" className="relative h-full flex-1 px-2.5 text-[11px] tracking-wide">
                {t('tabChanges').toUpperCase()}
              </TabsTrigger>
              <TabsTrigger value="history" className="relative h-full flex-1 px-2.5 text-[11px] tracking-wide">
                {t('tabHistory').toUpperCase()}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <TooltipProvider>
            <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 px-2 text-xs"
                disabled={syncing || loading || isDetached || !isGitRepo}
                onClick={() => {
                  setCommitRepository(headCommit && repoRoot ? { directory: repoRoot, branch, head: headCommit.hash } : undefined);
                  setCommitOpen(true);
                }}>
                <GitPullRequest className="h-3.5 w-3.5" />{t('commit.workflowButton')}
              </Button>
              {activeTab === 'changes' && !isMobile && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 text-muted-foreground"
                      />
                    }
                    onClick={() => setViewMode(viewMode === 'split' ? 'unified' : 'split')}
                    aria-label={viewMode === 'split' ? t('lineByLine') : t('sideBySide')}
                  >
                    {viewMode === 'split' ? <Rows2 className="h-3.5 w-3.5" /> : <Columns2 className="h-3.5 w-3.5" />}
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{viewMode === 'split' ? t('lineByLine') : t('sideBySide')}</TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size={hasSyncWork ? 'sm' : 'icon-sm'}
                      className={cn(
                        'h-7',
                        hasSyncWork ? 'px-2' : 'w-7 px-0',
                        hasSyncWork && !syncing
                          ? 'bg-ui-blue/10 text-ui-blue hover:bg-ui-blue/15 hover:text-ui-blue'
                          : 'text-muted-foreground',
                      )}
                    />
                  }
                  className={cn(
                    'disabled:opacity-50',
                  )}
                  onClick={handleSync}
                  disabled={syncing || loading}
                  aria-label={syncTitle}
                >
                  {syncing
                    ? <Spinner className="h-3.5 w-3.5" />
                    : <SyncIcon className="h-3.5 w-3.5" />}
                  {hasSyncWork && !syncing && (
                    <span className="font-mono text-[11px] leading-none">{syncCountLabel}</span>
                  )}
                </TooltipTrigger>
                <TooltipContent side="bottom">{syncTitle}</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className={cn(
                        'h-7 w-7',
                        hasUpdate && activeTab === 'changes'
                          ? 'bg-ui-blue/10 text-ui-blue hover:bg-ui-blue/15 hover:text-ui-blue'
                          : 'text-muted-foreground',
                      )}
                    />
                  }
                  className={cn(
                    'relative disabled:opacity-50',
                  )}
                  onClick={() => refresh(true)}
                  disabled={loading}
                  aria-label={t('refresh')}
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
                  {hasUpdate && activeTab === 'changes' && (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-ui-blue" />
                  )}
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {hasUpdate && activeTab === 'changes' ? `${t('hasChanges')} · ${t('refresh')}` : t('refresh')}
                </TooltipContent>
              </Tooltip>

              {onClose && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 text-muted-foreground"
                      />
                    }
                    onClick={onClose}
                    aria-label="Close Git"
                  >
                    <X className="h-3.5 w-3.5" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Close</TooltipContent>
                </Tooltip>
              )}
            </div>
          </TooltipProvider>
        </div>

        {isMobile && repoRoot && (
          <button
            type="button"
            className="flex min-h-8 min-w-0 items-center gap-2 border-b border-border/60 px-3 py-1.5 text-left text-xs text-muted-foreground active:bg-accent/60"
            onClick={handleCopyRepoRoot}
            title={repoRoot}
            aria-label={repoRoot}
          >
            <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate font-medium text-foreground">
              {repoBaseName}
            </span>
            <span className="shrink-0 text-muted-foreground/50">·</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
              {repoDisplayPath}
            </span>
          </button>
        )}

        <div className="flex min-h-9 min-w-0 items-center gap-2 px-3 py-2 text-xs">
          <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <span className="truncate font-medium text-foreground" title={branchLabel}>
              {branchLabel}
            </span>
            {upstream && (
              <span className="shrink-0 text-muted-foreground">→</span>
            )}
            {upstream && (
              <span className="truncate text-muted-foreground" title={upstream}>
                {upstream}
              </span>
            )}
          </div>

          {(ahead > 0 || behind > 0) && (
            <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
              {ahead > 0 && (
                <span className="flex items-center gap-0.5 text-ui-blue" title={`${ahead} commit(s) to push`}>
                  <ArrowUp className="h-3 w-3" />
                  {ahead}
                </span>
              )}
              {behind > 0 && (
                <span className="flex items-center gap-0.5 text-claude-active" title={`${behind} commit(s) to pull`}>
                  <ArrowDown className="h-3 w-3" />
                  {behind}
                </span>
              )}
            </div>
          )}

          {stash > 0 && (
            <span
              className="flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-muted-foreground"
              title={`${stash} stash(es)`}
            >
              <Archive className="h-3 w-3" />
              {stash}
            </span>
          )}
        </div>

      </div>

      {commitOpen && <GitCommitDialog key={sessionName} sessionName={sessionName} repository={commitRepository} onClose={() => setCommitOpen(false)}
        onCommitted={() => refresh()} />}
      <div className="min-h-0 flex-1 overflow-auto">
        {activeTab === 'history' ? (
          <DiffHistoryView repoRoot={repoRoot} sessionName={sessionName} refreshToken={historyRefreshToken} viewMode={viewMode} />
        ) : (
          <>
            {!diff && (
              <div className="flex h-full items-center justify-center">
                <div className="flex flex-col items-center gap-3 text-muted-foreground">
                  <GitBranch className="h-10 w-10 opacity-20" />
                  <span className="text-sm">{t('noChanges')}</span>
                </div>
              </div>
            )}
            {diff && <DiffFileList repoRoot={repoRoot} diff={diff} viewMode={viewMode} sessionName={sessionName} />}
          </>
        )}
      </div>
    </div>
  );
};

export default DiffPanel;

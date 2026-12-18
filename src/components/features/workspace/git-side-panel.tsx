import { DetachControl } from '@/components/plugins/detach-control';
import { GitView } from '@/components/plugins/panel-views';
import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Locate, PanelRightOpen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { useDetachedGit } from '@/components/plugins/use-detached-git';
import type { TDock } from '@/lib/plugins/workbench';
import type { TGitAskProvider } from '@/hooks/use-config-store';
import type { IDiffSettings } from '@/types/terminal';

interface IGitSidePanelProps {
  detached: ReturnType<typeof useDetachedGit>;
  dock: TDock;
  sessionName?: string;
  onClose: () => void;
  onSendToAgent?: (text: string, provider: TGitAskProvider) => void;
  settings?: IDiffSettings;
  onSettingsChange?: (patch: Partial<IDiffSettings>) => void;
}

const GitSidePanel = ({ detached, dock, sessionName, onClose, onSendToAgent, settings, onSettingsChange }: IGitSidePanelProps) => {
  const t = useTranslations('settings.workbench');
  const [busy, setBusy] = useState(false);
  const setSourceBusy = detached.setBusy;
  const onBusyChange = useCallback((value: boolean) => {
    setBusy(value);
    setSourceBusy(value);
  }, [setSourceBusy]);
  const common = useTranslations('common');
  if (detached.active) return (
    <aside data-dock={dock} className="relative flex h-full flex-col items-center justify-center gap-2 bg-card text-sm">
      <Button className="absolute top-1 right-1" size="icon-sm" variant="ghost" aria-label={common('close')} onClick={onClose}>
        <X />
      </Button>
      {t('detached')}
      <div className="flex flex-wrap justify-center gap-2">
        <Button size="sm" variant="outline" onClick={detached.focus}><Locate />{t('locate')}</Button>
        <Button size="sm" variant="outline" onClick={detached.restore}><PanelRightOpen />{t('restore')}</Button>
      </div>
    </aside>
  );
  return (
    <aside data-dock={dock} className="flex h-full min-w-0 flex-col bg-card">
      {detached.enabled && sessionName && <DetachControl busy={busy} open={detached.open} />}
      <div className="min-h-0 flex-1">
        {sessionName ? (
          <GitView
            onBusyChange={onBusyChange}
            sessionName={sessionName}
            onSendToAgent={onSendToAgent}
            onClose={onClose}
            settings={settings}
            onSettingsChange={onSettingsChange}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm text-muted-foreground">
            Open a terminal or agent tab first.
            <Button size="icon" variant="ghost" aria-label="Close Git" onClick={onClose}><X /></Button>
          </div>
        )}
      </div>
    </aside>
  );
};

export default GitSidePanel;

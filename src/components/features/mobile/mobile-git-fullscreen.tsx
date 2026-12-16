import { useTranslations } from 'next-intl';
import { GitView } from '@/components/plugins/panel-views';
import { Button } from '@/components/ui/button';
import type { TGitAskProvider } from '@/hooks/use-config-store';
import type { IDiffSettings } from '@/types/terminal';

interface IMobileGitFullscreenProps {
  open: boolean;
  sessionName?: string;
  onClose: () => void;
  onSendToAgent?: (text: string, provider: TGitAskProvider) => void;
  settings?: IDiffSettings;
  onSettingsChange?: (patch: Partial<IDiffSettings>) => void;
}

const MobileGitFullscreen = ({
  open,
  sessionName,
  onClose,
  onSendToAgent,
  settings,
  onSettingsChange,
}: IMobileGitFullscreenProps) => {
  const common = useTranslations('common');
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-card text-foreground">
      <div className="min-h-0 flex-1">
        {sessionName ? (
          <GitView
            sessionName={sessionName}
            onSendToAgent={onSendToAgent}
            onClose={onClose}
            settings={settings}
            onSettingsChange={onSettingsChange}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted-foreground">
            Open a terminal or agent tab first.
            <Button variant="ghost" onClick={onClose}>{common('close')}</Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default MobileGitFullscreen;

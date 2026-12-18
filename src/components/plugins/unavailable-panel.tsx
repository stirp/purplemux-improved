import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

const UnavailablePanel = ({ onClose, onRetry, message }: { onClose?: () => void; onRetry?: () => void; message?: string }) => {
  const t = useTranslations('common');
  return (
    <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 bg-card text-sm">
      {message ?? t('error')}
      <div className="flex gap-2">
        <Button variant="outline" onClick={onRetry ?? (() => window.location.reload())}>{t('retry')}</Button>
        {onClose && <Button variant="ghost" onClick={onClose}>{t('close')}</Button>}
      </div>
    </div>
  );
};

export default UnavailablePanel;

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const DetachControl = ({ busy, open, title }: { busy: boolean; title?: string; open: (point?: { x: number; y: number }) => void }) => {
  const t = useTranslations('settings.workbench');
  const drag = useRef<number | null>(null);
  const [outside, setOutside] = useState(false);
  const cancel = () => {
    drag.current = null;
    setOutside(false);
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', cancel);
    };
  }, []);
  const beyond = (e: React.PointerEvent) => e.clientX < 0 || e.clientY < 0 ||
    e.clientX >= window.innerWidth || e.clientY >= window.innerHeight;
  return (
    <div className="flex shrink-0 items-center gap-1 border-b px-2 py-1 text-xs">
      <div className="flex min-w-0 flex-1 cursor-grab touch-none items-center gap-1 select-none active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button !== 0 || busy || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = event.pointerId;
        }}
        onPointerMove={(event) => { if (drag.current === event.pointerId) setOutside(beyond(event)); }}
        onPointerCancel={cancel} onLostPointerCapture={cancel}
        onPointerUp={(event) => {
          if (event.pointerId === drag.current && outside && beyond(event) && event.button === 0) {
            open({ x: event.screenX, y: event.screenY });
          }
          cancel();
        }}>
        <GripVertical size={14} className="text-muted-foreground" />
        <span className="truncate">{outside ? t('release') : title ?? t('git')}</span>
      </div>
      <Button size="sm" variant="ghost" className="h-6 text-xs" disabled={busy} onClick={() => open()}>
        <ExternalLink />{t('detach')}
      </Button>
    </div>
  );
};

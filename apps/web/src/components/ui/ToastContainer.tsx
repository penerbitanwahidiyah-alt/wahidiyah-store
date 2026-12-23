import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, Info } from 'lucide-react';
import { dismissToast, subscribeToasts, type ToastItem } from '../../lib/toast';
import SwipeToast from './SwipeToast';

const toastStyles = {
  success: { icon: CheckCircle2, accent: 'var(--success)' },
  error: { icon: XCircle, accent: 'var(--danger)' },
  info: { icon: Info, accent: 'var(--info)' },
};

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    return subscribeToasts(setToasts);
  }, []);

  return (
    <div className="pointer-events-none fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col items-end">
      {toasts.map((toast) => {
        const { icon: Icon, accent } = toastStyles[toast.type];

        return (
          <SwipeToast
            key={toast.id}
            inline
            closeButton
            className="pointer-events-auto"
            role={toast.type === 'error' ? 'alert' : 'status'}
            title={toast.message}
            icon={<Icon />}
            background="var(--surface)"
            color="var(--text)"
            fuseColor={accent}
            width={384}
            onClose={() => dismissToast(toast.id)}
          />
        );
      })}
    </div>
  );
}

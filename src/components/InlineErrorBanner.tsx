import { Icon } from './Icon';
import type { InlineBannerState } from '../types';

interface InlineErrorBannerProps {
  banner: InlineBannerState | null;
  isOffline: boolean;
  onOpenLockbox: () => void;
  onDismiss: () => void;
}

export function InlineErrorBanner({
  banner,
  isOffline,
  onOpenLockbox,
  onDismiss,
}: InlineErrorBannerProps) {
  const effective: InlineBannerState | null = isOffline
    ? {
        code: 'offline',
        message: 'Device is offline. Local history, saved items and stored artifacts remain available.',
      }
    : banner;

  if (!effective) return null;

  const isQuota = effective.code === 'quota_429';
  const isMissingKey = effective.code === 'missing_key';
  const isOfflineState = effective.code === 'offline';

  const containerClass = isQuota
    ? 'bg-warning/10 border-warning/45 text-warning'
    : isOfflineState
    ? 'bg-surface-container-high/90 border-outline-variant/70 text-on-surface'
    : 'bg-error-container/35 border-error/45 text-on-error-container';

  const iconName = isOfflineState ? 'wifi_off' : isMissingKey ? 'key' : 'warning';
  const titleLabel = isOfflineState
    ? 'Offline Mode'
    : isQuota
    ? '429 / Quota Exhausted'
    : isMissingKey
    ? 'API Key Required'
    : 'Inference Notice';

  return (
    <div
      role="alert"
      className={`max-w-full px-gutter-md py-gutter-sm rounded-md border backdrop-blur-xl flex flex-col gap-gutter-xs fade-enter ${containerClass}`}
    >
      <div className="flex items-start justify-between gap-gutter-xs min-w-0">
        <div className="flex items-start gap-gutter-sm min-w-0 pt-1">
          <Icon name={iconName} className="text-title-md shrink-0 mt-0.5" />
          <div className="min-w-0 flex flex-col gap-0.5">
            <span className="font-mono text-mono-sm font-medium">{titleLabel}</span>
            <p className="font-body text-body-sm opacity-90 text-pretty break-words">
              {effective.message}
            </p>
          </div>
        </div>

        {!isOfflineState && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss banner"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 shrink-0 rounded-full flex items-center justify-center active:bg-surface-container-low/60 cursor-pointer"
          >
            <Icon name="close" className="text-title-md" />
          </button>
        )}
      </div>

      {(isMissingKey || isQuota) && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onOpenLockbox}
            className="min-h-[44px] px-gutter-md rounded-full bg-surface-container-lowest/90 border border-sapphire/50 font-label text-label-md text-primary active:scale-95 transition-transform whitespace-nowrap cursor-pointer"
          >
            Open API Lockbox
          </button>
        </div>
      )}
    </div>
  );
}

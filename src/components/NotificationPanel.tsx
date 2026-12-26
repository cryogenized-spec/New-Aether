import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isNativeAndroidInboxAvailable } from '../services/inbox/androidInboxBridge';
import type {
  InboxCacheStats,
  InboxSource,
  InboxThreadRecord,
} from '../services/inbox/inboxCache';
import { STORAGE_KEYS, readAetherKey, writeAetherKey } from '../services/storage';
import type { ChatMessage, InlineBannerState } from '../types';
import { Icon } from './Icon';
import { InlineErrorBanner } from './InlineErrorBanner';

export interface UniversalInboxProps {
  cachedThreads: InboxThreadRecord[];
  gmailThreads: InboxThreadRecord[];
  cacheStats: InboxCacheStats;
  gmailConnected: boolean;
  gmailUserEmail: string | null;
  gmailLoading: boolean;
  gmailSigningIn: boolean;
  gmailError: string | null;
  onSignInGmail: () => void;
  onSignOutGmail: () => void;
  onRefreshGmail: () => void;
  onSelectThread: (thread: InboxThreadRecord) => void;
  onToggleCacheThread: (thread: InboxThreadRecord) => void;
  onCaptureManualMessage: (input: {
    source: Extract<InboxSource, 'whatsapp' | 'android_notification'>;
    sender: string;
    body: string;
    phone?: string;
  }) => void;
  onWipeInboxCache: () => void;
}

interface NotificationPanelProps {
  banner: InlineBannerState | null;
  offline: boolean;
  errors?: ChatMessage[];
  onDismiss: () => void;
  onOpenLockbox: () => void;
  inbox?: UniversalInboxProps;
}

type InboxFilter = 'all' | 'whatsapp' | 'gmail' | 'alerts';

export function NotificationPanel({
  banner,
  offline,
  errors = [],
  onDismiss,
  onOpenLockbox,
  inbox,
}: NotificationPanelProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureSource, setCaptureSource] = useState<'whatsapp' | 'android_notification'>('whatsapp');
  const [captureSender, setCaptureSender] = useState('');
  const [capturePhone, setCapturePhone] = useState('');
  const [captureBody, setCaptureBody] = useState('');
  const [confirmClearCache, setConfirmClearCache] = useState(false);

  const [dismissed, setDismissed] = useState<string[]>(() =>
    readAetherKey<string[]>(STORAGE_KEYS.NOTIFICATIONS_DISMISSED, [])
  );
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [panelTop, setPanelTop] = useState(100);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.NOTIFICATIONS_DISMISSED, dismissed.slice(-80));
  }, [dismissed]);

  const notices = errors.filter(
    (m) => m.isError && !dismissed.includes(m.id) && m.content !== banner?.message
  );
  const alertCount = Number(Boolean(banner)) + Number(offline) + notices.length;

  // Merge cached threads with live Gmail list (marking cached state accurately)
  const mergedThreads = useMemo(() => {
    if (!inbox) return [];
    const byId = new Map<string, InboxThreadRecord>();
    for (const c of inbox.cachedThreads) {
      byId.set(c.id, c);
    }
    for (const g of inbox.gmailThreads) {
      const existing = byId.get(g.id);
      if (existing) {
        byId.set(g.id, {
          ...existing,
          unread: g.unread,
          updatedAt: Math.max(existing.updatedAt, g.updatedAt),
        });
      } else {
        byId.set(g.id, g);
      }
    }
    return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [inbox]);

  const whatsappAndNotifThreads = useMemo(
    () => mergedThreads.filter((t) => t.source !== 'gmail'),
    [mergedThreads]
  );
  const gmailVisibleThreads = useMemo(
    () => mergedThreads.filter((t) => t.source === 'gmail'),
    [mergedThreads]
  );

  const unreadInboxCount = mergedThreads.filter((t) => t.unread).length;
  const totalBadgeCount = alertCount + unreadInboxCount;

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !panelRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const nativeBridgeReady = isNativeAndroidInboxAvailable();

  const renderThreadRow = (thread: InboxThreadRecord) => {
    const isWa = thread.source === 'whatsapp';
    const isGmail = thread.source === 'gmail';
    const timeStr = new Date(thread.updatedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    return (
      <article
        key={thread.id}
        className={`rounded-DEFAULT border transition-colors ${
          thread.cached
            ? 'bg-surface-container-low/90 border-sapphire/45'
            : 'bg-surface-container-lowest/85 border-outline-variant/55'
        }`}
      >
        <div className="flex items-stretch">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              inbox?.onSelectThread(thread);
            }}
            className="flex-1 min-w-0 p-2.5 text-left flex flex-col gap-1 cursor-pointer active:opacity-80"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Icon
                  name={isWa ? 'message_circle' : isGmail ? 'mail' : 'notifications_active'}
                  className={`text-body-sm shrink-0 ${
                    isWa ? 'text-success' : isGmail ? 'text-primary' : 'text-secondary'
                  }`}
                />
                <span className="font-label text-label-md text-on-surface truncate">
                  {thread.sender}
                </span>
                {thread.unread && (
                  <span className="w-2 h-2 rounded-full bg-sapphire shrink-0" />
                )}
              </div>
              <span className="font-mono text-mono-sm text-electric-blue tabular-nums shrink-0">
                {timeStr}
              </span>
            </div>
            {thread.subject && (
              <div className="font-title text-label-sm text-on-surface truncate">
                {thread.subject}
              </div>
            )}
            <p className="font-body text-body-sm text-on-surface-variant line-clamp-2 break-words">
              {thread.snippet}
            </p>
          </button>

          {inbox && (
            <button
              type="button"
              onClick={() => inbox.onToggleCacheThread(thread)}
              aria-label={thread.cached ? `Unpin ${thread.title} from cache` : `Pin ${thread.title} to cache`}
              title={thread.cached ? 'Cached locally — tap to unpin' : 'Pin to selective cache'}
              className={`min-w-[44px] min-h-[44px] px-2 border-l border-outline-variant/40 flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer ${
                thread.cached ? 'text-primary bg-sapphire/10' : 'text-outline'
              }`}
            >
              <Icon name="pin" className="text-body-md" />
              <span className="font-mono text-[9px] leading-none">
                {thread.cached ? 'PIN' : 'ADD'}
              </span>
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label="Universal Inbox and Notifications"
        aria-expanded={open}
        onClick={() => { setPanelTop((ref.current?.getBoundingClientRect().bottom ?? 92) + 8); setOpen((v) => !v); }}
        className="relative min-w-[44px] min-h-[44px] rounded-full border border-outline-variant/60 bg-surface/80 inline-flex justify-center items-center text-on-surface active:scale-95 transition-transform cursor-pointer"
      >
        <Icon name="notifications_active" className="text-title-md" />
        {totalBadgeCount > 0 && (
          <span className="absolute top-0.5 right-0.5 rounded-full min-w-4 h-4 text-[10px] px-1 bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-mono font-semibold flex items-center justify-center">
            {Math.min(totalBadgeCount, 99)}
          </span>
        )}
      </button>

      {open && createPortal(
        <section
          ref={panelRef}
          style={{ top: panelTop, maxHeight: `calc(100dvh - ${panelTop + 12}px)` }}
          role="region"
          aria-label="Universal Inbox panel"
          className="fixed left-1/2 -translate-x-1/2 z-50 w-[min(398px,calc(100vw-24px))] overflow-hidden bg-surface/96 backdrop-blur-2xl border border-sapphire/45 rounded-xl shadow-2xl shadow-obsidian/90 flex flex-col aether-glass"
        >
          {/* Header */}
          <div className="px-3 pt-2.5 pb-2 border-b border-outline-variant/50 bg-obsidian/80 flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Icon name="inbox" className="text-title-md text-primary shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-headline text-title-md text-on-surface truncate">
                    Universal Inbox
                  </h2>
                  {inbox && (
                    <span className="font-mono text-[11px] text-outline">
                      {inbox.cacheStats.cachedThreads}/{inbox.cacheStats.maxThreads} selected cached
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
                className="min-w-[44px] min-h-[44px] -mr-1 rounded-full inline-flex items-center justify-center text-on-surface-variant cursor-pointer"
              >
                <Icon name="close" className="text-title-md" />
              </button>
            </div>

            {/* Filter Pills */}
            <div className="grid grid-cols-4 gap-1 min-w-0">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'whatsapp', label: 'WA' },
                  { id: 'gmail', label: 'Gmail' },
                  { id: 'alerts', label: 'Alerts' },
                ] as Array<{ id: InboxFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[44px] min-w-0 px-1 rounded-DEFAULT font-label text-label-sm transition-colors cursor-pointer text-center ${
                    filter === tab.id
                      ? 'bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-semibold'
                      : 'bg-surface-container-low/90 border border-outline-variant/50 text-on-surface-variant'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain p-3 flex flex-col gap-3">
            {/* 1. ALERTS & SYSTEM NOTICES */}
            {(filter === 'all' || filter === 'alerts') && alertCount > 0 && (
              <div className="flex flex-col gap-2">
                {offline && (
                  <InlineErrorBanner
                    banner={null}
                    isOffline
                    onDismiss={() => {}}
                    onOpenLockbox={onOpenLockbox}
                  />
                )}
                {banner && (
                  <InlineErrorBanner
                    banner={banner}
                    isOffline={false}
                    onDismiss={() => {
                      setDismissed((prev) => [
                        ...prev,
                        ...errors.filter((m) => m.content === banner.message).map((m) => m.id),
                      ]);
                      onDismiss();
                    }}
                    onOpenLockbox={() => {
                      setOpen(false);
                      onOpenLockbox();
                    }}
                  />
                )}
                {notices.map((m) => (
                  <InlineErrorBanner
                    key={m.id}
                    banner={{ message: m.content, code: m.errorCode ?? 'upstream' }}
                    isOffline={false}
                    onDismiss={() => setDismissed((prev) => [...prev, m.id])}
                    onOpenLockbox={() => {
                      setOpen(false);
                      onOpenLockbox();
                    }}
                  />
                ))}
              </div>
            )}

            {filter === 'alerts' && alertCount === 0 && (
              <p className="font-body text-body-sm text-outline py-2 text-center">
                No active system or API alerts.
              </p>
            )}

            {/* 2. WHATSAPP & ANDROID NOTIFICATIONS */}
            {inbox && (filter === 'all' || filter === 'whatsapp') && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon name="message_circle" className="text-body-md text-success shrink-0" />
                    <span className="font-title text-label-md text-on-surface truncate">
                      WhatsApp &amp; Android
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCaptureOpen((v) => !v)}
                    className="min-h-[44px] px-2.5 rounded-full bg-surface-container-low border border-sapphire/45 text-primary font-mono text-mono-sm shrink-0 cursor-pointer"
                  >
                    {captureOpen ? 'Cancel' : '+ Clip'}
                  </button>
                </div>

                <div className="px-2.5 py-1.5 rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/45 flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="text-on-surface-variant truncate">
                    {nativeBridgeReady
                      ? 'Android notification bridge available'
                      : 'PWA · Share from WhatsApp or + Clip'}
                  </span>
                  <span
                    className={`shrink-0 ${
                      nativeBridgeReady ? 'text-success' : 'text-secondary'
                    }`}
                  >
                    {nativeBridgeReady ? 'AVAILABLE' : 'native_only auto'}
                  </span>
                </div>

                {captureOpen && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!captureSender.trim() || !captureBody.trim()) return;
                      inbox.onCaptureManualMessage({
                        source: captureSource,
                        sender: captureSender.trim(),
                        body: captureBody.trim(),
                        phone: capturePhone.trim() || undefined,
                      });
                      setCaptureSender('');
                      setCapturePhone('');
                      setCaptureBody('');
                      setCaptureOpen(false);
                    }}
                    className="p-2.5 rounded-DEFAULT bg-surface-container-lowest/95 border border-sapphire/50 flex flex-col gap-2"
                  >
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={captureSource}
                        onChange={(e) =>
                          setCaptureSource(
                            e.target.value as 'whatsapp' | 'android_notification'
                          )
                        }
                        className="min-h-[44px] rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 px-2 font-mono text-base text-on-surface"
                      >
                        <option value="whatsapp">WhatsApp</option>
                        <option value="android_notification">Android App</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={captureSender}
                        onChange={(e) => setCaptureSender(e.target.value)}
                        placeholder="Sender name"
                        className="min-h-[44px] rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 px-2.5 font-body text-base text-on-surface"
                      />
                    </div>
                    <input
                      type="tel"
                      value={capturePhone}
                      onChange={(e) => setCapturePhone(e.target.value)}
                      placeholder="Optional phone (for direct WhatsApp link)"
                      className="min-h-[44px] rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 px-2.5 font-mono text-base text-on-surface"
                    />
                    <textarea
                      rows={2}
                      required
                      value={captureBody}
                      onChange={(e) => setCaptureBody(e.target.value)}
                      placeholder="Paste WhatsApp message or notification text..."
                      className="w-full rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 p-2.5 font-body text-base text-on-surface"
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold cursor-pointer"
                    >
                      Cache Selected Message
                    </button>
                  </form>
                )}

                {whatsappAndNotifThreads.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {whatsappAndNotifThreads.map(renderThreadRow)}
                  </div>
                ) : (
                  <p className="font-body text-body-sm text-outline px-1">
                    No cached WhatsApp or notification threads yet. Share a message to Aether or tap + Clip to cache only conversations you care about.
                  </p>
                )}
              </section>
            )}

            {/* 3. GMAIL SELECTIVE INBOX */}
            {inbox && (filter === 'all' || filter === 'gmail') && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon name="mail" className="text-body-md text-primary shrink-0" />
                    <span className="font-title text-label-md text-on-surface truncate">
                      Gmail Threads
                    </span>
                  </div>
                  {inbox.gmailConnected && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={inbox.onRefreshGmail}
                        disabled={inbox.gmailLoading}
                        aria-label="Refresh Gmail threads"
                        className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center text-primary cursor-pointer"
                      >
                        <Icon
                          name="refresh"
                          className={`text-body-md ${inbox.gmailLoading ? 'animate-spin' : ''}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={inbox.onSignOutGmail}
                        aria-label="Sign out of Gmail"
                        className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center text-outline cursor-pointer"
                      >
                        <Icon name="log_out" className="text-body-md" />
                      </button>
                    </div>
                  )}
                </div>

                {!inbox.gmailConnected ? (
                  <div className="p-3 rounded-md bg-surface-container-lowest/95 border border-sapphire/40 flex flex-col gap-2.5">
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Connect Gmail to view recent threads, selectively cache only the threads you choose, ask Aether for context, and send confirmed replies.
                    </p>
                    {inbox.gmailError && (
                      <p className="font-mono text-mono-sm text-error break-words">
                        {inbox.gmailError}
                      </p>
                    )}
                    {/* Official-style Sign in with Google button */}
                    <button
                      type="button"
                      disabled={inbox.gmailSigningIn}
                      onClick={inbox.onSignInGmail}
                      className="w-full min-h-[44px] px-4 rounded-full bg-white text-[#1f1f1f] border border-[#747775] font-medium text-[14px] inline-flex items-center justify-center gap-2.5 shadow-sm active:scale-[0.99] transition-transform disabled:opacity-60 cursor-pointer"
                    >
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        className="w-5 h-5 shrink-0 block"
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                      <span>
                        {inbox.gmailSigningIn ? 'Signing in...' : 'Sign in with Google'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <>
                    {inbox.gmailUserEmail && (
                      <div className="font-mono text-[11px] text-electric-blue truncate px-1">
                        Connected: {inbox.gmailUserEmail}
                      </div>
                    )}
                    {inbox.gmailError && (
                      <div className="p-2.5 rounded-DEFAULT bg-error-container/30 border border-error/45 flex items-center justify-between gap-2">
                        <span className="font-mono text-mono-sm text-on-error-container break-words">
                          {inbox.gmailError}
                        </span>
                        <button
                          type="button"
                          onClick={inbox.onSignInGmail}
                          className="min-h-[44px] px-2.5 rounded-full bg-surface text-primary font-mono text-mono-sm shrink-0 cursor-pointer"
                        >
                          Re-auth
                        </button>
                      </div>
                    )}
                    {inbox.gmailLoading ? (
                      <div className="flex flex-col gap-2" aria-label="Loading Gmail threads">
                        {[0, 1, 2].map((i) => (
                          <div
                            key={i}
                            className="h-16 rounded-DEFAULT bg-surface-container-low/70 border border-outline-variant/40 animate-pulse"
                          />
                        ))}
                      </div>
                    ) : gmailVisibleThreads.length > 0 ? (
                      <div className="flex flex-col gap-2">
                        {gmailVisibleThreads.map(renderThreadRow)}
                      </div>
                    ) : (
                      <p className="font-body text-body-sm text-outline px-1">
                        No recent Gmail inbox threads found.
                      </p>
                    )}
                  </>
                )}
              </section>
            )}

            {/* Local Cache Maintenance Footer */}
            {inbox && inbox.cacheStats.cachedThreads > 0 && filter !== 'alerts' && (
              <div className="pt-2 border-t border-outline-variant/40 flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-outline">
                  {inbox.cacheStats.cachedMessages} msgs in local cache
                </span>
                {confirmClearCache ? (
                  <button
                    type="button"
                    onClick={() => {
                      inbox.onWipeInboxCache();
                      setConfirmClearCache(false);
                    }}
                    className="min-h-[44px] px-3 rounded-full bg-error-container/60 border border-error text-on-error-container font-mono text-mono-sm cursor-pointer"
                  >
                    Confirm Clear
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearCache(true)}
                    className="min-h-[44px] px-2.5 font-mono text-mono-sm text-error cursor-pointer"
                  >
                    Clear Cache
                  </button>
                )}
              </div>
            )}
          </div>
        </section>, document.body
      )}
    </div>
  );
}

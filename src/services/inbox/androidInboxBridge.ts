import type { InboxMessageItem, InboxSource, InboxThreadRecord } from './inboxCache';

export interface NativeAndroidNotificationEvent {
  notificationKey: string;
  packageName: string;
  appLabel?: string;
  conversationId?: string;
  sender: string;
  text: string;
  timestamp?: number;
  canDirectReply?: boolean;
}

export interface AetherAndroidInboxBridge {
  sendDirectReply: (notificationKey: string, replyText: string) => Promise<{ ok: boolean; error?: string }>;
  getRecentNotifications?: () => Promise<NativeAndroidNotificationEvent[]>;
  openApp?: (packageName: string, sender?: string) => Promise<void>;
}

declare global {
  interface Window {
    AetherAndroidInbox?: AetherAndroidInboxBridge;
  }
}

export function isNativeAndroidInboxAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AetherAndroidInbox);
}

function classifyPackageSource(packageName: string): InboxSource {
  const pkg = packageName.toLowerCase();
  if (pkg === 'com.whatsapp' || pkg === 'com.whatsapp.w4b' || pkg.includes('whatsapp')) {
    return 'whatsapp';
  }
  return 'android_notification';
}

export function normalizeNativeNotification(
  ev: NativeAndroidNotificationEvent
): { thread: InboxThreadRecord; message: InboxMessageItem } {
  const source = classifyPackageSource(ev.packageName);
  const convKey = (ev.conversationId || ev.sender || ev.notificationKey)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 48);
  const threadId = `${source}:${convKey}`;
  const ts = ev.timestamp || Date.now();

  const message: InboxMessageItem = {
    id: `${ev.notificationKey}-${ts}`,
    threadId,
    sender: ev.sender || ev.appLabel || 'Android Notification',
    direction: 'incoming',
    body: ev.text,
    ts,
  };

  const thread: InboxThreadRecord = {
    id: threadId,
    source,
    externalId: ev.conversationId || ev.notificationKey,
    title: ev.sender || ev.appLabel || 'Notification',
    sender: ev.sender || ev.appLabel || 'Notification',
    snippet: ev.text.slice(0, 140),
    packageName: ev.packageName,
    notificationKey: ev.notificationKey,
    canDirectReply: Boolean(ev.canDirectReply),
    unread: true,
    cached: true,
    fullContextLoaded: true,
    updatedAt: ts,
    messages: [message],
  };

  return { thread, message };
}

/**
 * Subscribes to native Android NotificationListenerService pushes
 * emitted via `window.dispatchEvent(new CustomEvent('aether:notification', { detail }))`.
 */
export function subscribeNativeAndroidNotifications(
  onIncoming: (event: NativeAndroidNotificationEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<NativeAndroidNotificationEvent>;
    if (custom.detail && typeof custom.detail.text === 'string' && custom.detail.sender) {
      onIncoming(custom.detail);
    }
  };

  window.addEventListener('aether:notification', handler);
  return () => {
    window.removeEventListener('aether:notification', handler);
  };
}

/**
 * Dispatches a confirmed WhatsApp / Android direct reply through the native
 * RemoteInput bridge when running inside the Android APK shell.
 */
export async function sendNativeDirectReply(
  notificationKey: string | undefined,
  replyText: string
): Promise<{ ok: boolean; via: 'native_remote_input' | 'unavailable'; message: string }> {
  if (!isNativeAndroidInboxAvailable() || !window.AetherAndroidInbox?.sendDirectReply) {
    return {
      ok: false,
      via: 'unavailable',
      message:
        'Direct WhatsApp reply requires the native Android APK NotificationListener bridge. Your reply has been copied so you can paste it in WhatsApp.',
    };
  }
  if (!notificationKey) {
    return {
      ok: false,
      via: 'unavailable',
      message: 'No active Android RemoteInput notification key for this thread.',
    };
  }
  const result = await window.AetherAndroidInbox.sendDirectReply(notificationKey, replyText);
  return {
    ok: result.ok,
    via: 'native_remote_input',
    message: result.ok
      ? 'Sent reply directly via Android Notification RemoteInput'
      : result.error || 'Native RemoteInput reply failed',
  };
}

/**
 * Parses Android PWA Share Target query params (?shared_title=...&shared_text=...&shared_url=...)
 * and clears them from the address bar so reloads do not duplicate captures.
 */
export function consumeAndroidShareTarget(): {
  title: string;
  text: string;
  url: string;
} | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const title = (params.get('shared_title') || '').trim();
  const text = (params.get('shared_text') || '').trim();
  const url = (params.get('shared_url') || '').trim();
  if (!title && !text && !url) return null;

  params.delete('shared_title');
  params.delete('shared_text');
  params.delete('shared_url');
  const nextQuery = params.toString();
  const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
  window.history.replaceState({}, '', cleanUrl);

  return { title, text, url };
}

/**
 * Builds a safe WhatsApp click-to-chat deep link (only if text is present,
 * optionally targeting a sanitized phone number).
 */
export function buildWhatsAppReplyUrl(replyText: string, phoneNumber?: string): string {
  const digits = (phoneNumber || '').replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(replyText.trim());
  if (digits.length >= 7 && digits.length <= 15) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

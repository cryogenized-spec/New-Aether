import { useEffect, useRef, useState } from 'react';
import {
  buildWhatsAppReplyUrl,
  isNativeAndroidInboxAvailable,
} from '../services/inbox/androidInboxBridge';
import type { InboxThreadRecord } from '../services/inbox/inboxCache';
import { Icon } from './Icon';

interface InboxThreadSheetProps {
  thread: InboxThreadRecord | null;
  isPullingContext: boolean;
  isSendingReply: boolean;
  latestAssistantReply?: string;
  onClose: () => void;
  onPullFullContext: (thread: InboxThreadRecord) => Promise<void>;
  onToggleCache: (thread: InboxThreadRecord) => Promise<void>;
  onChatAboutThread: (thread: InboxThreadRecord) => void;
  onAttachContextOnly: (thread: InboxThreadRecord) => void;
  onAppendManualMessage: (thread: InboxThreadRecord, body: string) => Promise<void>;
  onConfirmSendReply: (
    thread: InboxThreadRecord,
    replyText: string,
    recipientOverride?: string
  ) => Promise<boolean>;
  onToast: (msg: string) => void;
}

function sourceBadgeMeta(source: InboxThreadRecord['source']): {
  label: string;
  icon: string;
  badgeClass: string;
} {
  switch (source) {
    case 'whatsapp':
      return {
        label: 'WhatsApp',
        icon: 'message_circle',
        badgeClass: 'bg-success/15 border-success/45 text-success',
      };
    case 'gmail':
      return {
        label: 'Gmail',
        icon: 'mail',
        badgeClass: 'bg-sapphire/20 border-sapphire/50 text-primary',
      };
    case 'shared':
      return {
        label: 'Android Share',
        icon: 'share',
        badgeClass: 'bg-secondary/20 border-secondary/50 text-secondary',
      };
    default:
      return {
        label: 'Notification',
        icon: 'notifications_active',
        badgeClass: 'bg-surface-container-low border-outline-variant/60 text-on-surface-variant',
      };
  }
}

export function InboxThreadSheet({
  thread,
  isPullingContext,
  isSendingReply,
  latestAssistantReply,
  onClose,
  onPullFullContext,
  onToggleCache,
  onChatAboutThread,
  onAttachContextOnly,
  onAppendManualMessage,
  onConfirmSendReply,
  onToast,
}: InboxThreadSheetProps) {
  const [replyText, setReplyText] = useState('');
  const [recipientInput, setRecipientInput] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [appendOpen, setAppendOpen] = useState(false);
  const [appendBody, setAppendBody] = useState('');
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);

  useEffect(() => {
    setReplyText('');
    setConfirmOpen(false);
    setAppendOpen(false);
    setAppendBody('');
    setRecipientInput(thread?.senderAddress ?? '');
  }, [thread?.id, thread?.senderAddress]);

  if (!thread) return null;

  const badge = sourceBadgeMeta(thread.source);
  const nativeBridgeReady = isNativeAndroidInboxAvailable();
  const canUseNativeWhatsApp =
    thread.source !== 'gmail' && nativeBridgeReady && Boolean(thread.notificationKey);
  const waFallbackUrl =
    thread.source !== 'gmail' && replyText.trim()
      ? buildWhatsAppReplyUrl(replyText, recipientInput)
      : null;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    startYRef.current = t.clientY;
    setDragY(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const startY = startYRef.current;
    const t = e.touches[0];
    if (startY === null || !t) return;
    const dy = t.clientY - startY;
    if (dy > 0) setDragY(dy);
  };

  const handleTouchEnd = () => {
    if (dragY > 72) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
    startYRef.current = null;
  };

  const handleTriggerConfirm = () => {
    if (!replyText.trim()) {
      onToast('Write or insert a reply message first');
      return;
    }
    if (thread.source === 'gmail' && !(recipientInput.trim() || thread.senderAddress)) {
      onToast('Recipient email address is required');
      return;
    }
    setConfirmOpen(true);
  };

  const handleExecuteConfirmedSend = async () => {
    const ok = await onConfirmSendReply(
      thread,
      replyText.trim(),
      recipientInput.trim() || undefined
    );
    if (ok) {
      setReplyText('');
      setConfirmOpen(false);
    }
  };

  const handleCopyReply = async () => {
    if (!replyText.trim()) return;
    try {
      await navigator.clipboard.writeText(replyText.trim());
      onToast('Reply copied to clipboard');
    } catch {
      onToast('Clipboard access unavailable');
    }
  };

  return (
    <div
      className="absolute inset-0 z-40 flex flex-col justify-end fade-enter"
      role="dialog"
      aria-modal="true"
      aria-label={`Inbox thread: ${thread.title}`}
    >
      <button
        type="button"
        aria-label="Close inbox thread sheet"
        onClick={onClose}
        className="flex-1 bg-obsidian/75 backdrop-blur-sm cursor-pointer"
      />

      <section
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className="relative z-20 max-h-[92dvh] w-full rounded-t-[28px] bg-surface/96 backdrop-blur-2xl border-t border-x border-sapphire/50 flex flex-col shadow-2xl shadow-obsidian/95 transition-transform duration-150 sheet-enter aether-glass overflow-hidden"
      >
        {/* Drag Handle + Header */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="px-gutter-md pt-2.5 pb-gutter-sm border-b border-outline-variant/50 bg-obsidian/85 flex flex-col gap-2 shrink-0"
        >
          <div className="w-11 h-1.5 rounded-full bg-outline-variant/80 mx-auto" />

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex flex-col gap-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-mono text-mono-sm ${badge.badgeClass}`}
                >
                  <Icon name={badge.icon} className="text-body-sm" />
                  <span>{badge.label}</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full border font-mono text-mono-sm ${
                    thread.cached
                      ? 'bg-sapphire/15 border-sapphire/45 text-primary'
                      : 'bg-surface-container-low border-outline-variant/60 text-outline'
                  }`}
                >
                  {thread.cached ? 'Cached Locally' : 'Preview Only'}
                </span>
              </div>
              <h2 className="font-headline text-headline-sm text-on-surface break-words">
                {thread.title}
              </h2>
              <p className="font-mono text-mono-sm text-on-surface-variant truncate">
                {thread.sender}
                {thread.senderAddress ? ` <${thread.senderAddress}>` : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close inbox thread"
              className="min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-surface-container-low/80 border border-outline-variant/60 flex items-center justify-center text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
            >
              <Icon name="close" className="text-title-md" />
            </button>
          </div>

          {/* Primary Thread Actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChatAboutThread(thread)}
              className="min-h-[44px] px-3 rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
            >
              <Icon name="auto_awesome" className="text-body-md" />
              <span>Ask Aether &amp; Suggest</span>
            </button>

            <button
              type="button"
              onClick={() => void onToggleCache(thread)}
              className={`min-h-[44px] px-3 rounded-DEFAULT border font-label text-label-md inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer ${
                thread.cached
                  ? 'bg-sapphire/15 border-sapphire/50 text-primary'
                  : 'bg-surface-container-low border-outline-variant/70 text-on-surface'
              }`}
            >
              <Icon name="pin" className="text-body-md" />
              <span>{thread.cached ? 'Pinned in Cache' : 'Pin to Cache'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {thread.source === 'gmail' ? (
              <button
                type="button"
                disabled={isPullingContext}
                onClick={() => void onPullFullContext(thread)}
                className="shrink-0 min-h-[44px] px-3 rounded-full bg-surface-container-low border border-sapphire/45 text-primary font-mono text-mono-sm inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Icon
                  name="refresh"
                  className={`text-body-sm ${isPullingContext ? 'animate-spin' : ''}`}
                />
                <span>
                  {isPullingContext
                    ? 'Pulling thread...'
                    : thread.fullContextLoaded
                    ? 'Refresh Full Thread'
                    : 'Pull Full Thread'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAppendOpen((v) => !v)}
                className="shrink-0 min-h-[44px] px-3 rounded-full bg-surface-container-low border border-outline-variant/60 text-on-surface font-mono text-mono-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Icon name="add" className="text-body-sm text-primary" />
                <span>Add Message to Cache</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onAttachContextOnly(thread)}
              className="shrink-0 min-h-[44px] px-3 rounded-full bg-surface-container-low border border-outline-variant/60 text-on-surface-variant font-mono text-mono-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Icon name="layers" className="text-body-sm text-secondary" />
              <span>Attach Context to Chat</span>
            </button>
          </div>
        </div>

        {/* Scrollable Cached Messages + Reply Area */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-gutter-md py-gutter-md pb-safe flex flex-col gap-gutter-md">
          {/* Manual Follow-Up Capture for WhatsApp / Notifications */}
          {appendOpen && thread.source !== 'gmail' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!appendBody.trim()) return;
                await onAppendManualMessage(thread, appendBody.trim());
                setAppendBody('');
                setAppendOpen(false);
              }}
              className="p-gutter-sm rounded-DEFAULT bg-surface-container-lowest/90 border border-sapphire/50 flex flex-col gap-2"
            >
              <textarea
                rows={2}
                value={appendBody}
                onChange={(e) => setAppendBody(e.target.value)}
                placeholder="Paste next incoming message to append to this cached thread..."
                className="w-full rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 p-2.5 font-body text-base text-on-surface focus:border-sapphire focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAppendOpen(false)}
                  className="min-h-[44px] px-3 rounded-full bg-surface-container-low text-on-surface-variant font-label text-label-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-sm font-semibold cursor-pointer"
                >
                  Save to Cache
                </button>
              </div>
            </form>
          )}

          {/* Cached Message Timeline */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between font-mono text-mono-sm text-outline">
              <span>Cached Thread Context ({thread.messages.length})</span>
              <span>
                {thread.fullContextLoaded ? 'Full body loaded' : 'Metadata snippet'}
              </span>
            </div>

            {thread.messages.map((msg) => {
              const isOut = msg.direction === 'outgoing';
              const timeStr = new Date(msg.ts).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <article
                  key={msg.id}
                  className={`max-w-full p-3 rounded-md border flex flex-col gap-1 ${
                    isOut
                      ? 'bg-cosmic-blue/30 border-sapphire/45 ml-4'
                      : 'bg-surface-container-lowest/90 border-outline-variant/55 mr-2'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-mono-sm">
                    <span className={isOut ? 'text-primary' : 'text-on-surface'}>
                      {isOut ? 'You' : msg.sender}
                    </span>
                    <span className="text-electric-blue tabular-nums shrink-0">{timeStr}</span>
                  </div>
                  <p className="font-body text-body-md text-on-surface whitespace-pre-wrap break-words overflow-x-auto">
                    {msg.body}
                  </p>
                </article>
              );
            })}
          </div>

          {/* Reply Composer */}
          <section className="p-gutter-md rounded-md bg-surface-container-lowest/90 border border-outline-variant/60 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-title text-label-lg text-on-surface">
                {thread.source === 'gmail' ? 'Reply via Gmail' : 'Reply to Thread'}
              </span>
              {latestAssistantReply && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyText(latestAssistantReply);
                    onToast('Inserted Aether suggestion into reply box');
                  }}
                  className="min-h-[44px] px-3 rounded-full bg-surface-container-low border border-amethyst/45 text-secondary font-mono text-mono-sm cursor-pointer"
                >
                  Use Aether Draft
                </button>
              )}
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-mono text-mono-sm text-outline">
                {thread.source === 'gmail'
                  ? 'Recipient email'
                  : 'Optional phone number for WhatsApp link (e.g. 15551234567)'}
              </span>
              <input
                type={thread.source === 'gmail' ? 'email' : 'tel'}
                value={recipientInput}
                onChange={(e) => setRecipientInput(e.target.value)}
                placeholder={
                  thread.source === 'gmail'
                    ? 'sender@example.com'
                    : 'Leave blank to pick contact in WhatsApp'
                }
                className="w-full min-h-[44px] rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface focus:border-sapphire focus:outline-none"
              />
            </label>

            <textarea
              rows={3}
              value={replyText}
              onChange={(e) => {
                setReplyText(e.target.value);
                setConfirmOpen(false);
              }}
              placeholder={
                thread.source === 'gmail'
                  ? 'Write your email reply (confirmation required before sending)...'
                  : 'Write your WhatsApp / message reply...'
              }
              className="w-full rounded-DEFAULT bg-obsidian/90 border border-outline-variant/60 p-3 font-body text-base text-on-surface focus:border-sapphire focus:outline-none"
            />

            {/* Mandatory Explicit Confirmation Dialog Before Sending */}
            {confirmOpen ? (
              <div
                role="alertdialog"
                aria-label="Confirm sending reply"
                className="p-3 rounded-DEFAULT bg-warning/10 border border-warning/55 flex flex-col gap-2"
              >
                <div className="flex items-start gap-2">
                  <Icon name="shield" className="text-title-md text-warning shrink-0 mt-0.5" />
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <span className="font-title text-label-lg text-on-surface">
                      {thread.source === 'gmail'
                        ? 'Confirm sending email via Gmail?'
                        : canUseNativeWhatsApp
                        ? 'Confirm WhatsApp direct reply?'
                        : 'Confirm WhatsApp handoff?'}
                    </span>
                    <span className="font-mono text-mono-sm text-warning break-all">
                      To: {recipientInput.trim() || thread.sender}
                      {thread.subject ? ` · Subject: Re: ${thread.subject}` : ''}
                    </span>
                    <p className="font-body text-body-sm text-on-surface-variant whitespace-pre-wrap break-words mt-1 p-2 rounded-sm bg-obsidian/80 border border-outline-variant/40">
                      {replyText.trim()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    disabled={isSendingReply}
                    onClick={() => setConfirmOpen(false)}
                    className="min-h-[44px] px-4 rounded-full bg-surface-container-low border border-outline-variant/60 font-label text-label-md text-on-surface-variant cursor-pointer"
                  >
                    Cancel
                  </button>

                  {thread.source === 'gmail' || canUseNativeWhatsApp ? (
                    <button
                      type="button"
                      disabled={isSendingReply}
                      onClick={() => void handleExecuteConfirmedSend()}
                      className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Icon name="send" className="text-body-md" />
                      <span>{isSendingReply ? 'Sending...' : 'Confirm & Send'}</span>
                    </button>
                  ) : (
                    waFallbackUrl && (
                      <a
                        href={waFallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          void handleExecuteConfirmedSend();
                        }}
                        className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold inline-flex items-center gap-1.5"
                      >
                        <Icon name="open_in_new" className="text-body-md" />
                        <span>Open in WhatsApp</span>
                      </a>
                    )
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={!replyText.trim()}
                  onClick={() => void handleCopyReply()}
                  className="min-h-[44px] px-3.5 rounded-DEFAULT bg-surface-container-low border border-outline-variant/70 text-on-surface font-label text-label-md inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Icon name="copy" className="text-body-md text-primary" />
                  <span>Copy</span>
                </button>

                <button
                  type="button"
                  disabled={!replyText.trim() || isSendingReply}
                  onClick={handleTriggerConfirm}
                  className="min-h-[44px] px-4 rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
                >
                  <Icon name="send" className="text-body-md" />
                  <span>
                    {thread.source === 'gmail'
                      ? 'Review & Send Email'
                      : canUseNativeWhatsApp
                      ? 'Review & Direct Reply'
                      : 'Review & Reply in WhatsApp'}
                  </span>
                </button>
              </div>
            )}

            {thread.source !== 'gmail' && !canUseNativeWhatsApp && (
              <p className="font-mono text-mono-sm text-outline">
                PWA mode: auto-reply via Android RemoteInput activates inside the native APK. Here, confirmed replies cache locally and open WhatsApp with your draft prefilled.
              </p>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}

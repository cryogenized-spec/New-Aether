import type { InboxMessageItem, InboxThreadRecord } from './inboxCache';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailAuthExpiredError extends Error {
  constructor(message = 'Gmail session expired. Please sign in with Google again.') {
    super(message);
    this.name = 'GmailAuthExpiredError';
  }
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailPayloadPart {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number };
  parts?: GmailPayloadPart[];
}

interface GmailMessageResource {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

interface GmailThreadResource {
  id: string;
  snippet?: string;
  messages?: GmailMessageResource[];
}

function getHeader(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  return headers.find((h) => h.name?.toLowerCase() === target)?.value?.trim() ?? '';
}

function parseSender(rawFrom: string): { name: string; address: string } {
  if (!rawFrom) return { name: 'Unknown sender', address: '' };
  const match = rawFrom.match(/^(?:"?([^"<]+?)"?\s*)?<([^>]+)>$/);
  if (match) {
    const name = (match[1] || match[2]).trim();
    return { name, address: match[2].trim() };
  }
  return { name: rawFrom.trim(), address: rawFrom.trim() };
}

function decodeBase64UrlUtf8(data?: string): string {
  if (!data) return '';
  try {
    const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const binary = atob(base64 + pad);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function extractBodyText(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }
  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        const txt = decodeBase64UrlUtf8(part.body.data).trim();
        if (txt) return txt;
      }
    }
    for (const part of payload.parts) {
      const nested = extractBodyText(part);
      if (nested) return nested;
    }
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64UrlUtf8(payload.body.data));
  }
  if (payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }
  return '';
}

async function gmailFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new GmailAuthExpiredError();
  }
  if (!res.ok) {
    let detail = `Gmail API error (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) detail = errBody.error.message;
    } catch {
      // keep status text
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

/**
 * Lists recent inbox threads (metadata only — does NOT cache full bodies until user selects a thread).
 */
export async function listRecentGmailThreads(
  accessToken: string,
  userEmail: string | null,
  maxResults = 10
): Promise<InboxThreadRecord[]> {
  const listData = await gmailFetch<{ threads?: Array<{ id: string; snippet?: string }> }>(
    `/threads?labelIds=INBOX&maxResults=${maxResults}`,
    accessToken
  );
  const refs = listData.threads ?? [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map((ref) =>
      gmailFetch<GmailThreadResource>(
        `/threads/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID`,
        accessToken
      ).catch(() => null)
    )
  );

  const lowerMe = (userEmail || '').toLowerCase();
  const threads: InboxThreadRecord[] = [];

  for (const raw of details) {
    if (!raw || !raw.id) continue;
    const msgs = raw.messages ?? [];
    const latest = msgs[msgs.length - 1];
    const first = msgs[0];
    const latestHeaders = latest?.payload?.headers;
    const firstHeaders = first?.payload?.headers;

    const fromRaw = getHeader(latestHeaders, 'From') || getHeader(firstHeaders, 'From');
    const parsedSender = parseSender(fromRaw);
    const subject =
      getHeader(firstHeaders, 'Subject') || getHeader(latestHeaders, 'Subject') || '(No subject)';
    const ts = Number(latest?.internalDate) || Date.now();
    const unread = msgs.some((m) => m.labelIds?.includes('UNREAD'));

    const previewMsg: InboxMessageItem = {
      id: latest?.id || `gm-${raw.id}`,
      threadId: `gmail:${raw.id}`,
      sender: parsedSender.name,
      senderAddress: parsedSender.address,
      direction:
        lowerMe && parsedSender.address.toLowerCase() === lowerMe ? 'outgoing' : 'incoming',
      body: latest?.snippet || raw.snippet || '(Tap Pull Full Thread to load full email body)',
      ts,
      rfcMessageId: getHeader(latestHeaders, 'Message-ID') || undefined,
    };

    threads.push({
      id: `gmail:${raw.id}`,
      source: 'gmail',
      externalId: raw.id,
      title: subject,
      sender: parsedSender.name,
      senderAddress: parsedSender.address,
      subject,
      snippet: latest?.snippet || raw.snippet || '',
      unread,
      cached: false,
      fullContextLoaded: false,
      updatedAt: ts,
      messages: [previewMsg],
    });
  }

  return threads.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Fetches full message bodies for ONE selected Gmail thread on demand.
 */
export async function fetchFullGmailThread(
  accessToken: string,
  gmailThreadId: string,
  userEmail: string | null
): Promise<InboxThreadRecord> {
  const raw = await gmailFetch<GmailThreadResource>(
    `/threads/${encodeURIComponent(gmailThreadId)}?format=full`,
    accessToken
  );
  const lowerMe = (userEmail || '').toLowerCase();
  const msgs = raw.messages ?? [];
  const firstHeaders = msgs[0]?.payload?.headers;
  const subject = getHeader(firstHeaders, 'Subject') || '(No subject)';

  const parsedMessages: InboxMessageItem[] = msgs.map((m) => {
    const hdrs = m.payload?.headers;
    const senderInfo = parseSender(getHeader(hdrs, 'From'));
    const body = extractBodyText(m.payload) || m.snippet || '(Empty message body)';
    const isMe =
      Boolean(lowerMe && senderInfo.address.toLowerCase() === lowerMe) ||
      Boolean(m.labelIds?.includes('SENT') && !m.labelIds?.includes('INBOX'));
    return {
      id: m.id,
      threadId: `gmail:${raw.id}`,
      sender: senderInfo.name,
      senderAddress: senderInfo.address,
      direction: isMe ? 'outgoing' : 'incoming',
      body,
      ts: Number(m.internalDate) || Date.now(),
      rfcMessageId: getHeader(hdrs, 'Message-ID') || undefined,
      references: getHeader(hdrs, 'References') || undefined,
    };
  });

  // Pick the most recent incoming sender as default reply recipient
  const replyTarget =
    [...parsedMessages].reverse().find((m) => m.direction === 'incoming' && m.senderAddress) ??
    parsedMessages[parsedMessages.length - 1];

  const latest = parsedMessages[parsedMessages.length - 1];

  return {
    id: `gmail:${raw.id}`,
    source: 'gmail',
    externalId: raw.id,
    title: subject,
    sender: replyTarget?.sender || 'Unknown sender',
    senderAddress: replyTarget?.senderAddress || '',
    subject,
    snippet: latest?.body.slice(0, 140) || raw.snippet || '',
    unread: msgs.some((m) => m.labelIds?.includes('UNREAD')),
    cached: true,
    fullContextLoaded: true,
    updatedAt: latest?.ts || Date.now(),
    messages: parsedMessages,
  };
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Sends a confirmed reply on a Gmail thread via Gmail API v1.
 * MUST ONLY be called after explicit user confirmation in the UI.
 */
export async function sendGmailReply(
  accessToken: string,
  params: {
    gmailThreadId: string;
    toAddress: string;
    subject: string;
    bodyText: string;
    inReplyTo?: string;
    references?: string;
  }
): Promise<{ id: string; threadId: string }> {
  const safeTo = sanitizeHeaderValue(params.toAddress);
  if (!safeTo || !safeTo.includes('@')) {
    throw new Error('Valid recipient email address is required.');
  }
  const cleanSubject = sanitizeHeaderValue(params.subject || '(No subject)');
  const replySubject = /^re:/i.test(cleanSubject) ? cleanSubject : `Re: ${cleanSubject}`;

  const headerLines = [
    `To: ${safeTo}`,
    `Subject: ${replySubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
  ];

  if (params.inReplyTo) {
    const cleanReplyId = sanitizeHeaderValue(params.inReplyTo);
    headerLines.push(`In-Reply-To: ${cleanReplyId}`);
    const refs = params.references
      ? `${sanitizeHeaderValue(params.references)} ${cleanReplyId}`
      : cleanReplyId;
    headerLines.push(`References: ${refs}`);
  }

  const rawMime = `${headerLines.join('\r\n')}\r\n\r\n${params.bodyText.trim()}`;
  const encoded = encodeBase64UrlUtf8(rawMime);

  return gmailFetch<{ id: string; threadId: string }>('/messages/send', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      raw: encoded,
      threadId: params.gmailThreadId,
    }),
  });
}

import React from 'react';

interface MarkdownTextProps {
  text: string;
  className?: string;
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-primary break-words">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="font-mono text-mono-sm text-primary bg-surface-container-lowest/85 px-1.5 py-0.5 rounded-sm border border-outline-variant/40 break-all"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export function MarkdownText({ text, className = '' }: MarkdownTextProps) {
  const segments = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className={`flex flex-col gap-gutter-sm min-w-0 max-w-full break-words ${className}`}>
      {segments.map((segment, segIdx) => {
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const inner = segment.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline >= 0 ? inner.slice(0, firstNewline).trim() : '';
          const codeBody = firstNewline >= 0 ? inner.slice(firstNewline + 1).trimEnd() : inner.trim();

          return (
            <div
              key={`code-${segIdx}`}
              className="max-w-full rounded-md bg-surface-container-lowest/90 border border-outline-variant/60 overflow-hidden"
            >
              {lang && (
                <div className="px-gutter-md py-1.5 border-b border-outline-variant/40 bg-surface/60 font-mono text-mono-sm text-outline truncate">
                  {lang}
                </div>
              )}
              <pre className="max-w-full p-gutter-md overflow-x-auto font-mono aether-code-text text-on-surface">
                <code>{codeBody}</code>
              </pre>
            </div>
          );
        }

        const blocks = segment
          .split(/\n{2,}/)
          .map((b) => b.trim())
          .filter(Boolean);

        return blocks.map((block, blockIdx) => {
          const lines = block.split('\n');
          const isList = lines.every((l) => /^[-*]\s+/.test(l.trim()));

          if (isList) {
            return (
              <ul
                key={`ul-${segIdx}-${blockIdx}`}
                className="flex flex-col gap-gutter-xs pl-gutter-md list-disc text-on-surface-variant aether-chat-text min-w-0 max-w-full break-words"
              >
                {lines.map((item, itemIdx) => (
                  <li key={`li-${segIdx}-${blockIdx}-${itemIdx}`} className="text-pretty break-words">
                    {renderInline(item.trim().replace(/^[-*]\s+/, ''), `li-${segIdx}-${blockIdx}-${itemIdx}`)}
                  </li>
                ))}
              </ul>
            );
          }

          if (lines[0].startsWith('### ')) {
            return (
              <h4
                key={`h4-${segIdx}-${blockIdx}`}
                className="font-title text-title-md text-on-surface break-words"
              >
                {renderInline(lines[0].slice(4), `h4-${segIdx}-${blockIdx}`)}
              </h4>
            );
          }

          if (lines[0].startsWith('## ')) {
            return (
              <h3
                key={`h3-${segIdx}-${blockIdx}`}
                className="font-headline text-headline-md text-on-surface break-words"
              >
                {renderInline(lines[0].slice(3), `h3-${segIdx}-${blockIdx}`)}
              </h3>
            );
          }

          return (
            <p
              key={`p-${segIdx}-${blockIdx}`}
              className="font-body aether-chat-text text-on-surface text-pretty whitespace-pre-wrap break-words min-w-0 max-w-full"
            >
              {renderInline(block, `p-${segIdx}-${blockIdx}`)}
            </p>
          );
        });
      })}
    </div>
  );
}

import { lazy, memo, Suspense } from 'react';

// Defer loading the Markdown engine until a completed message needs it.
const CompletedMarkdown = lazy(() => import('./CompletedMarkdown'));

interface MarkdownTextProps {
  text: string;
  className?: string;
  streaming?: boolean;
}

export const MarkdownText = memo(function MarkdownText({ text, className = '', streaming = false }: MarkdownTextProps) {
  if (streaming) return <div className={`aether-chat-text aether-plain-message ${className}`}>{text}</div>;
  return <div className={`aether-chat-text aether-markdown ${className}`}><Suspense fallback={<div className="aether-plain-message">{text}</div>}><CompletedMarkdown text={text} /></Suspense></div>;
});

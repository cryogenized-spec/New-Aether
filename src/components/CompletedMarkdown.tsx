import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const plugins = [remarkGfm];

// Keep the raw text as the source of truth. Only completed messages enter
// the parser; memoization keeps previous messages out of the streaming hot path.
// No raw HTML, automatic remote image loads, or executable code.
const CompletedMarkdown = memo(function CompletedMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={plugins}
      skipHtml
      components={{
        img: ({ alt }) => <span>[Image: {alt || 'attachment'}]</span>,
        a: ({ href, children }) => href
          ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
          : <span>{children}</span>,
        table: ({ children }) => <div className="aether-md-table"><table>{children}</table></div>,
        input: ({ checked }) => <input type="checkbox" checked={Boolean(checked)} disabled readOnly />,
      }}
    >{text}</ReactMarkdown>
  );
});

export default CompletedMarkdown;

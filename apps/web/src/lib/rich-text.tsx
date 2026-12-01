import type { ReactNode } from "react";

function inline(value: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\[[^\]]+\]\((?:https?:\/\/|\/)[^)\s]+\))/g;
  let lastIndex = 0;
  let index = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > lastIndex) parts.push(value.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith("**")) {
      parts.push(<strong key={`${keyPrefix}-b-${index}`}>{token.slice(2, -2)}</strong>);
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        const href = link[2];
        parts.push(
          <a
            key={`${keyPrefix}-a-${index}`}
            href={href}
            className="font-semibold text-[#FF3F6C] underline decoration-[#FF3F6C]/30 underline-offset-2 hover:decoration-[#FF3F6C]"
            {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {link[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    }
    lastIndex = match.index + token.length;
    index += 1;
  }
  if (lastIndex < value.length) parts.push(value.slice(lastIndex));
  return parts;
}

/**
 * CMS copy is plain text with a deliberately small Markdown subset:
 * `##` headings, `-` bullets, `>` quotes, `**bold**` and `[label](href)` links.
 * Everything is rendered as React text, so stored HTML can never be injected.
 */
export function RichText({ content, className = "" }: { content: string | null | undefined; className?: string }) {
  if (!content?.trim()) return null;
  const blocks = content.split(/\r?\n{2,}/).map((block) => block.trim()).filter(Boolean);
  return (
    <div className={`space-y-4 text-[14px] leading-7 text-[#535766] ${className}`}>
      {blocks.map((block, blockIndex) => {
        if (block.startsWith("### ")) {
          return <h3 key={blockIndex} className="pt-2 text-[17px] font-bold text-[#282C3F]">{inline(block.slice(4), `h3-${blockIndex}`)}</h3>;
        }
        if (block.startsWith("## ")) {
          return <h2 key={blockIndex} className="pt-3 text-[21px] font-bold text-[#282C3F]">{inline(block.slice(3), `h2-${blockIndex}`)}</h2>;
        }
        if (block.startsWith("> ")) {
          return (
            <blockquote key={blockIndex} className="border-l-2 border-[#FF3F6C] bg-[#FFF0F4] px-4 py-3 text-[13.5px] text-[#535766]">
              {inline(block.split(/\r?\n/).map((line) => line.replace(/^>\s?/, "")).join(" "), `q-${blockIndex}`)}
            </blockquote>
          );
        }
        const lines = block.split(/\r?\n/);
        if (lines.every((line) => line.trim().startsWith("- "))) {
          return (
            <ul key={blockIndex} className="list-disc space-y-1.5 pl-5">
              {lines.map((line, lineIndex) => (
                <li key={lineIndex}>{inline(line.trim().slice(2), `li-${blockIndex}-${lineIndex}`)}</li>
              ))}
            </ul>
          );
        }
        return <p key={blockIndex}>{inline(lines.join(" "), `p-${blockIndex}`)}</p>;
      })}
    </div>
  );
}

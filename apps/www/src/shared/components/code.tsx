import { codeToTokens } from "shiki";

interface CodeProps {
  code: string;
  syntax: "shellscript" | "typescript" | "python" | "go";
  label: string;
  className?: string;
}

/** Code with the light colours of Visual Studio Code, applied when the page is built. */
export async function Code({ code, syntax, label, className = "" }: CodeProps) {
  const { tokens } = await codeToTokens(code, { lang: syntax, theme: "light-plus" });
  return (
    <pre
      // The code scrolls sideways when it does not fit, also with the keyboard.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      role="group"
      aria-label={label}
      className={`overflow-x-auto font-mono leading-[1.7] [tab-size:4] ${className}`}
    >
      <code>
        {tokens.map((line, index) => (
          <span key={line[0]?.offset ?? `empty-${index}`}>
            {line.map((token) => (
              <span key={token.offset} style={{ color: token.color }}>
                {token.content}
              </span>
            ))}
            {index < tokens.length - 1 && "\n"}
          </span>
        ))}
      </code>
    </pre>
  );
}

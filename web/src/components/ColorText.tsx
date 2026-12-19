import type { ReactNode } from "react";

// PoB's numbered colour escapes (^0..^9), as SimpleGraphic draws them.
const DIGITS: Record<string, string | undefined> = {
  "0": "#000000", "1": "#ff0000", "2": "#00ff00", "3": "#0000ff", "4": "#ffff00",
  "5": "#ff00ff", "6": "#00ffff", "7": undefined, "8": "#b3b3b3", "9": "#666666",
};

/** Text with PoB colour codes (^7, ^xRRGGBB) rendered as coloured spans; ^7 returns to the surrounding colour. */
export function ColorText({ text }: { text?: string | null }) {
  if (!text) return null;
  const parts: ReactNode[] = [];
  let color: string | undefined;
  let i = 0;
  for (const piece of text.split(/(\^x[0-9A-Fa-f]{6}|\^\d)/)) {
    if (/^\^x[0-9A-Fa-f]{6}$/.test(piece)) color = `#${piece.slice(2)}`;
    else if (/^\^\d$/.test(piece)) color = DIGITS[piece[1]];
    else if (piece) parts.push(color ? <span key={i++} style={{ color }}>{piece}</span> : <span key={i++}>{piece}</span>);
  }
  return <>{parts}</>;
}

export const stripColors = (text?: string | null) => (text ?? "").replace(/\^x[0-9A-Fa-f]{6}|\^\d/g, "");

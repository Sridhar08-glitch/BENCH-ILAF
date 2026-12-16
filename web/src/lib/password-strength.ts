// A simple, honest strength hint for the sign-up form. It never blocks anything (the server decides what is accepted):
// it only tells the person how far they are, so the meter and its words stay in step with what the API requires (8 characters).

export type StrengthLevel = "empty" | "weak" | "fair" | "good" | "strong";

export interface Strength {
  /** 0 (nothing typed) to 4 (strong). */
  score: 0 | 1 | 2 | 3 | 4;
  level: StrengthLevel;
}

const LEVELS: StrengthLevel[] = ["empty", "weak", "fair", "good", "strong"];

export function passwordStrength(pw: string): Strength {
  if (!pw) return { score: 0, level: "empty" };
  let score = 1;
  if (pw.length >= 8) score += 1;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 8 && classes >= 2) score += 1;
  // a long passphrase is strong even without symbols
  if ((pw.length >= 12 && classes >= 3) || pw.length >= 16) score += 1;
  const s = Math.min(4, score) as 1 | 2 | 3 | 4;
  return { score: s, level: LEVELS[s] };
}

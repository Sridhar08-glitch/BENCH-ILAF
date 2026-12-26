// Bench, the helper: a small white character with three waving dots (orange, blue, green) and a "bench" label.
// It is only a picture; the face changes with `expr`. The motion stops for people who ask for less movement.
import s from "./bench.module.css";

export type BenchExpression = "idle" | "thinking" | "happy" | "welcome" | "focused";

export function BenchCharacter({ width = 92, height = 106, expr = "idle", label = true }: { width?: number; height?: number; expr?: BenchExpression; /** Show the small "bench" label under the face. */ label?: boolean }) {
  return (
    <svg className={s.svg} data-expr={expr} width={width} height={height} viewBox="0 -8 120 136" style={{ overflow: "visible" }} fill="none" aria-hidden="true" focusable="false">
      <circle className={s.dotO} cx="45" cy="14" r="4.6" fill="#FF6B35" />
      <circle className={s.dotB} cx="60" cy="9" r="4.6" fill="#3B82F6" />
      <circle className={s.dotG} cx="75" cy="14" r="4.6" fill="#10B981" />
      <g className={s.bob}>
        <path d="M26 78C26 105 94 105 94 78Z" fill="#fff" stroke="#0A0A0A" strokeWidth="5" strokeLinejoin="round" />
        <path d="M40 99C40 87 80 87 80 99" fill="#fff" stroke="#0A0A0A" strokeWidth="4.5" strokeLinecap="round" />
        <path d="M24 46C14 46 14 70 24 70" fill="#fff" stroke="#0A0A0A" strokeWidth="5" strokeLinecap="round" />
        <path d="M96 46C106 46 106 70 96 70" fill="#fff" stroke="#0A0A0A" strokeWidth="5" strokeLinecap="round" />
        <rect x="24" y="30" width="72" height="54" rx="26" fill="#fff" stroke="#0A0A0A" strokeWidth="5" />
        <rect x="34" y="39" width="52" height="36" rx="17" fill="#fff" stroke="#0A0A0A" strokeWidth="4.5" />
        <g className={`${s.face} ${s.idle}`}>
          <g className={s.blink}>
            <circle cx="48" cy="55" r="4.2" fill="#0A0A0A" />
            <circle cx="72" cy="55" r="4.2" fill="#0A0A0A" />
          </g>
          <path d="M53 63Q60 69 67 63" stroke="#0A0A0A" strokeWidth="4" strokeLinecap="round" />
        </g>
        <g className={`${s.face} ${s.thinking}`}>
          <circle cx="46" cy="51" r="4" fill="#0A0A0A" />
          <circle cx="70" cy="51" r="4" fill="#0A0A0A" />
          <path d="M55 65L65 63" stroke="#0A0A0A" strokeWidth="4" strokeLinecap="round" />
        </g>
        <g className={`${s.face} ${s.happy}`}>
          <path d="M43 56Q48 50 53 56" stroke="#0A0A0A" strokeWidth="4" strokeLinecap="round" />
          <path d="M67 56Q72 50 77 56" stroke="#0A0A0A" strokeWidth="4" strokeLinecap="round" />
          <path d="M50 61Q60 72 70 61Z" fill="#FF6B35" stroke="#0A0A0A" strokeWidth="3" strokeLinejoin="round" />
        </g>
        <g className={`${s.face} ${s.focused}`}>
          <line x1="42" y1="49" x2="53" y2="51" stroke="#0A0A0A" strokeWidth="3.5" strokeLinecap="round" />
          <line x1="78" y1="49" x2="67" y2="51" stroke="#0A0A0A" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="48" cy="56" r="4" fill="#3B82F6" />
          <circle cx="72" cy="56" r="4" fill="#3B82F6" />
          <path d="M53 65Q60 68 67 65" stroke="#0A0A0A" strokeWidth="4" strokeLinecap="round" />
        </g>
        <g className={`${s.face} ${s.welcome}`}>
          <circle cx="48" cy="55" r="4.5" fill="#10B981" />
          <circle cx="72" cy="55" r="4.5" fill="#10B981" />
          <path d="M51 62Q60 71 69 62" stroke="#0A0A0A" strokeWidth="4" strokeLinecap="round" />
        </g>
      </g>
      {label && (
        <>
          <rect x="26" y="98" width="68" height="22" rx="11" fill="#0A0A0A" />
          <text x="60" y="113" textAnchor="middle" style={{ fontFamily: "var(--font-poppins), Poppins, sans-serif" }} fontWeight="800" fontSize="12.5" fill="#fff" letterSpacing="-0.3">bench</text>
        </>
      )}
    </svg>
  );
}

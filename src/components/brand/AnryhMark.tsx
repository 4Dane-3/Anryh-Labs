/**
 * The Anryh Labs symbol in the text colour around it. This is the small version (8 thick blades), drawn to stay
 * clear at header size; the full one is in docs/brand. Decorative: the name is always written next to it.
 */
export function AnryhMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M88.97 61.55 Q84.2 25.66 149 15.13 Q128.06 42.48 110.35 61.36 Z M119.39 65.02 Q141.39 36.26 194.66 74.64 Q160.51 79.16 134.64 80 Z M138.45 88.97 Q174.34 84.2 184.87 149 Q157.52 128.06 138.64 110.35 Z M134.98 119.39 Q163.74 141.39 125.36 194.66 Q120.84 160.51 120 134.64 Z M111.03 138.45 Q115.8 174.34 51 184.87 Q71.94 157.52 89.65 138.64 Z M80.61 134.98 Q58.61 163.74 5.34 125.36 Q39.49 120.84 65.36 120 Z M61.55 111.03 Q25.66 115.8 15.13 51 Q42.48 71.94 61.36 89.65 Z M65.02 80.61 Q36.26 58.61 74.64 5.34 Q79.16 39.49 80 65.36 Z M78 100 a22 22 0 1 0 44 0 a22 22 0 1 0 -44 0 Z" />
    </svg>
  );
}

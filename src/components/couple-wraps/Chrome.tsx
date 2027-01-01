import Link from "next/link";
import "./page.css";

export const Bow = () => (
  <svg viewBox="0 0 34 24" aria-hidden="true">
    <path d="M17 11C12 1 2 1 3 8C4 14 12 14 17 11C22 1 32 1 31 8C30 14 22 14 17 11C16 16 12 19 12 23M17 11C18 16 22 19 21 22" />
  </svg>
);

export function WrapFooter() {
  return (
    <footer className="cwp-foot">
      <p>Made by Anryh Labs</p>
      <nav aria-label="Footer">
        <Link href="/contact">Help</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </nav>
    </footer>
  );
}

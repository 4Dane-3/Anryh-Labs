import Link from "next/link";
import { AnryhMark } from "@/components/brand/AnryhMark";

/** The homepage's header: thin and white, with one bright button. */
export function HomeHeader() {
  return (
    <header className="hm-head">
      <div>
        <Link href="/" className="hm-mark">
          <AnryhMark />
          anryh labs
        </Link>
        <nav aria-label="main">
          <Link href="/marketing">marketing</Link>
          <Link href="/agencies">for agencies</Link>
          <Link href="/contact">help</Link>
        </nav>
        <Link href="/contact" className="hm-btn hm-btn--lime hm-btn--small">
          talk to us
        </Link>
      </div>
    </header>
  );
}

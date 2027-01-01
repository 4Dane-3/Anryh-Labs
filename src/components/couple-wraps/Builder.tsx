"use client";

import { useEffect, useRef, useState } from "react";
import "./builder.css";

// The builder is plain JavaScript in public/wrap, because it shares its drawing code with the finished pages,
// which load without React. This only gives it a place on the page.
const SRC = "/wrap/src/builder.js";

export function Builder({ price }: { price: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    import(/* turbopackIgnore: true */ /* webpackIgnore: true */ SRC)
      .then((m: { mount: (el: HTMLElement, o: { price: string }) => Promise<void> }) => m.mount(el, { price }))
      .catch((e) => {
        console.error("couple wraps builder failed", e);
        setFailed(true);
      });
  }, [price]);
  return (
    <>
      <div ref={box} className="cw" id="builder" />
      {failed && <p className="cwp-fail">The builder didn’t load. Refresh the page, or try another browser. Private windows can block it.</p>}
    </>
  );
}

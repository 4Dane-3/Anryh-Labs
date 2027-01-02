"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const KEY = "couple-wraps-order"; // shared with public/wrap/src/builder.js

/** The private link, with copy and share. Also tells the builder in this browser that the page is paid for. */
export function ShareLink({ link, id }: { link: string; id: string }) {
  const [said, setSaid] = useState("");
  const canShare = useSyncExternalStore(
    () => () => {},
    () => typeof navigator.share === "function",
    () => false,
  );
  useEffect(() => {
    try {
      const order = JSON.parse(localStorage.getItem(KEY) || "{}");
      if (order.id === id) localStorage.setItem(KEY, JSON.stringify({ ...order, paid: true, link }));
    } catch {
      // Private windows can refuse storage; the link still works
    }
  }, [id, link]);
  return (
    <div className="cwp-link">
      <a href={link} target="_blank" rel="noreferrer">
        {link.replace(/^https?:\/\//, "")}
      </a>
      <div>
        <button
          type="button"
          className="cwp-btn"
          onClick={() =>
            navigator.clipboard.writeText(link).then(
              () => setSaid("Copied"),
              () => setSaid("Press and hold the link to copy it"),
            )
          }
        >
          Copy link
        </button>
        {canShare && (
          <button type="button" className="cwp-btn cwp-btn--line" onClick={() => navigator.share({ title: "For you", url: link }).catch(() => {})}>
            Send it
          </button>
        )}
      </div>
      <p role="status">{said}</p>
    </div>
  );
}

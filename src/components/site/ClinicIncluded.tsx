import { CLINIC_COVERED, CLINIC_NOT_COVERED } from "@/lib/clinic-offer";
import "@/components/site/content.css";

/** What a clinic gets and what stays with them. No prices: those are for the sales call. */
export function ClinicIncluded() {
  return (
    <ul className="cx-verts">
      <li>
        <b>included</b>
        <ul>
          {CLINIC_COVERED.map((c) => (
            <li key={c.title}>
              {c.title}: {c.text}
            </li>
          ))}
        </ul>
      </li>
      <li>
        <b>not included</b>
        <ul>
          {CLINIC_NOT_COVERED.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </li>
    </ul>
  );
}

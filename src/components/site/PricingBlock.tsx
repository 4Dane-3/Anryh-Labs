import { CLINIC_COVERED, CLINIC_INBOUND_MONTHLY, CLINIC_MIN_AD_SPEND, CLINIC_MONTHLY, CLINIC_NOT_COVERED, SETUP_FEE, usd } from "@/lib/pricing";
import "@/components/site/content.css";

/** What a clinic pays, what that covers, and what it doesn't. */
export function ClinicPricing() {
  return (
    <div className="cx-covers">
      <div className="cx-setups">
        <div className="cx-setup">
          <p className="cx-setup__who">every month</p>
          <p className="cx-setup__fee">{usd(CLINIC_MONTHLY)}</p>
          <p>flat, with no contract. plus a one-time {usd(SETUP_FEE)} setup fee, paid with your first month.</p>
        </div>
        <div className="cx-setup">
          <p className="cx-setup__who">your ad spend, separate</p>
          <p className="cx-setup__fee">{usd(CLINIC_MIN_AD_SPEND)}+</p>
          <p>a month, billed by meta straight to your clinic&apos;s own card.</p>
        </div>
      </div>
      <div>
        <h3>included</h3>
        <ul className="cx-list">
          {CLINIC_COVERED.map((c) => (
            <li key={c.title}>
              <b>{c.title}:</b> {c.text}
            </li>
          ))}
        </ul>
        <h3>optional</h3>
        <ul className="cx-list">
          <li>
            <b>emma on your phones:</b> {usd(CLINIC_INBOUND_MONTHLY)} a month. she answers the calls your front desk misses, or all of them.
          </li>
        </ul>
        <h3>not included</h3>
        <ul className="cx-list">
          {CLINIC_NOT_COVERED.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

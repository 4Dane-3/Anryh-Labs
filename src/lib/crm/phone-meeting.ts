import { displayPhone, usPhone } from "@/lib/booking/call";

// An appointment held over the phone: we call the client. Its meeting link is their number as a tel: link,
// "tel:+13125550100" or with an extension "tel:+13125550100;ext=12". Pure.

/** The link for a number as someone typed it, or null when it isn't a phone number. */
export function phoneLink(input: string): string | null {
  const m = input.trim().match(/^(.*?)(?:[\s,]*(?:x|ext\.?|extension)\s*(\d{1,7}))?$/i);
  if (!m || /[^\d\s().+-]/.test(m[1])) return null;
  const digits = m[1].replace(/\D/g, "");
  const number = m[1].trim().startsWith("+") && !digits.startsWith("1") ? (digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null) : usPhone(m[1]);
  return number && `tel:${number}${m[2] ? `;ext=${m[2]}` : ""}`;
}

/** The number we'll call, to show people; null when the meeting isn't a phone call. */
export function meetingPhone(url: string | null | undefined): string | null {
  const m = url?.match(/^tel:(\+\d+)(?:;ext=(\d+))?$/);
  if (!m) return null;
  return `${/^\+1\d{10}$/.test(m[1]) ? displayPhone(m[1]) : m[1]}${m[2] ? ` ext. ${m[2]}` : ""}`;
}

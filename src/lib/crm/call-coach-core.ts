// The objection coach on CRM calls, the parts both the browser and the server use.

export const PLAYBOOK_MIGRATION = "20270119000000_crm_objection_playbook.sql";
export const MAX_PLAYBOOK = 10_000;

/**
 * Anryh Labs' answers, from docs/sales/clinic-cold-call-script.md: change them together. No prices here, so the coach
 * never quotes one that's out of date.
 */
export const CLINIC_PLAYBOOK = `GOAL
A 15-minute video call with the owner or surgeon: a day, a time and their email. Then ask what they use to book consultations.

WHAT WE DO
We run Facebook and Instagram ads for hair transplant clinics, under the clinic's own name. When someone asks about a consultation, Emma, our AI assistant, calls them within about a minute, between 8am and 8pm their time. She checks they're 18 or over, asks a few questions and books a free consultation onto the clinic's calendar.
- The clinic owns the ad account and pays Facebook directly, at least $2,000 a month. Below that, Facebook doesn't get enough to learn from.
- They approve every ad before it runs, and see spend, bookings and every call live.
- Emma says she's an AI. She never comments on anyone's hair, quotes prices or gives medical advice.

OBJECTIONS

"We're booked out"
Say: That's great. How far out is the surgeon booked?
Tip: If it's weeks, people go to whoever can see them sooner. When they're busy, they can pause.

"We get patients from referrals and Google"
Say: Those are your best patients. This is for people who've thought about it for a year but aren't searching yet. It adds to referrals. Worth 15 minutes to see how?
Tip: Never knock what already works. It's on top, not instead.

"We already have an agency" / "I get these calls all the time"
Say: I bet you get a few a week. When someone asks about a consultation today, who calls them, and how fast?
Tip: Don't knock the agency. Speed is the gap: people ask three clinics the same night and usually book with the first to call.

"I've been burned by marketing before"
Say: Yeah, a lot of clinics have. What happened last time?
Tip: Let them talk. Then answer that exact thing, not a general pitch.

"Our leads are tire-kickers"
Say: How long does it usually take before someone calls them back?
Tip: People cool off in a day or two. Emma calls in about a minute and asks when they're thinking of doing it.

"Can you guarantee patients?"
Say: Nobody honest can. What I can show you is every number, live, in your own ad account. Want to see it on a quick call?
Tip: Never promise patients or results.

"Do you have results or other clinics?"
Say: We're newer with clinics, so I won't throw made-up numbers at you. Want Emma to call you right now, so you hear what your patients would?
Tip: Straight honesty wins here. Then ask for the 15 minutes.

"How much is it?"
Say: It depends on how many consultations you want a month, because that sets the ad budget. How many more could the surgeon see?
Tip: Take their number to the meeting. If they push again, give the ad budget and say you'll go through our part on the call.

"That's a lot of ad spend"
Say: I get it. What's one procedure worth to the clinic?
Tip: Compare the budget with their number, not ours.

"Just send me some info"
Say: Happy to. It won't mean much without your numbers though. How's Thursday at 3 for 15 minutes?
Tip: Get the email either way, and ask what they'd want to see in it.

"I'm busy" / "Not a good time"
Say: No problem, I caught you in the middle of something. Is tomorrow morning or afternoon better for two minutes?
Tip: Keep it short. Leave with a time, not "I'll call later".

"Not interested"
Say: No worries. Out of curiosity, is that because the calendar's full, or because you've tried something like this before?
Tip: Ask once. If it's still no, thank them and move on.

"I don't want a robot talking to my patients"
Say: Fair. She's upfront that she's an AI, and her only job is booking the consultation. Want to hear her yourself first?
Tip: Anyone who wants a person gets passed to their team.

"The doctor isn't available" / "I'm not the one who decides"
Say: No problem. Who looks after where new patients come from, the doctor or a practice manager? When's a good time to catch them?
Tip: Be friendly to the front desk. Get a name and a time.

"I need to talk to my partner"
Say: Makes sense. Would it help to have them on the call? What day are you both in?
Tip: Book the call with both of them on it.`;

/** What another agency starts from. It knows nothing about what they sell until they write it in. */
export const BLANK_PLAYBOOK = `GOAL
A short meeting: a day, a time and their email.

WHAT WE DO
(Write what you sell, who it's for, and the facts the coach may use. It won't make any up.)

OBJECTIONS

"Not interested"
Say: No worries. Out of curiosity, is that because you're happy with what you have, or have you tried something like this before?
Tip: Ask once. If it's still no, thank them and move on.

"We already have someone"
Say: Good, so it matters to you. What do you wish they did better?
Tip: Don't knock them. Find the gap.

"Just send me some info"
Say: Happy to. What would you need to see in it to decide?
Tip: Get the email, then ask for a short meeting.

"I'm busy"
Say: No problem. Is tomorrow morning or afternoon better for two minutes?
Tip: Leave with a time.

"How much is it?"
Say: It depends on what you need. Can I ask you two quick questions?
Tip: Learn what they need before the number.

"I need to think about it"
Say: Of course. What's the main thing you're weighing up?
Tip: Find what's behind it, and answer that.`;

export const builtInPlaybook = (home: boolean) => (home ? CLINIC_PLAYBOOK : BLANK_PLAYBOOK);

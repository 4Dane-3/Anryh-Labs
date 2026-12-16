// What a hair transplant clinic gets from us, as the site says it. Prices stay off the site: they're for the sales call.

export const CLINIC_COVERED = [
  { title: "your ads, run every day", text: "migz ai reads the results several times a day, moves budget to the ads that book, pauses the ones that don't and launches fresh ads every two weeks." },
  { title: "videos and images, made for you", text: "built around your surgeon, your credentials and your offer. you approve every video before it runs." },
  { title: "emma", text: "calls every inquiry within about a minute between 8am and 8pm their time, books the consultation and calls back the ones who miss her." },
  { title: "your booking page", text: "on your own web address, in your clinic's fonts and colours, with confirmations and reminders." },
  { title: "a live dashboard", text: "spend, bookings and cost per booked consultation, and every change migz ai made and why." },
] as const;

export const CLINIC_NOT_COVERED = [
  "the ad spend itself, which meta bills to your card. we never touch it or take a cut",
  "the consultation, the procedure and any medical advice, which stay with your team",
  "any promised number of consultations or patients. nobody can honestly promise one",
];

import { HOW_IT_ADDS_UP, PRICING_SUMMARY, RATES_IN_WORDS, ROOFING_PRICING_SUMMARY, SETUP_FEE, usd } from "@/lib/pricing";
import type { Faq } from "@/lib/seo/insurance-types";

// Questions answered on the home page (clinics, no prices) and the old pricing page (existing insurance and roofing clients) (and in the structured data beside them).
// Each answer opens with the answer, in plain words, so it reads well alone.

export const HOME_FAQS: Faq[] = [
  {
    q: "what is anryh labs?",
    a: "anryh labs fills consultation calendars for hair transplant clinics with meta (facebook and instagram) ads. migz ai, our ai media buyer, makes the ads and runs them every day, and emma, our ai assistant, calls every inquiry within about a minute to book the consultation.",
  },
  {
    q: "do you work with more than one clinic in a city?",
    a: "no. we partner with one hair transplant clinic per city. once we work together, we don't take on another clinic in your city, so you never compete with another client of ours.",
  },
  {
    q: "is emma a real person?",
    a: "no, she's an ai voice assistant, and she says so. she never comments on anyone's hair, never quotes prices, never gives medical advice and never says whether someone is a candidate. that's left to your surgeon, and anyone who wants a person is passed to your team.",
  },
  {
    q: "what happens when someone inquires at night?",
    a: "emma calls between 8am and 8pm their time. anyone who inquires later gets a call first thing in the morning, and your booking page takes bookings at any hour.",
  },
  {
    q: "can the ads show before-and-after photos?",
    a: "no, and that's on purpose. meta's health ad rules don't allow before-and-after photos or promised results, and breaking them can get an ad account shut down. our ads lead with your surgeon, your credentials and your free consultation instead.",
  },
  {
    q: "do we have to film anything?",
    a: "no. one good photo of your surgeon is enough to start, and any clips you have of the clinic help. you approve every video before it runs.",
  },
  {
    q: "whose ad account is it?",
    a: "yours. the ads run in your clinic's own meta ad account, you see every charge there, and you can remove our access at any time. we never need your password.",
  },
  {
    q: "can emma answer our phones too?",
    a: "yes, as an add-on. she can take only the calls your front desk misses, or all of them. she books new patients, takes messages for existing ones and emails you a summary of every call.",
  },
  {
    q: "how soon can we be live?",
    a: "usually within a few business days. what sets the pace is sharing your meta access, adding one dns record for your booking page and approving your videos.",
  },
  {
    q: "do you guarantee a number of patients?",
    a: "no. nobody can honestly promise that, because results depend on your city, your offer and your consultations. what we do is keep testing new ads, put the budget behind the ones that book, and call every inquiry fast.",
  },
];

export const PRICING_FAQS: Faq[] = [
  { q: "how much does anryh labs cost?", a: `roofing companies: ${ROOFING_PRICING_SUMMARY} life insurance agents: ${PRICING_SUMMARY}` },
  { q: "what does it cost a roofing company?", a: ROOFING_PRICING_SUMMARY },
  {
    q: "how is the percentage worked out?",
    a: `we keep ${RATES_IN_WORDS}. the fee is kept from each amount you add, and the remainder goes to your ad budget. ${HOW_IT_ADDS_UP}`,
  },
  {
    q: "what does the percentage cover?",
    a: "operations, creative generation and automation. that means the setup and daily monitoring of your campaign, the image and video ads migz ai makes (including what it costs to generate them), and migz ai running the campaign itself. there are no separate charges for any of those.",
  },
  {
    q: "what is not included?",
    a: "your licensing and carrier appointments, your state's advertising rules, and any promise of leads or sales. you also still need an active meta ad account.",
  },
  {
    q: "what is the setup fee for?",
    a: `${usd(SETUP_FEE)} once, at the start (roofing companies pay it with their first month of migz ai): connecting your meta ad account and page, building your first campaign, your instant form and booking page, and getting the first ads live.`,
  },
  {
    q: "can i stop at any time?",
    a: "yes. there is no monthly fee or contract. stop adding funds and the campaign winds down, and you can ask for your unused ad balance back by email, less anything already spent or owed.",
  },
];

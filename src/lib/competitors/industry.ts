// The industry a competitor research run is for. Everything that used to say "roofer" reads it from here:
// what to search on Google Maps, which listings count as competitors, who the harsh buyer is, what the ads
// offer and may never claim. Presets for the industries we sell to; any other industry typed in gets a
// sensible generic profile built from its name. Pure: the admin page reads it too.
import { clinicCopyProblem, roofingCopyProblem, type Vertical } from "@/lib/verticals";

export type Industry = {
  /** What staff picked or typed, e.g. "Roofing" or "Med spa" */
  label: string;
  /** "a roofing company" in a sentence */
  business: string;
  /** One of them, and several: "roofer", "roofers" */
  pro: string;
  pros: string;
  /** Google Maps searches for competitors */
  searches: string[];
  /** A Maps category matching any of these words counts as a competitor (empty: keep every listing) */
  categories: string[];
  /** Words dropped when comparing business names ("Rock Roofing" ≈ "Rock") */
  nameWords: string[];
  /** Who the buyer is, and what they need */
  customer: string;
  need: string;
  /** Site paths worth reading for services and offers */
  pageWords: string[];
  /** The free first step the ads offer, and what happens after the call back */
  offer: (leadGoal?: string | null) => string;
  nextStep: (leadGoal?: string | null) => string;
  /** Claims these ads must never make, on top of the shared banned words */
  never: string;
  /** A keyword line example, for the writer */
  keywordExample: (city: string) => string;
  /** The industry's own copy rules (Meta/Google special categories), null when fine */
  copyProblem: (text: string) => string | null;
};

const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);

const ROOFING: Industry = {
  label: "Roofing",
  business: "a roofing company",
  pro: "roofer",
  pros: "roofers",
  searches: ["roofing contractor", "roofer"],
  categories: ["roof", "contractor", "construction", "exterior", "gutter", "siding"],
  nameWords: ["roofing", "roofer", "roofers", "contractor", "contractors", "exteriors"],
  customer: "homeowner",
  need: "roof work",
  pageWords: ["roof", "replace", "repair", "storm", "hail", "insurance", "gutter", "siding"],
  offer: (g) => `a free ${g === "quote" ? "quote" : "roof inspection"}`,
  nextStep: (g) => (g === "quote" ? "the visit to measure" : "the free inspection"),
  never: "a free roof, insurance paying, financing or a deductible",
  keywordExample: (city) => `Roof replacement in ${city}`,
  copyProblem: roofingCopyProblem,
};

const HAIR_CLINIC: Industry = {
  label: "Hair transplant clinic",
  business: "a hair transplant clinic",
  pro: "hair transplant clinic",
  pros: "hair transplant clinics",
  searches: ["hair transplant clinic", "hair restoration"],
  categories: ["hair", "transplant", "restoration", "clinic", "surgeon", "cosmetic", "dermatolog", "medical"],
  nameWords: ["hair", "transplant", "restoration", "clinic", "clinics", "institute", "center", "centre"],
  customer: "person thinking about a hair transplant",
  need: "a hair transplant consultation",
  pageWords: ["hair", "transplant", "fue", "dhi", "restoration", "results", "before", "price", "cost", "procedure"],
  offer: () => "a free consultation",
  nextStep: () => "the free consultation",
  never: "guaranteed results, before-and-after promises, pain-free, permanent, or anything about a person's hair loss or appearance",
  keywordExample: (city) => `Hair transplant in ${city}`,
  copyProblem: clinicCopyProblem,
};

const INSURANCE: Industry = {
  label: "Life insurance",
  business: "an independent life insurance agent",
  pro: "life insurance agent",
  pros: "life insurance agents",
  searches: ["life insurance agent", "insurance agency"],
  categories: ["insurance", "agent", "agency", "financial"],
  nameWords: ["insurance", "agency", "agent", "financial", "group", "services"],
  customer: "family looking at life insurance",
  need: "life insurance",
  pageWords: ["life", "insurance", "term", "whole", "final", "expense", "mortgage", "quote", "coverage"],
  offer: () => "a free quote",
  nextStep: () => "the call to go over options",
  never: "guaranteed approval, specific rates or prices, \"no medical exam\" unless proven, or anything about a person's health, age or finances",
  keywordExample: (city) => `Life insurance agent in ${city}`,
  copyProblem: () => null,
};

/** Roofing: the default when nothing else is known (older runs, tests). */
export const DEFAULT_INDUSTRY = ROOFING;

const PRESETS: Record<Vertical, Industry> = { roofing: ROOFING, hair_clinic: HAIR_CLINIC, insurance: INSURANCE };
/** The choices offered in the admin page; anything else can be typed. */
export const INDUSTRY_CHOICES = [ROOFING.label, HAIR_CLINIC.label, INSURANCE.label];

/** A generic profile for an industry we have no preset for, from its name ("Plumbing", "Med spa"). */
export function customIndustry(label: string): Industry {
  const name = label.trim().replace(/\s+/g, " ").slice(0, 60) || "Local business";
  const lower = name.toLowerCase();
  const w = words(name);
  return {
    label: name,
    business: `a ${lower} business`,
    pro: `${lower} business`,
    pros: `${lower} businesses`,
    searches: [lower, `${lower} near me`],
    categories: w,
    nameWords: [...w, "company", "services", "group", "pros"],
    customer: `customer looking for ${lower}`,
    need: lower,
    pageWords: [...w, "service", "pricing", "price", "cost"],
    offer: (g) => `a free ${g === "quote" ? "quote" : "consultation"}`,
    nextStep: (g) => (g === "quote" ? "the quote" : "the free consultation"),
    never: "guarantees or results with no proof, prices not on their site, or anything about the customer's personal situation",
    keywordExample: (city) => `${name} in ${city}`,
    copyProblem: () => null,
  };
}

/** The industry for a run: what staff typed, else the client's own business type. */
export function industryFor(label: string | null | undefined, vertical: string | null | undefined): Industry {
  const typed = (label ?? "").trim();
  if (typed) {
    const preset = Object.values(PRESETS).find((p) => p.label.toLowerCase() === typed.toLowerCase());
    return preset ?? customIndustry(typed);
  }
  return PRESETS[vertical as Vertical] ?? ROOFING;
}

/** The Google ad's display path (15 characters each): "roof/replacement", "hair/transplant". */
export function displayPath(ind: Industry): { path1: string; path2: string } {
  if (ind === DEFAULT_INDUSTRY) return { path1: "roof", path2: "replacement" };
  const [a, b] = ind.searches[0].toLowerCase().replace(/[^a-z ]/g, "").split(" ").filter(Boolean);
  return { path1: (a ?? "services").slice(0, 15), path2: (b ?? "free-quote").slice(0, 15) };
}

/** The default to show in the industry box for a client. */
export const defaultIndustryLabel = (vertical: string | null | undefined) => (PRESETS[vertical as Vertical] ?? customIndustry("")).label;

const rx = (list: string[]) => new RegExp(list.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
/** True when a Maps category looks like this industry. */
export const categoryMatches = (ind: Industry, category: string) => !ind.categories.length || rx(ind.categories).test(category);
/** True when a site path is about the services. */
export const serviceLink = (ind: Industry, path: string) => rx([...ind.pageWords, "service"]).test(path);

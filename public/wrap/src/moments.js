/* The building blocks a page is made of. The editor reads this list to know which boxes to show. */
export const effects = { petals: "Falling petals", snow: "Snow", stars: "Shooting stars", fireflies: "Fireflies", fireworks: "Fireworks", bubbles: "Bubbles", hearts: "Floating hearts", rain: "Rain", confetti: "Confetti", none: "Nothing" };
export const finales = { fireworks: "Fireworks", petals: "Petals", confetti: "Confetti", hearts: "Hearts", photos: "Photo and meme pile", everything: "Photo pile, then fireworks" };
export const moments = {
  cover: { label: "Opening", note: "A bow to untie", fixed: "first", text: ["Greeting", "Small line"], button: "Under the bow", start: { text: "Hi you", sub: "I made you something.", button: "untie me" } },
  garden: { label: "Garden", note: "Flowers grow around your photos", photos: 6, text: ["Big line", "Small line"], start: { text: "It started small.", sub: "Then it kept growing." } },
  walk: { label: "Walk", note: "Your two animals stroll past", photos: 6, text: ["Big line", "Small line"], start: { text: "Everywhere we wandered", sub: "I'd walk it all again." } },
  pond: { label: "Pond", note: "Frogs hop between lily pads", photos: 6, text: ["Big line", "Small line"], start: { text: "I'd jump at any plan", sub: "if you were in it." } },
  sky: { label: "Big photo", note: "One photo with weather or fireworks", photos: 1, effect: true, text: ["Big line", "Small line"], start: { text: "This one.", sub: "I keep coming back to this one.", effect: "stars" } },
  numbers: { label: "Our numbers", note: "Your year, counted", text: ["Heading"], stats: true, start: { text: "Our year in numbers", stats: [["212", "days we talked"], ["48", "coffees, mostly iced"], ["3", "times you were right"]] } },
  letter: { label: "Letter", note: "A longer note, in your words", text: ["Heading", "Sign off"], long: true, start: { text: "Before you scroll on", body: "I'm better at making things than saying them, so I made this. Thank you for this year. I liked my days more when you were in them.", sub: "Always, me" } },
  clip: { label: "Video", note: "A short clip with words under it", photos: 1, video: true, text: ["Big line", "Small line"], start: { text: "Watch this bit.", sub: "My favorite few seconds." } },
  heart: { label: "Photo heart", note: "Every photo, hung in a heart", text: ["Big line", "Small line"], start: { text: "This was us.", sub: "Every piece has you in it." } },
  booth: { label: "Photo booth", note: "The silly ones, in strips", photos: 8, text: ["Big line"], start: { text: "The real us" } },
  question: { label: "The ending", note: "A question, a button, a surprise", fixed: "last", text: ["Your question"], button: "Button", ending: true, start: { text: "Will you be mine?", button: "Yes", after: "Best answer ever.", finale: "fireworks" } }
};

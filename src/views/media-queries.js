// What the device prefers: less motion, a touch screen, dark mode.

export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
export const coarsePointer = window.matchMedia("(pointer: coarse)");

export const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

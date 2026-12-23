// What the device prefers: less motion, a touch screen, dark mode.

export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
export const coarsePointer = window.matchMedia("(pointer: coarse)");

export const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

/**
 * A phone: a small screen worked by a finger. Never a computer, whose mouse
 * leaves it out however narrow its window or a split pane is. The second half
 * is a phone on its side.
 */
export const phone = window.matchMedia("(pointer: coarse) and (hover: none) and (max-width: 640px), (pointer: coarse) and (hover: none) and (max-height: 500px)");

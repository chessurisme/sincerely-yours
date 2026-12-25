// What the device prefers: less motion, a touch screen, dark mode.

export const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
export const coarsePointer = window.matchMedia("(pointer: coarse)");

export const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

/**
 * The computer's layout (tabs, panes, the panel at the side): a big screen, or a
 * window down to 700px wide worked by a mouse. A phone on its side is that wide
 * too, but has no mouse. The same words head the CSS (tests/layout-switch.test.js).
 */
export const computer = window.matchMedia("(min-width: 1024px), (min-width: 700px) and (hover: hover) and (pointer: fine)");

/**
 * A phone: a small screen worked by a finger. Never a computer, whose mouse
 * leaves it out however narrow its window or a split pane is. The second half
 * is a phone on its side.
 */
export const phone = window.matchMedia("(pointer: coarse) and (hover: none) and (max-width: 640px), (pointer: coarse) and (hover: none) and (max-height: 500px)");

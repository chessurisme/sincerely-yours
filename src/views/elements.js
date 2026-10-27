// Elements the whole app uses: the home screen, its thread, search and avatar, and the lock wall.
import { $, $$ } from "./dom.js";

export const app = $("#app");
export const home = $("#home");
export const thread = $("#thread");
export const threadInner = $("#thread-inner");
export const searchWrap = $("#search-wrap");
export const searchInput = $("#search");
export const searchClear = $("#search-clear");
// Home and the shelf each have the avatar in their bar.
export const avatarImgs = $$(".avatar__img");
export const avatarLetters = $$(".avatar__letter");

export const lockWall = $("#lock-wall");
export const lockUnlock = $("#lock-unlock");

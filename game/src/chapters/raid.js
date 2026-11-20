/**
 * Chapter 7 (story position 4, between «ليلة سهيل» and «حقّ الملح») — «الفزعة», the raid (docs/EXCITEMENT.md §3). STUB from the
 * phase-2 scaffold: one beat that ends at once, so the story flows through it until the raid group writes it (L2 at first light
 * after the wolf night: alarm, pursuit, the rifle, melee at the wadi, the duel, the return). Owner: group p2_raid.
 */
import { LEVELS } from './levels.js';

export default {
  stub: true,                                           // remove when the chapter is written: until then it is skipped and not listed
  id: 'raid', index: 7, assets: 'combat', level: LEVELS.jal, sky: 'dawn', lst: undefined,
  survival: { thirst: 100, sips: 0, drain: false },
  beats: [
    { id: 'r_stub', enter() {}, async run() {} },
  ],
};

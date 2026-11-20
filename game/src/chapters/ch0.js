/**
 * Chapter 6 (story position 0) — the cold open «الافتتاحية» (docs/EXCITEMENT.md §1 row 0). STUB from the phase-2 scaffold:
 * one beat that ends at once, so the story flows through it until the opening group writes it (L3 at night, the walk under six
 * rifles, «وقّف!», title, «قبل ثلاث ليالٍ…»). Owner: group p2_opening.
 */
import { LEVELS } from './levels.js';

export default {
  stub: true,                                           // remove when the chapter is written: until then it is skipped and not listed
  id: 'ch0', index: 6, assets: 'coldopen', level: LEVELS.haya, sky: 'night', lst: undefined,
  survival: { thirst: 100, sips: 0, drain: false },
  beats: [
    { id: 'c0_stub', enter() {}, async run() {} },
  ],
};

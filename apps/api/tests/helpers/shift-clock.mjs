/**
 * Test helper (demo seed check in CI): moves the JS clock forward by SHIFT_DAYS days, so the demo
 * seed can be run "on" every day of the week. Load with: node --import ./shift-clock.mjs script.js
 */
const offset = Number(process.env.SHIFT_DAYS || 0) * 86_400_000;
const RealDate = Date;
class ShiftedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }
  static now() {
    return RealDate.now() + offset;
  }
}
globalThis.Date = ShiftedDate;

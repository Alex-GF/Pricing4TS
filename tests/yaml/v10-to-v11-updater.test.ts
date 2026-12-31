import assert from "assert";
import v10Tov11Updater from "../../src/server/utils/version-updaters/v10-to-v11/v10-to-v11-updater";

describe("Pricing2Yaml 1.0 to 1.1 date migration", () => {
  // Run with TZ=Europe/Madrid to catch local midnight rolling back a day in UTC.
  for (const { day, month, year, createdAt } of [
    { day: 1, month: 1, year: 2024, createdAt: "2024-01-01" },
    { day: 29, month: 2, year: 2024, createdAt: "2024-02-29" },
    { day: 29, month: 6, year: 2024, createdAt: "2024-06-29" },
  ]) {
    it(`preserves the calendar date ${createdAt}`, () => {
      const updated = v10Tov11Updater({ version: "1.0", day, month, year });
      assert.deepStrictEqual(updated, { version: "1.1", createdAt });
    });
  }
});

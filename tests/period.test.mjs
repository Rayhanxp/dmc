// Unit test: overview periods (src/lib/period.ts) and exact percentages (src/lib/money.ts). Run: npm run test:unit.
import { daysInclusive, daysSince, dhakaToday, isIsoDate, minusYear, resolvePeriod, weekStart } from "../src/lib/period.ts";
import { percentChange, percentOf } from "../src/lib/money.ts";
import { axisLabel, barPx, chartScale } from "../src/lib/chart-scale.ts";

let passed = 0, failed = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passed++;
  else { failed++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
};

// daysSince (30-day reversal warning): calendar days in Asia/Dhaka.
eq("daysSince same Dhaka day", daysSince("2026-12-14T03:00:00Z", "2026-12-14"), 0);
eq("daysSince 18:00Z counts as next Dhaka day", daysSince("2026-12-13T18:00:00Z", "2026-12-14"), 0);
eq("daysSince 17:59Z is the day before", daysSince("2026-12-13T17:59:00Z", "2026-12-14"), 1);
eq("daysSince 31 days", daysSince("2026-11-13T06:00:00Z", "2026-12-14"), 31);
eq("daysSince across a year", daysSince("2025-12-14T06:00:00+06:00", "2026-12-14"), 365);
eq("daysSince null", daysSince(null, "2026-12-14"), null);
eq("daysSince bad", daysSince("nope", "2026-12-14"), null);

// Dhaka day boundary: 17:59Z is 23:59 in Dhaka (same day), 18:00Z is the next day.
eq("dhakaToday 17:59Z", dhakaToday(Date.UTC(2026, 11, 31, 17, 59)), "2026-12-31");
eq("dhakaToday 18:00Z = next day", dhakaToday(Date.UTC(2026, 11, 31, 18, 0)), "2027-01-01");

eq("valid date", isIsoDate("2026-02-28"), true);
eq("30 Feb rejected", isIsoDate("2026-02-30"), false);
eq("leap day 2028", isIsoDate("2028-02-29"), true);
eq("garbage rejected", isIsoDate("2026-1-1"), false);
eq("non-string rejected", isIsoDate(undefined), false);

eq("minusYear plain", minusYear("2026-12-14"), "2025-12-14");
eq("minusYear 29 Feb → 28 Feb", minusYear("2028-02-29"), "2027-02-28");
eq("daysInclusive same day", daysInclusive("2026-12-14", "2026-12-14"), 1);
eq("daysInclusive year", daysInclusive("2026-01-01", "2026-12-31"), 365);

// 2026-12-14 is a Monday → week started Saturday 12 Dec. A Saturday is its own start; Friday goes back 6 days.
eq("weekStart Monday", weekStart("2026-12-14"), "2026-12-12");
eq("weekStart Saturday", weekStart("2026-12-12"), "2026-12-12");
eq("weekStart Friday", weekStart("2026-12-18"), "2026-12-12");
eq("weekStart crosses a month", weekStart("2026-12-01"), "2026-11-28");

const T = "2026-12-14";
eq("default = year", resolvePeriod({}, T), { key: "year", from: "2026-01-01", to: T, prevFrom: "2025-01-01", prevTo: "2025-12-14", year: 2026 });
eq("unknown key = year", resolvePeriod({ p: "decade" }, T).key, "year");
eq("today", [resolvePeriod({ p: "today" }, T).from, resolvePeriod({ p: "today" }, T).to], [T, T]);
eq("week", [resolvePeriod({ p: "week" }, T).from, resolvePeriod({ p: "week" }, T).to], ["2026-12-12", T]);
eq("month", resolvePeriod({ p: "month" }, T).from, "2026-12-01");
eq("custom ok", resolvePeriod({ p: "custom", from: "2025-07-01", to: "2026-06-30" }, T),
  { key: "custom", from: "2025-07-01", to: "2026-06-30", prevFrom: "2024-07-01", prevTo: "2025-06-30", year: 2026 });
eq("custom: to in the future becomes today", resolvePeriod({ p: "custom", from: "2026-11-01", to: "2027-03-01" }, T).to, T);
const bad = resolvePeriod({ p: "custom", from: "2026-12-10", to: "2026-12-01" }, T);
eq("custom: from > to falls back to year, flagged", [bad.key, bad.from, bad.invalid], ["year", "2026-01-01", true]);
eq("custom: missing date is invalid", resolvePeriod({ p: "custom", from: "2026-12-10" }, T).invalid, true);
eq("custom: impossible date is invalid", resolvePeriod({ p: "custom", from: "2026-02-30", to: "2026-03-01" }, T).invalid, true);
eq("custom: more than ten years is invalid", resolvePeriod({ p: "custom", from: "2000-01-01", to: "2026-01-01" }, T).invalid, true);
eq("custom: both in the future → from > today → invalid", resolvePeriod({ p: "custom", from: "2027-01-01", to: "2027-02-01" }, T).invalid, true);

// Percentages: exact, one decimal, half away from zero.
eq("percentOf 37.8", percentOf("3358700", "8877500"), "37.8");
eq("percentOf 100", percentOf("5", "5"), "100.0");
eq("percentOf 0 of x", percentOf("0", "10"), "0.0");
eq("percentOf whole 0 → null", percentOf("5", "0"), null);
eq("percentOf null whole → null", percentOf("5", null), null);
eq("percentOf rounds half up (0.05% → 0.1)", percentOf("1", "2000"), "0.1");
eq("percentOf tiny paisa exact", percentOf("0.01", "0.03"), "33.3");
eq("percentChange +12.4", percentChange("1124", "1000"), "+12.4");
eq("percentChange -50.0", percentChange("500", "1000"), "-50.0");
eq("percentChange 0.0 (no plus sign)", percentChange("1000", "1000"), "0.0");
eq("percentChange prev 0 → null", percentChange("1000", "0"), null);
eq("percentChange rounds half away from zero (-0.05% → -0.1)", percentChange("1999", "2000"), "-0.1");
eq("percentChange float trap 0.1+0.2", percentChange("0.30", "0.10"), "+200.0");

// Chart axis (display only).
eq("scale 11.9L → 12L top, 3L steps", chartScale(1_190_000), { top: 1_200_000, ticks: [1_200_000, 900_000, 600_000, 300_000, 0] });
eq("scale 9.4L → 10L", chartScale(940_000).top, 1_000_000);
eq("scale exact fit 8 → 8", chartScale(8).top, 8);
eq("scale 0 → placeholder axis", chartScale(0).top, 4);
eq("scale NaN → placeholder", chartScale(NaN).top, 4);
eq("scale 1 → 1 (0.25 steps)", chartScale(1).ticks, [1, 0.75, 0.5, 0.25, 0]);
eq("axis 12L", axisLabel(1_200_000), "12L");
eq("axis 2.5L", axisLabel(250_000), "2.5L");
eq("axis 1.5Cr", axisLabel(15_000_000), "1.5Cr");
eq("axis 50k", axisLabel(50_000), "50k");
eq("axis 0", axisLabel(0), "0");
eq("bar 0 → 0px", barPx(0, 100, 200), 0);
eq("bar tiny → 2px minimum", barPx(0.01, 1_000_000, 200), 2);
eq("bar half", barPx(50, 100, 200), 100);

console.log(`period: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);

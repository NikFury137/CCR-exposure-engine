import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, DEFAULT_STATE, cleanState, compactRun, fromHash, nextId, parseAmount, readRuns, requestBody, runName, toCsv, toHash } from "./state.js";
import { areaClip, couponRows, limitCheck, profilePoints, scale } from "./profile.js";
import { delta, money } from "./format.js";

test("amounts accept the ways people type them", () => {
  assert.equal(parseAmount("10m"), 10e6);
  assert.equal(parseAmount("$2.5mm"), 2.5e6);
  assert.equal(parseAmount("250k"), 250e3);
  assert.equal(parseAmount("1bn"), 1e9);
  assert.equal(parseAmount("10,000,000"), 10e6);
  assert.equal(parseAmount("-0.5"), -0.5);
  for (const bad of ["", "abc", "1.2.3", "10x", "-"]) assert.ok(Number.isNaN(parseAmount(bad)), bad);
});

test("a shared link brings back the same inputs", () => {
  const s = { ...DEFAULT_STATE, view: "portfolio", limit: 5e5, calibrate: true };
  assert.deepEqual(fromHash(toHash(s)), s);
});

test("a broken or hostile link still gives a usable state", () => {
  assert.equal(fromHash("#s=%7Bbad"), null);
  assert.equal(fromHash(""), null);
  const s = cleanState({ params: { notional: -5, sigma: "x" }, quotes: 3,
    sets: [{ id: "A" }, { id: "A" }, null], trades: [{ id: "t", start: 9, end: 2, netting_set: "gone" }] });
  assert.equal(s.params.notional, 1e6);
  assert.equal(s.params.sigma, 0.01);
  assert.equal(s.sets.length, 1);
  assert.deepEqual([s.trades[0].start, s.trades[0].end, s.trades[0].netting_set], [9, 10, "A"]);
  assert.equal(cleanState({ sets: [{ id: "Z" }] }).trades.every((t) => t.netting_set === "Z"), true);
});

test("only the active mode's inputs are sent", () => {
  assert.equal("trades" in requestBody(DEFAULT_STATE), false);
  assert.equal(requestBody({ ...DEFAULT_STATE, view: "portfolio" }).trades.length, 3);
});

test("new names never repeat one in use", () => {
  assert.equal(nextId("NS", [{ id: "NS2" }]), "NS1");
  assert.equal(nextId("NS", [{ id: "NS1" }, { id: "NS2" }]), "NS3");
});

test("csv quotes names and blocks formulas", () => {
  assert.equal(toCsv([0, 1], [{ name: "a,b", values: [1, 2] }]), 'years,"a,b"\n0,1\n1,2');
  assert.match(toCsv([0], [{ name: "=X", values: [1] }]), /^years,'=X/);
});

// Two coupons a year on a grid of four dates a year, so every other date is a coupon.
const times = [0, 0.25, 0.5, 0.75, 1];
const p = { ee: [0, 10, 4, 12, 0], pfe95: [0, 100, 40, 120, 0], pfe99: [0, 200, 80, 240, 0] };

test("each coupon has a value before and after it is paid", () => {
  const pts = profilePoints(times, p, 2);
  assert.deepEqual(pts.map((x) => [x.year, x.when, x.ee]),
    [[0, "between", 0], [0.25, "between", 10], [0.5, "before", 10], [0.5, "after", 4],
     [0.75, "between", 12], [1, "before", 12], [1, "after", 0]]);
  assert.deepEqual(couponRows(pts).map((x) => [x.coupon, x.ee]), [[1, 10], [2, 12]]);
});

test("the limit check sees breaches between coupons", () => {
  const pts = profilePoints(times, p, 2);
  assert.deepEqual(limitCheck(pts, 90), { peak: 120, gap: 30, over: true, firstYear: 0.25, coupons: 2 });
  assert.deepEqual(limitCheck(pts, 120), { peak: 120, gap: 0, over: false, firstYear: null, coupons: 0 });
});

test("the scale fits the peak with few ticks", () => {
  for (const peak of [0, 7, 185.5, 942500, 3.2e8]) {
    const { max, ticks } = scale(peak);
    assert.ok(max >= peak && ticks.length >= 2 && ticks.length <= 4, `${peak}: ${ticks}`);
  }
  assert.match(areaClip(profilePoints(times, p, 2), "pfe95", 200, 1, 90), /^polygon\(45.00% 0%,45.00% 0.00%,50.00% 25.00%/);
});

test("run names say what differs from the base case", () => {
  const s = (params) => ({ ...DEFAULT_STATE, params: { ...DEFAULTS, ...params } });
  assert.equal(runName(DEFAULT_STATE), "Base case");
  assert.equal(runName(s({ vol_change: 0.5 })), "Volatility up 50%");
  assert.equal(runName(s({ rate_shift: -0.005, fixed_rate: 0.0395 })), "Fixed 3.95%, rates down 50bp");
});

test("stored runs survive a round trip and damaged ones are dropped", () => {
  const run = compactRun(DEFAULT_STATE, { times, coupons_per_year: 2, cva: 1, fixed_rate: 0.04, single: { ...p, eee: [], ead: 5 } });
  assert.deepEqual(readRuns(JSON.stringify([run])), [run]);
  assert.deepEqual(readRuns(JSON.stringify([{ ...run, ee: [1] }, null, { name: "x" }])), []);
  assert.deepEqual(readRuns("nonsense"), []);
  assert.deepEqual(readRuns(null), []);
});

test("money keeps to three or four figures and signs changes", () => {
  assert.deepEqual([money(121839), money(999960), money(12.34e6), money(950), money(-16100), money(0)],
    ["$121.8k", "$1.00mm", "$12.3mm", "$950", "\u2212$16.1k", "$0"]);
  assert.deepEqual([delta(60800), delta(-1000), delta(10)], ["+$60.8k", "\u2212$1.0k", "none"]);
});

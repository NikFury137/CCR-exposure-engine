import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STATE, cleanState, fromHash, nextId, parseAmount, requestBody, toCsv, toHash } from "./state.js";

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
  const s = { ...DEFAULT_STATE, mode: "portfolio", calibrate: true };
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
  assert.equal(requestBody({ ...DEFAULT_STATE, mode: "portfolio" }).trades.length, 3);
});

test("new names never repeat one in use", () => {
  assert.equal(nextId("NS", [{ id: "NS2" }]), "NS1");
  assert.equal(nextId("NS", [{ id: "NS1" }, { id: "NS2" }]), "NS3");
});

test("csv quotes names and blocks formulas", () => {
  assert.equal(toCsv([0, 1], [{ name: "a,b", values: [1, 2] }]), 'years,"a,b"\n0,1\n1,2');
  assert.match(toCsv([0], [{ name: "=X", values: [1] }]), /^years,'=X/);
});

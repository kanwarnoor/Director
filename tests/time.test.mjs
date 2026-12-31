import assert from "node:assert/strict";
import test from "node:test";
import { audioRange, clock, fullTrack } from "../src/time.ts";

test("empty boundaries use the start and end of the track", () => {
  assert.equal(audioRange(fullTrack, 95).length, 95);
  assert.equal(audioRange({ start: "1:05", end: "" }, 95).length, 30);
  assert.equal(audioRange({ start: "", end: "12.25" }, 95).length, 12.25);
  assert.equal(audioRange({ start: " 1:00:10 ", end: "3611.5" }).length, 1.5);
  assert.equal(clock(60), "1:00");
  assert.equal(clock(70.125), "1:10.125");
});

test("invalid ranges cannot be exported", () => {
  for (const [start, end] of [["-1",""], ["0:60",""], ["1:60:01",""], ["abc",""], ["20","20"],
    ["50","40"], ["60",""], ["","61"], ["1.0001",""]]) {
    assert.ok(audioRange({ start, end }, 60).error, start + " to " + end);
  }
});

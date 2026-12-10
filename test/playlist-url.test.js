"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parsePlaylist, playlistWindow } = require("../youtube-url.js");

const PL = "PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG";
const ok = (input, listId) => assert.deepEqual(parsePlaylist(input), { listId }, String(input));
const bad = (input) => assert.equal(parsePlaylist(input), null, String(input));

test("parsePlaylist: playlist and watch+list links", () => {
  ok(`https://www.youtube.com/playlist?list=${PL}`, PL);
  ok(`https://youtube.com/playlist?list=${PL}&si=abc123`, PL);
  ok(`https://m.youtube.com/playlist?list=${PL}`, PL);
  ok(`https://music.youtube.com/playlist?list=${PL}`, PL);
  ok(`https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=${PL}&index=3`, PL);
  ok(`https://youtu.be/dQw4w9WgXcQ?list=${PL}`, PL);
  ok(`youtube.com/playlist?list=${PL}`, PL);
  ok(`  https://www.youtube.com/playlist?list=${PL}\n`, PL);
  ok("https://www.youtube.com/playlist?list=OLAK5uy_kXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", "OLAK5uy_kXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX");
});

test("parsePlaylist: rejects Mix, private lists, non-YouTube and junk", () => {
  bad(`https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ`); // Mix: per-user, endless
  bad("https://www.youtube.com/playlist?list=RDCLAK5uy_abcdefghijklmnop");
  bad("https://www.youtube.com/playlist?list=WL");                     // Watch later (private)
  bad("https://www.youtube.com/playlist?list=LL");                     // Liked videos (private)
  bad("https://www.youtube.com/watch?v=dQw4w9WgXcQ");                  // a video, not a playlist
  bad(`https://evil.com/playlist?list=${PL}`);
  bad(`https://youtube.com.evil.com/playlist?list=${PL}`);
  bad("https://www.youtube.com/playlist?list=PL$(rm -rf ~)");
  bad("https://www.youtube.com/playlist?list=short");
  bad(`javascript:alert(1)//?list=${PL}`);
  bad(PL);                                                             // bare ID: too ambiguous
  bad("");
  bad(null);
  bad(42);
});

test("playlistWindow: whole list when within the cap", () => {
  assert.deepEqual(playlistWindow(["a", "b", "c"], 1, 200), { ids: ["a", "b", "c"], index: 1 });
});

test("playlistWindow: longer lists start the window at the tapped video", () => {
  const ids = Array.from({ length: 250 }, (_, i) => "v" + i);
  const w = playlistWindow(ids, 120, 200);
  assert.equal(w.index, 0);
  assert.equal(w.ids.length, 130);
  assert.equal(w.ids[0], "v120");
  const w2 = playlistWindow(ids, 10, 200);
  assert.deepEqual([w2.index, w2.ids.length, w2.ids[0], w2.ids[199]], [0, 200, "v10", "v209"]);
});

test("playlistWindow: bad index clamps; empty or non-array input gives null", () => {
  assert.deepEqual(playlistWindow(["a", "b"], 9, 200), { ids: ["a", "b"], index: 1 });
  assert.deepEqual(playlistWindow(["a", "b"], -3, 200), { ids: ["a", "b"], index: 0 });
  assert.deepEqual(playlistWindow(["a", "b"], "x", 200), { ids: ["a", "b"], index: 0 });
  assert.equal(playlistWindow([], 0, 200), null);
  assert.equal(playlistWindow("nope", 0, 200), null);
});

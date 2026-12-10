"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const S = require("../playlists-store.js");

// Shape of `yt-dlp --flat-playlist -J <playlist>` (trimmed to the fields we read, plus noise).
const YT = {
  _type: "playlist", id: "PLtest000000000001", title: "Morning Yoga", uploader: "Someone",
  entries: [
    { _type: "url", ie_key: "Youtube", id: "aaaaaaaaaaa", title: "Sun salutation", duration: 615.0, url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" },
    { _type: "url", ie_key: "Youtube", id: "bbbbbbbbbbb", title: "[Private video]", duration: null },
    { _type: "url", ie_key: "Youtube", id: "ccccccccccc", title: "Hips", duration: null },
    { _type: "url", ie_key: "Youtube", id: "ddddddddddd", title: "[Deleted video]", duration: null },
    { _type: "url", ie_key: "Youtube", id: "not-an-id", title: "weird" },
    null,
    { _type: "url", ie_key: "Youtube", id: "fffffffffff", title: "Members only", availability: "subscriber_only" },
    { _type: "url", ie_key: "Youtube", id: "ggggggggggg", title: "Premiere", live_status: "is_upcoming" },
    { _type: "url", ie_key: "Youtube", id: "eeeeeeeeeee", title: "x".repeat(500), duration: 1800 }
  ]
};

test("normalize keeps playable videos only, in order, with clean fields", () => {
  const n = S.normalize(YT);
  assert.equal(n.title, "Morning Yoga");
  assert.deepEqual(n.videos.map((v) => v.id), ["aaaaaaaaaaa", "ccccccccccc", "eeeeeeeeeee"]);
  assert.deepEqual(n.videos[0], { id: "aaaaaaaaaaa", title: "Sun salutation", duration: 615 });
  assert.equal(n.videos[1].duration, 0);
  assert.equal(n.videos[2].title.length, 200);
  assert.equal(n.skipped, 6);
});

test("normalize survives missing title and entries", () => {
  assert.deepEqual(S.normalize({}), { title: "Untitled playlist", videos: [], skipped: 0 });
  assert.deepEqual(S.normalize(null), { title: "Untitled playlist", videos: [], skipped: 0 });
});

test("upsert adds and replaces, keeping the original import time on refresh", () => {
  let st = S.upsert({}, "PL1", { title: "A", videos: [{ id: "aaaaaaaaaaa", title: "t", duration: 1 }] }, 1000);
  assert.equal(st.PL1.importedAt, 1000);
  st = S.upsert(st, "PL1", { title: "A2", videos: [] }, 2000);
  assert.equal(st.PL1.title, "A2");
  assert.equal(st.PL1.importedAt, 1000);
  assert.equal(st.PL1.refreshedAt, 2000);
  assert.equal(st.PL1.url, "https://www.youtube.com/playlist?list=PL1");
});

test("upsert caps videos per list and refuses a new list past the list limit", () => {
  const many = Array.from({ length: 600 }, () => ({ id: "aaaaaaaaaaa", title: "t", duration: 1 }));
  const st = S.upsert({}, "PL1", { title: "big", videos: many }, 1, { maxLists: 2, maxVideos: 500 });
  assert.equal(st.PL1.videos.length, 500);
  assert.equal(st.PL1.truncated, 100);
  const two = S.upsert(st, "PL2", { title: "b", videos: [] }, 1, { maxLists: 2 });
  assert.throws(() => S.upsert(two, "PL3", { title: "c", videos: [] }, 1, { maxLists: 2 }), /limit/i);
  assert.doesNotThrow(() => S.upsert(two, "PL1", { title: "again", videos: [] }, 1, { maxLists: 2 }));
});

test("upsert and remove do not mutate their input", () => {
  const st = Object.freeze({ PL1: Object.freeze({ title: "A", videos: [] }) });
  S.upsert(st, "PL2", { title: "B", videos: [] }, 1);
  assert.deepEqual(Object.keys(S.remove(st, "PL1")), []);
  assert.deepEqual(Object.keys(st), ["PL1"]);
});

test("list: newest import first, with video counts", () => {
  let st = S.upsert({}, "PL1", { title: "old", videos: [] }, 1);
  st = S.upsert(st, "PL2", { title: "new", videos: [{ id: "aaaaaaaaaaa", title: "t", duration: 1 }] }, 2);
  assert.deepEqual(S.list(st).map((p) => [p.listId, p.title, p.videos.length]), [["PL2", "new", 1], ["PL1", "old", 0]]);
});

test("save is atomic and load tolerates a missing or corrupt file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ytr-"));
  const f = path.join(dir, "data", "playlists.json");
  assert.deepEqual(S.load(f), {});
  S.save(f, { PL1: { title: "A", videos: [] } });
  assert.deepEqual(S.load(f), { PL1: { title: "A", videos: [] } });
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ["playlists.json"]); // no temp file left behind
  fs.writeFileSync(f, "{not json");
  assert.deepEqual(S.load(f), {});
  fs.rmSync(dir, { recursive: true });
});

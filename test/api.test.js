"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApi } = require("../playlists-api.js");

const PL = "PLN43mRMDVd7U";
const LINK = "https://www.youtube.com/playlist?list=" + PL;
const YT = { title: "Breathing Room", entries: [
  { id: "9y3DsSdv8OM", title: "Clearing Flow", duration: 1722 },
  { id: "bbbbbbbbbbb", title: "[Private video]" }
] };

function setup (runner) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ytr-api-"));
  const calls = [];
  const api = createApi({
    storeFile: path.join(dir, "playlists.json"),
    getApiKey: () => "k3y",
    run: async (url) => { calls.push(url); return runner ? runner(url) : YT; },
    now: () => 1000
  });
  return { api, calls, dir };
}
const AUTH = { authorization: "apiKey k3y" };

test("auth: missing, wrong or unconfigured key -> 403", async () => {
  const { api } = setup();
  assert.equal((await api.handle("GET", "", {}, null)).status, 403);
  assert.equal((await api.handle("GET", "", { authorization: "apiKey nope" }, null)).status, 403);
  const open = createApi({ storeFile: "/nonexistent", getApiKey: () => "", run: async () => YT });
  assert.equal((await open.handle("GET", "", { authorization: "apiKey " }, null)).status, 403);
});

test("import: rebuilds the URL from the parsed ID, saves, returns the playlist", async () => {
  const { api, calls } = setup();
  const r = await api.handle("POST", "", AUTH, { url: `https://www.youtube.com/watch?v=9y3DsSdv8OM&list=${PL}&index=2` });
  assert.equal(r.status, 200);
  assert.deepEqual(calls, [LINK]);
  assert.equal(r.body.playlist.listId, PL);
  assert.equal(r.body.playlist.videos.length, 1);
  assert.equal(r.body.skipped, 1);
  const all = await api.handle("GET", "", AUTH, null);
  assert.deepEqual(all.body.playlists.map((p) => p.listId), [PL]);
});

test("import: bad links never reach yt-dlp", async () => {
  const { api, calls } = setup();
  for (const url of ["https://www.youtube.com/watch?v=9y3DsSdv8OM", "https://evil.com/playlist?list=" + PL, "--exec rm", 42, undefined]) {
    const r = await api.handle("POST", "", AUTH, { url });
    assert.equal(r.status, 400, String(url));
  }
  assert.equal((await api.handle("POST", "", AUTH, null)).status, 400);
  assert.deepEqual(calls, []);
});

test("import: yt-dlp failure or an empty playlist -> 502 / 422, nothing saved", async () => {
  const fail = setup(() => { throw new Error("ERROR: playlist does not exist"); });
  const r = await fail.api.handle("POST", "", AUTH, { url: LINK });
  assert.equal(r.status, 502);
  assert.match(r.body.error, /does not exist/);
  const empty = setup(() => ({ title: "x", entries: [{ id: "bbbbbbbbbbb", title: "[Deleted video]" }] }));
  assert.equal((await empty.api.handle("POST", "", AUTH, { url: LINK })).status, 422);
  assert.deepEqual((await empty.api.handle("GET", "", AUTH, null)).body.playlists, []);
});

test("import: one yt-dlp run at a time -> 429 while busy", async () => {
  let release;
  const { api } = setup(() => new Promise((res) => { release = () => res(YT); }));
  const first = api.handle("POST", "", AUTH, { url: LINK });
  assert.equal((await api.handle("POST", "", AUTH, { url: LINK })).status, 429);
  release();
  assert.equal((await first).status, 200);
});

test("refresh and delete by list ID; unknown or malformed ID -> 404", async () => {
  const { api, calls } = setup();
  await api.handle("POST", "", AUTH, { url: LINK });
  const r = await api.handle("POST", PL + "/refresh", AUTH, null);
  assert.equal(r.status, 200);
  assert.deepEqual(calls, [LINK, LINK]);
  assert.equal((await api.handle("POST", "PLunknown000/refresh", AUTH, null)).status, 404);
  assert.equal((await api.handle("DELETE", "../../etc", AUTH, null)).status, 404);
  assert.equal((await api.handle("DELETE", PL, AUTH, null)).status, 200);
  assert.deepEqual((await api.handle("GET", "", AUTH, null)).body.playlists, []);
  assert.equal((await api.handle("PUT", "", AUTH, null)).status, 404);
});

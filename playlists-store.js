/* Saved playlists: pure helpers plus atomic JSON load/save. Used by node_helper.js.
 * Store shape: { "<listId>": { title, url, importedAt, refreshedAt?, truncated?, videos: [{ id, title, duration }] } } */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
// yt-dlp lists unavailable entries under these placeholder titles; they can't be played.
const UNAVAILABLE = new Set(["[Private video]", "[Deleted video]", "[Unavailable video]"]);
// yt-dlp's `availability` / `live_status` values that the embedded player can't play.
const BLOCKED = new Set(["private", "needs_auth", "premium_only", "subscriber_only"]);
const DEFAULTS = { maxLists: 50, maxVideos: 500 };

// `yt-dlp --flat-playlist -J` output -> { title, videos, skipped }
function normalize (json) {
  const entries = (json && Array.isArray(json.entries)) ? json.entries : [];
  const videos = [];
  for (const e of entries) {
    if (!e || !ID_RE.test(String(e.id || "")) || UNAVAILABLE.has(e.title) ||
        BLOCKED.has(e.availability) || e.live_status === "is_upcoming") continue;
    videos.push({ id: e.id, title: String(e.title || "Untitled").slice(0, 200), duration: Math.round(Number(e.duration) || 0) });
  }
  return { title: String((json && json.title) || "Untitled playlist").slice(0, 200), videos, skipped: entries.length - videos.length };
}

function upsert (store, listId, data, now, limits) {
  const lim = Object.assign({}, DEFAULTS, limits);
  const prev = store[listId];
  if (!prev && Object.keys(store).length >= lim.maxLists) throw new Error(`playlist limit reached (${lim.maxLists})`);
  const entry = {
    title: data.title,
    url: "https://www.youtube.com/playlist?list=" + listId,
    importedAt: prev ? prev.importedAt : now,
    videos: data.videos.slice(0, lim.maxVideos)
  };
  if (prev) entry.refreshedAt = now;
  if (data.videos.length > lim.maxVideos) entry.truncated = data.videos.length - lim.maxVideos;
  return Object.assign({}, store, { [listId]: entry });
}

function remove (store, listId) {
  const out = Object.assign({}, store);
  delete out[listId];
  return out;
}

function list (store) {
  return Object.keys(store)
    .map((listId) => Object.assign({ listId }, store[listId]))
    .sort((a, b) => b.importedAt - a.importedAt);
}

function load (file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch (e) { return {}; }
}

// Write to a temp file and rename over the target: a crash mid-write never leaves half a file.
function save (file, store) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, file);
}

module.exports = { normalize, upsert, remove, list, load, save, ID_RE };

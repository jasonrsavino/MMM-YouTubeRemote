/* Playlist import API, independent of Express so it can be tested with a fake yt-dlp.
 *   GET    ""                 -> { playlists }
 *   POST   ""  { url }        -> import (yt-dlp) -> { playlist, skipped }
 *   POST   "<listId>/refresh" -> fetch again    -> { playlist, skipped }
 *   DELETE "<listId>"         -> { ok: true }
 * Every call needs `Authorization: apiKey <key>`; with no key configured, everything is 403. */
"use strict";
const crypto = require("node:crypto");
const { parsePlaylist } = require("./youtube-url.js");
const S = require("./playlists-store.js");

const LIST_RE = /^[A-Za-z0-9_-]{10,64}$/;

function keyMatches (header, key) {
  if (!key) return false;
  const m = /^apiKey (.+)$/.exec(String(header || ""));
  if (!m) return false;
  const a = Buffer.from(m[1]), b = Buffer.from(String(key));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createApi ({ storeFile, getApiKey, run, now = Date.now, limits }) {
  let busy = false;
  const res = (status, body) => ({ status, body });

  async function fetchAndSave (listId) {
    if (busy) return res(429, { error: "Another import is running; try again in a moment" });
    busy = true;
    try {
      let json;
      try { json = await run("https://www.youtube.com/playlist?list=" + listId); } catch (e) {
        // yt-dlp's own message ("playlist does not exist", "private"), first line only.
        return res(502, { error: String((e && e.message) || "yt-dlp failed").split("\n")[0].slice(0, 200) });
      }
      const n = S.normalize(json);
      if (n.videos.length === 0) return res(422, { error: "No playable videos in that playlist" });
      let store;
      try { store = S.upsert(S.load(storeFile), listId, n, now(), limits); } catch (e) { return res(409, { error: e.message }); }
      S.save(storeFile, store);
      return res(200, { playlist: Object.assign({ listId }, store[listId]), skipped: n.skipped });
    } finally { busy = false; }
  }

  async function handle (method, sub, headers, body) {
    if (!keyMatches(headers && headers.authorization, getApiKey())) return res(403, { error: "forbidden" });
    const parts = String(sub || "").split("/").filter(Boolean);
    if (method === "GET" && parts.length === 0) return res(200, { playlists: S.list(S.load(storeFile)) });
    if (method === "POST" && parts.length === 0) {
      const p = parsePlaylist(body && typeof body.url === "string" ? body.url : "");
      if (!p) return res(400, { error: "Not a YouTube playlist link (Mixes and private lists can't be imported)" });
      return fetchAndSave(p.listId);
    }
    const listId = parts[0];
    const known = LIST_RE.test(listId || "") && Object.prototype.hasOwnProperty.call(S.load(storeFile), listId);
    if (method === "POST" && parts.length === 2 && parts[1] === "refresh" && known) return fetchAndSave(listId);
    if (method === "DELETE" && parts.length === 1 && known) {
      S.save(storeFile, S.remove(S.load(storeFile), listId));
      return res(200, { ok: true });
    }
    return res(404, { error: "not found" });
  }

  return { handle };
}

module.exports = { createApi, keyMatches };

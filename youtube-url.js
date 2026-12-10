/* Parse a YouTube link (or bare 11-char video ID) into { id, start } — or null.
 * Shared by the MagicMirror module and any remote UI that wants to validate before sending.
 * Works under Node (module.exports) and in the browser (window.parseYouTube). */
(function (root) {
  "use strict";
  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  var HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
               "youtu.be", "www.youtube-nocookie.com", "youtube-nocookie.com"];

  function seconds(v) {
    if (!v) return 0;
    if (/^\d+$/.test(v)) return parseInt(v, 10);
    var m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
    if (!m || !(m[1] || m[2] || m[3])) return 0;
    return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  }

  function parseYouTube(input) {
    if (typeof input !== "string") return null;
    var s = input.trim();
    if (!s) return null;
    if (ID_RE.test(s)) return { id: s, start: 0 };
    if (!/^https?:\/\//i.test(s)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null; // other schemes (javascript:, etc.)
      s = "https://" + s;
    }
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    var host = u.hostname.toLowerCase();
    if (HOSTS.indexOf(host) < 0) return null;

    var id = null, parts = u.pathname.split("/").filter(Boolean);
    if (host === "youtu.be") id = parts[0];
    else if (parts[0] === "watch") id = u.searchParams.get("v");
    else if (["shorts", "live", "embed"].indexOf(parts[0]) >= 0) id = parts[1];
    if (!id || !ID_RE.test(id)) return null;

    return { id: id, start: seconds(u.searchParams.get("t") || u.searchParams.get("start")) };
  }

  // Playlist link -> { listId } or null. Needs a list= param on a YouTube host (a bare ID is too
  // ambiguous). Rejects auto-generated Mixes (RD…: per-user and endless) and the private
  // Watch later / Liked videos lists (WL, LL), which can't be read without signing in.
  var LIST_RE = /^[A-Za-z0-9_-]{10,64}$/;
  function parsePlaylist(input) {
    if (typeof input !== "string") return null;
    var s = input.trim();
    if (!/^https?:\/\//i.test(s)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
      s = "https://" + s;
    }
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (HOSTS.indexOf(u.hostname.toLowerCase()) < 0) return null;
    var list = u.searchParams.get("list");
    if (!list || !LIST_RE.test(list) || /^RD/.test(list)) return null;
    return { listId: list };
  }

  // The IFrame API plays at most `max` IDs per playlist. Longer lists play a window that starts
  // at the tapped video. Returns { ids, index } or null for an empty / non-array list.
  function playlistWindow(ids, index, max) {
    if (!Array.isArray(ids) || ids.length === 0) return null;
    var i = Math.floor(Number(index));
    if (!isFinite(i) || i < 0) i = 0;
    if (i > ids.length - 1) i = ids.length - 1;
    if (ids.length <= max) return { ids: ids.slice(), index: i };
    return { ids: ids.slice(i, i + max), index: 0 };
  }

  var api = { parseYouTube: parseYouTube, parsePlaylist: parsePlaylist, playlistWindow: playlistWindow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { root.parseYouTube = parseYouTube; root.parsePlaylist = parsePlaylist; root.playlistWindow = playlistWindow; }
})(typeof window !== "undefined" ? window : this);

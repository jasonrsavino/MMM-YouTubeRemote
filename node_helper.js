/* MMM-YouTubeRemote node_helper: the playlist import API, mounted on MagicMirror's own Express
 * server at /MMM-YouTubeRemote/playlists (same origin as the mirror, so no new port and no CORS).
 * Settings (apiKey, ytdlpPath) come from the module config, which the front end sends on start. */
"use strict";
const NodeHelper = require("node_helper");
const Log = require("logger");
const express = require("express");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { createApi } = require("./playlists-api.js");

module.exports = NodeHelper.create({
  start () {
    this.settings = { apiKey: "", ytdlpPath: "yt-dlp" };
    const api = createApi({
      storeFile: path.join(this.path, "data", "playlists.json"),
      getApiKey: () => this.settings.apiKey,
      run: (url) => this.runYtDlp(url)
    });
    this.expressApp.use("/MMM-YouTubeRemote/playlists", express.json({ limit: "16kb" }), async (req, res) => {
      try {
        const r = await api.handle(req.method, req.path, req.headers, req.body);
        res.status(r.status).json(r.body);
      } catch (e) {
        Log.error("[YouTubeRemote] playlist API", e.message);
        res.status(500).json({ error: "internal error" });
      }
    });
  },

  socketNotificationReceived (n, payload) {
    if (n === "YTR_CONFIG" && payload) {
      this.settings.apiKey = typeof payload.apiKey === "string" ? payload.apiKey : "";
      if (typeof payload.ytdlpPath === "string" && payload.ytdlpPath) this.settings.ytdlpPath = payload.ytdlpPath;
    }
  },

  // List-only (--flat-playlist): never downloads video. No shell; the URL was rebuilt from a
  // validated list ID, and "--" stops it from ever being read as an option.
  runYtDlp (url) {
    return new Promise((resolve, reject) => {
      execFile(this.settings.ytdlpPath, ["--flat-playlist", "-J", "--no-warnings", "--", url],
        { timeout: 60000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
          if (err) {
            const line = String(stderr || "").split("\n").find((l) => l.startsWith("ERROR:"));
            const msg = line ? line.replace(/^ERROR:\s*(\[[^\]]*\]\s*)?[\w-]+:\s*/, "")
              : err.code === "ENOENT" ? "yt-dlp is not installed on the mirror"
                : err.killed ? "YouTube took too long to answer" : "yt-dlp failed";
            return reject(new Error(msg));
          }
          try { resolve(JSON.parse(stdout)); } catch (e) { reject(new Error("yt-dlp returned unreadable output")); }
        });
    });
  }
});

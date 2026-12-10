/* MMM-YouTubeRemote — play a YouTube video on the mirror, driven only by notifications.
 *
 * In:  YOUTUBE_PLAY   string URL | bare video ID | { url } | { id }  (optional start time from t=/start=)
 *                     | { playlist: [videoId, ...], index }  (plays from index, then on through the list)
 *      YOUTUBE_PAUSE, YOUTUBE_RESUME, YOUTUBE_STOP
 *      YOUTUBE_VOLUME number | numeric string | { volume }   (0–100, clamped)
 *      YOUTUBE_LOOP   true | false | "true" | "false" | { loop }  (playlist starts over after the last video)
 * Out: YOUTUBE_STATE  { state: "playing"|"paused"|"stopped"|"error", videoId, volume, loop }
 *
 * The optional node_helper serves a playlist import API (see README) when `apiKey` is set.
 *
 * The YouTube IFrame API is loaded lazily on the first PLAY, so an idle mirror never contacts
 * YouTube. Nothing ever autoplays on page load. Hiding the module (e.g. MMM-pages switching
 * pages) pauses playback.
 */
/* global Module, Log, YT, parseYouTube, playlistWindow */
Module.register("MMM-YouTubeRemote", {
  defaults: {
    defaultVolume: 10,   // 0–100; start low
    page: null,          // MMM-pages index to switch to on PLAY (null = don't switch)
    errorSeconds: 10,    // how long an error message stays on screen
    captions: false,     // false = keep YouTube captions off (some videos turn them on by default)
    host: "https://www.youtube-nocookie.com",
    loop: false,         // start with playlist loop on/off (YOUTUBE_LOOP changes it at runtime)
    maxPlaylist: 200,    // the IFrame API's limit on a list of video IDs
    apiKey: "",          // playlist import API key ("" = API disabled); send as "Authorization: apiKey <key>"
    ytdlpPath: "yt-dlp"  // yt-dlp binary used for playlist import
  },

  getScripts () { return [this.file("youtube-url.js")]; },
  getStyles () { return [this.file("MMM-YouTubeRemote.css")]; },

  start () {
    this.player = null;
    this.wantPlay = false;    // intent: should the loaded video be playing? (survives the loading gap)
    this.apiReady = false;
    this.queue = [];          // commands received before the IFrame API was ready
    this.errorText = "";
    this.errorTimer = null;
    this.playlistMode = false;
    this.status = { state: "stopped", videoId: null, volume: this.clamp(this.config.defaultVolume, 10), loop: !!this.config.loop };
    this.sendSocketNotification("YTR_CONFIG", { apiKey: this.config.apiKey, ytdlpPath: this.config.ytdlpPath });
  },

  // Built once and then mutated in place: MagicMirror's updateDom() would re-render the module
  // and destroy the running player iframe, so this module never calls updateDom().
  getDom () {
    if (!this.wrapper) {
      this.wrapper = document.createElement("div");
      this.wrapper.className = "ytr";
      this.errorEl = document.createElement("div");
      this.errorEl.className = "ytr-error";
      this.boxEl = document.createElement("div");
      this.boxEl.className = "ytr-box";
      this.wrapper.appendChild(this.errorEl);
      this.wrapper.appendChild(this.boxEl);
      this.render();
    }
    return this.wrapper;
  },

  render () {
    if (!this.wrapper) return;
    this.errorEl.textContent = this.errorText;
    this.errorEl.style.display = this.errorText ? "" : "none";
    this.boxEl.style.display = this.player && !this.errorText ? "" : "none";
  },

  // ---- notifications -------------------------------------------------------------------------
  notificationReceived (notification, payload) {
    switch (notification) {
      case "YOUTUBE_PLAY": return this.play(payload);
      case "YOUTUBE_PAUSE": return this.whenReady(() => this.pause());
      case "YOUTUBE_RESUME": return this.whenReady(() => this.resumePlayback());
      case "YOUTUBE_STOP": return this.whenReady(() => this.stop());
      case "YOUTUBE_VOLUME": return this.setVolume(payload);
      case "YOUTUBE_LOOP": return this.setLoop(payload);
      default:
    }
  },

  suspend () { this.pause(); },

  // ---- commands ------------------------------------------------------------------------------
  play (payload) {
    if (payload && typeof payload === "object" && Array.isArray(payload.playlist)) return this.playList(payload);
    let input = payload;
    if (payload && typeof payload === "object") input = payload.url || payload.id || "";
    // Switch to our page first, so an error about a bad link is actually seen.
    if (this.config.page !== null && this.config.page !== undefined) this.sendNotification("PAGE_SELECT", this.config.page);
    const parsed = parseYouTube(typeof input === "string" ? input : "");
    if (!parsed) {
      // Never leave a hidden-but-audible player behind the error message.
      if (this.player) { this.destroyPlayer(); this.status.videoId = null; }
      return this.showError("Not a YouTube link");
    }
    this.clearError();
    this.loadApi();
    this.whenReady(() => this.startVideo(parsed), true);
  },

  // { playlist: [ids], index }: every entry must be a valid video ID, or nothing plays.
  playList (payload) {
    if (this.config.page !== null && this.config.page !== undefined) this.sendNotification("PAGE_SELECT", this.config.page);
    const valid = payload.playlist.every((id) => typeof id === "string" && parseYouTube(id) && parseYouTube(id).id === id);
    const w = valid ? playlistWindow(payload.playlist, payload.index, this.config.maxPlaylist) : null;
    if (!w) {
      if (this.player) { this.destroyPlayer(); this.status.videoId = null; }
      return this.showError("Not a valid playlist");
    }
    this.clearError();
    this.loadApi();
    this.whenReady(() => this.startVideo({ playlist: w.ids, index: w.index }), true);
  },

  startVideo (v) {
    this.destroyPlayer();
    this.wantPlay = true; // after destroyPlayer(); a PAUSE/hide queued behind this PLAY clears it
    this.captionsApplied = false;
    this.playlistMode = !!v.playlist;
    this.status.videoId = v.playlist ? v.playlist[v.index] : v.id;
    this.setState("stopped"); // a replaced video isn't "playing" until the new player says so
    const slot = document.createElement("div");
    this.boxEl.appendChild(slot);
    const opts = {
      host: this.config.host,
      width: "100%", height: "100%",
      playerVars: { start: v.start || 0, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3 },
      events: {
        onReady: (e) => {
          e.target.setVolume(this.status.volume);
          e.target.unMute();
          if (v.playlist) {
            // load = start playing, cue = load paused: a pause/hide during loading wins.
            if (this.wantPlay) e.target.loadPlaylist(v.playlist, v.index);
            else e.target.cuePlaylist(v.playlist, v.index);
            e.target.setLoop(this.status.loop);
          } else if (this.wantPlay) e.target.playVideo(); // a pause/hide during loading wins
        },
        onStateChange: (e) => this.onPlayerStateChange(e),
        onError: (e) => this.onPlayerError(e)
      }
    };
    if (!v.playlist) opts.videoId = v.id;
    this.player = new YT.Player(slot, opts);
    this.render();
  },

  // Both work while the video is still loading (state not yet "playing"): they record the intent,
  // which onReady / onPlayerStateChange honour once the player is up.
  pause () {
    if (!this.player) return;
    this.wantPlay = false;
    if (typeof this.player.pauseVideo === "function") this.player.pauseVideo();
    this.setState("paused");
  },

  resumePlayback () {
    if (!this.player || this.status.state === "playing") return;
    this.wantPlay = true;
    if (typeof this.player.playVideo === "function") this.player.playVideo();
  },

  stop () {
    if (!this.player && !this.status.videoId) return this.setState("stopped");
    this.destroyPlayer();
    this.status.videoId = null;
    this.setState("stopped");
    this.render();
  },

  setVolume (payload) {
    const raw = payload && typeof payload === "object" ? payload.volume : payload;
    const v = this.clamp(raw, null);
    if (v === null) return;
    this.status.volume = v;
    if (this.player && this.player.setVolume) this.player.setVolume(v);
    this.emit();
  },

  setLoop (payload) {
    const raw = payload && typeof payload === "object" ? payload.loop : payload;
    const on = raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : null;
    if (on === null) return;
    this.status.loop = on;
    if (this.player && typeof this.player.setLoop === "function") this.player.setLoop(on);
    this.emit();
  },

  // ---- player events -------------------------------------------------------------------------
  onPlayerStateChange (e) {
    if (!this.player && e.data !== 0) return;
    if (e.data === 1 && !this.wantPlay) { this.player.pauseVideo(); return this.setState("paused"); }
    if (e.data === 1) {
      if (this.playlistMode) this.trackPlaylistVideo(); // may reset captionsApplied for a new video
      // YouTube loads its captions module once playback begins; switch it off then.
      if (!this.captionsApplied) { this.captionsApplied = true; this.applyCaptions(this.player); }
      this.setState("playing");
    }
    else if (e.data === 2) this.setState("paused");
    else if (e.data === 0) {
      // In a playlist, YouTube moves on by itself; only the true end (last video, no loop) stops.
      if (this.playlistMode && !this.atPlaylistEnd()) return;
      this.stop();
    }
  },

  onPlayerError (e) {
    const code = e && e.data;
    const msg = (code === 101 || code === 150) ? "This video doesn't allow playing on other sites"
      : (code === 100) ? "Video not found or private"
        : (code === 2) ? "Not a valid YouTube video"
          : "This video can't be played here";
    this.destroyPlayer();
    this.status.videoId = null;
    this.showError(msg);
  },

  // ---- helpers -------------------------------------------------------------------------------
  atPlaylistEnd () {
    if (this.status.loop) return false;
    try { return this.player.getPlaylistIndex() >= this.player.getPlaylist().length - 1; } catch (e) { return true; }
  },

  // Keep videoId current as the playlist advances (captions-off is re-applied per video), and re-assert loop (YouTube can drop it
  // when a new list loads).
  trackPlaylistVideo () {
    try {
      const id = this.player.getPlaylist()[this.player.getPlaylistIndex()];
      if (id && id !== this.status.videoId) { this.status.videoId = id; this.captionsApplied = false; this.emit(); }
      this.player.setLoop(this.status.loop);
    } catch (e) { /* player not fully ready */ }
  },

  applyCaptions (player) {
    if (this.config.captions || !player || typeof player.unloadModule !== "function") return;
    try { player.setOption("captions", "track", {}); } catch (e) { /* module not loaded yet */ }
    try { player.unloadModule("captions"); } catch (e) { /* best effort */ }
  },

  loadApi () {
    if (this.apiReady || window.__ytrApiLoading) return;
    if (window.YT && window.YT.Player) { this.apiReady = true; return; }
    window.__ytrApiLoading = true;
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === "function") prev();
      this.apiReady = true;
      const q = this.queue; this.queue = [];
      q.forEach((fn) => fn());
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { window.__ytrApiLoading = false; this.queue = []; this.showError("Couldn't reach YouTube"); };
    document.head.appendChild(s);
  },

  // Run fn now if the API is ready; otherwise queue it. A queued PLAY replaces earlier queued
  // PLAYs (last one wins); controls with nothing loaded are harmless no-ops either way.
  whenReady (fn, isPlay) {
    if (this.apiReady) return fn();
    if (!window.__ytrApiLoading) return fn(); // API never requested => nothing loaded => no-op paths
    if (isPlay) this.queue = this.queue.filter((q) => !q.isPlay);
    fn.isPlay = !!isPlay;
    this.queue.push(fn);
  },

  destroyPlayer () {
    if (this.player) { try { this.player.destroy(); } catch (e) { Log.warn("[YouTubeRemote] destroy", e); } }
    this.player = null;
    this.wantPlay = false;
    this.playlistMode = false;
    if (this.boxEl) this.boxEl.textContent = "";
  },

  showError (msg) {
    this.errorText = msg;
    this.setState("error");
    this.render();
    clearTimeout(this.errorTimer);
    this.errorTimer = setTimeout(() => { this.clearError(); this.setState("stopped"); this.render(); }, this.config.errorSeconds * 1000);
  },

  clearError () { clearTimeout(this.errorTimer); this.errorText = ""; },

  setState (s) {
    const changed = this.status.state !== s;
    this.status.state = s;
    if (changed) this.emit();
  },

  emit () { this.sendNotification("YOUTUBE_STATE", Object.assign({}, this.status)); },

  clamp (v, fallback) {
    const n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
    if (!isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, Math.round(n)));
  }
});

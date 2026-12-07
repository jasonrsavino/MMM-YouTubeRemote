/* MMM-YouTubeRemote — play a YouTube video on the mirror, driven only by notifications.
 *
 * In:  YOUTUBE_PLAY   string URL | bare video ID | { url } | { id }  (optional start time from t=/start=)
 *      YOUTUBE_PAUSE, YOUTUBE_RESUME, YOUTUBE_STOP
 *      YOUTUBE_VOLUME number | numeric string | { volume }   (0–100, clamped)
 * Out: YOUTUBE_STATE  { state: "playing"|"paused"|"stopped"|"error", videoId, volume }
 *
 * The YouTube IFrame API is loaded lazily on the first PLAY, so an idle mirror never contacts
 * YouTube. Nothing ever autoplays on page load. Hiding the module (e.g. MMM-pages switching
 * pages) pauses playback.
 */
/* global Module, Log, YT, parseYouTube */
Module.register("MMM-YouTubeRemote", {
  defaults: {
    defaultVolume: 10,   // 0–100; start low
    page: null,          // MMM-pages index to switch to on PLAY (null = don't switch)
    errorSeconds: 10,    // how long an error message stays on screen
    captions: false,     // false = keep YouTube captions off (some videos turn them on by default)
    host: "https://www.youtube-nocookie.com"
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
    this.status = { state: "stopped", videoId: null, volume: this.clamp(this.config.defaultVolume, 10) };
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
      default:
    }
  },

  suspend () { this.pause(); },

  // ---- commands ------------------------------------------------------------------------------
  play (payload) {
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

  startVideo (v) {
    this.destroyPlayer();
    this.wantPlay = true; // after destroyPlayer(); a PAUSE/hide queued behind this PLAY clears it
    this.captionsApplied = false;
    this.status.videoId = v.id;
    this.setState("stopped"); // a replaced video isn't "playing" until the new player says so
    const slot = document.createElement("div");
    this.boxEl.appendChild(slot);
    this.player = new YT.Player(slot, {
      host: this.config.host,
      width: "100%", height: "100%",
      videoId: v.id,
      playerVars: { start: v.start || 0, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3 },
      events: {
        onReady: (e) => {
          e.target.setVolume(this.status.volume);
          e.target.unMute();
          if (this.wantPlay) e.target.playVideo(); // a pause/hide during loading wins
        },
        onStateChange: (e) => this.onPlayerStateChange(e),
        onError: (e) => this.onPlayerError(e)
      }
    });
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

  // ---- player events -------------------------------------------------------------------------
  onPlayerStateChange (e) {
    if (!this.player && e.data !== 0) return;
    if (e.data === 1 && !this.wantPlay) { this.player.pauseVideo(); return this.setState("paused"); }
    if (e.data === 1) {
      // YouTube loads its captions module once playback begins; switch it off then.
      if (!this.captionsApplied) { this.captionsApplied = true; this.applyCaptions(this.player); }
      this.setState("playing");
    }
    else if (e.data === 2) this.setState("paused");
    else if (e.data === 0) this.stop();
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

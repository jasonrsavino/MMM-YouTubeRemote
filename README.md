# MMM-YouTubeRemote

A [MagicMirror²](https://magicmirror.builders) module that plays a YouTube video on your mirror,
controlled entirely by notifications. Paste a link on your phone and play, pause, stop or change
the volume, for example through [MMM-Remote-Control](https://github.com/Jopyth/MMM-Remote-Control)'s
HTTP API.

It was built for workout and yoga videos on a full-length mirror, but it works anywhere.

- Uses YouTube's official IFrame Player API (via `youtube-nocookie.com`).
- No on-screen controls and no touch needed.
- Nothing autoplays on page load. The YouTube player script isn't even loaded until the first
  play request, so an idle mirror never contacts YouTube.
- Hiding the module (for example [MMM-pages](https://github.com/edward-shen/MMM-pages) switching
  pages) pauses the video.
- Starts quietly by default (volume 10), with captions off.
- Playlists: play a list of videos from any position, with optional loop. An optional import API
  (needs [yt-dlp](https://github.com/yt-dlp/yt-dlp)) saves public/unlisted YouTube playlists on
  the mirror, so a phone remote can list them and play any video.

## Install

```sh
cd ~/MagicMirror/modules
git clone https://github.com/jasonrsavino/MMM-YouTubeRemote.git
cd MMM-YouTubeRemote && npm ci --omit=dev
```

The only dependency is `express` (for the playlist API's JSON body parser); it is declared here
rather than borrowed from MagicMirror's own copy. For playlist **import** only, install the
[yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) standalone binary. It only reads the list
(`--flat-playlist`) and never downloads video.

## Config

```js
{
  module: "MMM-YouTubeRemote",
  position: "upper_third",          // any region; the player fills the region's width at 16:9
  config: {
    defaultVolume: 10,              // 0–100
    page: null,                     // MMM-pages page index to switch to on play (null = don't switch)
    errorSeconds: 10,               // how long error messages stay on screen
    captions: false,                // false = switch YouTube captions off when a video starts
    host: "https://www.youtube-nocookie.com",
    loop: false,                    // playlist loop at startup (YOUTUBE_LOOP changes it)
    maxPlaylist: 200,               // IFrame API limit; longer lists play 200 from the chosen video
    apiKey: "",                     // set to enable the playlist import API (see below)
    ytdlpPath: "yt-dlp"             // full path if yt-dlp isn't on MagicMirror's PATH
  }
}
```

The player is `width: 100%` of its region with `aspect-ratio: 16/9`. To place or size the region,
use your own `config/custom.css`.

## Notifications

| In | Payload | Effect |
|---|---|---|
| `YOUTUBE_PLAY` | URL string, bare 11-char video ID, `{ url }` or `{ id }` | Loads and plays the video (replacing any current one). Honors `t=` / `start=`. Switches to `page` if set. |
| `YOUTUBE_PLAY` | `{ playlist: [videoId, ...], index }` | Plays the list from `index`, then continues through it. Stops after the last video unless loop is on. |
| `YOUTUBE_LOOP` | `true` / `false` (or `"true"` / `"false"`, `{ loop }`) | Turns playlist loop on/off, kept for later plays. |
| `YOUTUBE_PAUSE` | – | Pauses. |
| `YOUTUBE_RESUME` | – | Resumes a paused video. |
| `YOUTUBE_STOP` | – | Unloads the video and clears the area. |
| `YOUTUBE_VOLUME` | number, numeric string or `{ volume }` | Sets the volume (0–100, clamped) and remembers it for the next video. |

| Out | Payload |
|---|---|
| `YOUTUBE_STATE` | `{ state: "playing" \| "paused" \| "stopped" \| "error", videoId, volume, loop }`, sent on every change |

## Playlist import API (optional)

When `apiKey` is set, the module's node_helper serves these routes on MagicMirror's own server
(same origin as the mirror). Every request needs the header `Authorization: apiKey <apiKey>`.
With no `apiKey`, every route returns 403.

| Method & path | Body | Returns |
|---|---|---|
| `GET /MMM-YouTubeRemote/playlists` | – | `{ playlists: [{ listId, title, url, importedAt, videos: [{ id, title, duration }] }] }` |
| `POST /MMM-YouTubeRemote/playlists` | `{ url }` (playlist link) | `{ playlist, skipped }`. Private, deleted and members-only videos are skipped. |
| `POST /MMM-YouTubeRemote/playlists/<listId>/refresh` | – | Same as import, re-reading the playlist |
| `DELETE /MMM-YouTubeRemote/playlists/<listId>` | – | `{ ok: true }` |

Errors: 400 (not a playlist link; Mixes and Watch later / Liked aren't supported), 404, 422 (no
playable videos), 429 (another import is running), 502 (yt-dlp failed; the message says why).
Saved playlists live in `data/playlists.json` inside the module folder. Limits: 50 playlists,
500 videos each. Keep yt-dlp current (`yt-dlp -U`): YouTube changes break old versions.

Accepted links include `youtube.com/watch?v=…`, `youtu.be/…`, `/shorts/…`, `/live/…`, `/embed/…`,
`m.` and `music.` hosts, and `youtube-nocookie.com`. Anything else shows "Not a YouTube link".
Videos whose owners disallow embedding show a message instead of playing. Ads may play, because
this is the standard YouTube player.

### Example: MMM-Remote-Control

```sh
# play (send the URL in a JSON body, since URLs contain slashes)
curl -X POST -H "Authorization: apiKey $KEY" -H "Content-Type: application/json" \
     -d '{"url":"https://youtu.be/VIDEO_ID"}' http://mirror:8080/api/notification/YOUTUBE_PLAY
curl -H "Authorization: apiKey $KEY" http://mirror:8080/api/notification/YOUTUBE_PAUSE
curl -H "Authorization: apiKey $KEY" http://mirror:8080/api/notification/YOUTUBE_VOLUME/25
```

`youtube-url.js` (the link parser) also works in a browser (`window.parseYouTube`) if your remote
UI wants to validate links before sending them.

### Browsers and kiosks
Playing with sound requires the page to be allowed to autoplay audible media. Electron (the
default MagicMirror client) allows this. A kiosk browser may need its autoplay policy relaxed, for
example the GeckoView permission `PERMISSION_AUTOPLAY_AUDIBLE` or Firefox's
`media.autoplay.default = 0`.

## Development
`npm test` runs the tests (Node 22+; they need no `npm install`).

## Releasing

The MagicMirror in the office runs this module from a git clone, so MagicMirror's update notice
appears as soon as `main` has a commit the Pi doesn't. Only merge to `main` when releasing:

1. Work on a branch; `npm test` passes.
2. Bump `version` in `package.json` (semver), merge the branch to `main`.
3. Tag it (annotated, so `--follow-tags` sends it): `git tag -a vX.Y.Z -m vX.Y.Z`, then push:
   `git push origin main --follow-tags`.
4. On the Pi: `git -C ~/MagicMirror/modules/MMM-YouTubeRemote pull` (plus `npm ci --omit=dev` in the
   module if `package-lock.json` changed), then `pm2 restart MagicMirror` if
   `node_helper.js` changed (the Mirror page reloads itself), otherwise just refresh the page
   (`mm-api refresh`).

## License
MIT

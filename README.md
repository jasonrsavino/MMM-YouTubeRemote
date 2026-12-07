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

## Install

```sh
cd ~/MagicMirror/modules
git clone https://github.com/jasonrsavino/MMM-YouTubeRemote.git
```

No dependencies, so there is no `npm install`.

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
    host: "https://www.youtube-nocookie.com"
  }
}
```

The player is `width: 100%` of its region with `aspect-ratio: 16/9`. To place or size the region,
use your own `config/custom.css`.

## Notifications

| In | Payload | Effect |
|---|---|---|
| `YOUTUBE_PLAY` | URL string, bare 11-char video ID, `{ url }` or `{ id }` | Loads and plays the video (replacing any current one). Honors `t=` / `start=`. Switches to `page` if set. |
| `YOUTUBE_PAUSE` | – | Pauses. |
| `YOUTUBE_RESUME` | – | Resumes a paused video. |
| `YOUTUBE_STOP` | – | Unloads the video and clears the area. |
| `YOUTUBE_VOLUME` | number, numeric string or `{ volume }` | Sets the volume (0–100, clamped) and remembers it for the next video. |

| Out | Payload |
|---|---|
| `YOUTUBE_STATE` | `{ state: "playing" \| "paused" \| "stopped" \| "error", videoId, volume }`, sent on every change |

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
`npm test` runs the link-parser tests (Node 22+, no dependencies).

## License
MIT

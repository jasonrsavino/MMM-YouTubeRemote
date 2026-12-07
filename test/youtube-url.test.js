"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseYouTube } = require("../youtube-url.js");

const ID = "dQw4w9WgXcQ";
const ok = (input, id, start = 0) => assert.deepEqual(parseYouTube(input), { id, start }, input);
const bad = (input) => assert.equal(parseYouTube(input), null, String(input));

test("watch URLs", () => {
  ok(`https://www.youtube.com/watch?v=${ID}`, ID);
  ok(`https://www.youtube.com/watch?v=${ID}&t=90`, ID, 90);
  ok(`https://www.youtube.com/watch?v=${ID}&t=90s`, ID, 90);
  ok(`https://www.youtube.com/watch?v=${ID}&t=1m30s`, ID, 90);
  ok(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`, ID, 3723);
  ok(`https://www.youtube.com/watch?v=${ID}&list=PLabcdefghijklmnop&index=2`, ID);
  ok(`https://m.youtube.com/watch?v=${ID}`, ID);
  ok(`https://music.youtube.com/watch?v=${ID}`, ID);
  ok(`youtube.com/watch?v=${ID}`, ID);
});

test("short, shorts, live, embed, nocookie", () => {
  ok(`https://youtu.be/${ID}?t=42`, ID, 42);
  ok(`https://youtu.be/${ID}?si=abcDEF123`, ID);
  ok(`https://www.youtube.com/shorts/${ID}`, ID);
  ok(`https://www.youtube.com/live/${ID}?feature=share`, ID);
  ok(`https://www.youtube.com/embed/${ID}`, ID);
  ok(`https://www.youtube-nocookie.com/embed/${ID}?start=5`, ID, 5);
});

test("bare id and whitespace", () => {
  ok(ID, ID);
  ok(`  https://youtu.be/${ID}\n`, ID);
});

test("rejects non-YouTube and malformed input", () => {
  bad("");
  bad("   ");
  bad(null);
  bad(undefined);
  bad(42);
  bad("hello");
  bad("https://vimeo.com/123456");
  bad(`https://evil.com/watch?v=${ID}`);
  bad(`https://youtube.com.evil.com/watch?v=${ID}`);
  bad("https://www.youtube.com/watch?v=short");
  bad("https://www.youtube.com/watch?v=dQw4w9WgXc!");
  bad(`javascript:alert(1)//${ID}`);
  bad("https://www.youtube.com/");
  bad("dQw4w9WgXcQQ");
});

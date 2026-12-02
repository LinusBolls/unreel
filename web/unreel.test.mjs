import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const source = readFileSync(new URL("./unreel.js", import.meta.url), "utf8");

function page(path, body = "", { innerHeight = 800 } = {}) {
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, {
    url: `https://www.instagram.com${path}`,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  dom.window.innerHeight = innerHeight;
  dom.window.eval(source);
  dom.window.__unreel.sweep();
  return dom.window;
}

const { decide, reelId, isProfile, isAlgorithmicFeed, withoutReels } = page("/").__unreel;
const NOW = 100_000;
const tapIn = (from) => ({ from, at: NOW - 100 });
// The copy moves results out of jsdom's realm, where deepEqual would reject their prototypes.
const go = (from, to, { open = null, tap = null, now = NOW } = {}) =>
  JSON.parse(JSON.stringify(decide({ from, to, open, tap, now })));

test("identifies reels across every URL shape Instagram uses", () => {
  assert.equal(reelId("/reel/ABC/"), "ABC");
  assert.equal(reelId("/reels/ABC/"), "ABC");
  assert.equal(reelId("/someone/reel/ABC/"), "ABC");
  assert.equal(reelId("/explore/reels/ABC/"), "ABC");
  assert.equal(reelId("/reels/"), null);
  assert.equal(reelId("/someone/reels/"), null);
  assert.equal(reelId("/p/ABC/"), null);
});

test("does not mistake routes for profiles", () => {
  assert.ok(isProfile("/someone/"));
  assert.ok(isProfile("/someone/reels/"));
  for (const path of ["/", "/explore/", "/reels/", "/direct/inbox/", "/p/ABC/"]) assert.ok(!isProfile(path), path);
});

test("treats only the people-based feeds as allowed on home", () => {
  const feed = (path) => isAlgorithmicFeed(new URL(path, "https://www.instagram.com"));
  assert.ok(feed("/"));
  assert.ok(feed("/?variant=home"));
  assert.ok(!feed("/?variant=following"));
  assert.ok(!feed("/?variant=favorites"));
  assert.ok(!feed("/direct/inbox/"));
});

test("always blocks the Reels tab", () => {
  assert.deepEqual(go("/", "/reels/", { tap: tapIn("/") }), { allow: false, redirect: "/" });
  assert.deepEqual(go("/direct/inbox/", "/reels/"), { allow: false, redirect: "/direct/inbox/" });
  assert.deepEqual(go("/reels/", "/reels/"), { allow: false, redirect: "/" });
});

test("blocks a reel opened from home or Explore, even with a tap", () => {
  assert.equal(go("/", "/reel/A/", { tap: tapIn("/") }).allow, false);
  assert.equal(go("/explore/", "/reel/A/", { tap: tapIn("/explore/") }).allow, false);
});

test("blocks a cold load of a reel", () => {
  assert.deepEqual(go("/", "/reel/A/"), { allow: false, redirect: "/" });
});

test("lets a tap in a chat or on a profile open that one reel", () => {
  const thread = "/direct/t/1/";
  assert.deepEqual(go(thread, "/reel/A/", { tap: tapIn(thread) }), { allow: true, open: { id: "A", opener: thread } });
  assert.equal(go("/someone/", "/someone/reel/A/", { tap: tapIn("/someone/") }).allow, true);
  assert.equal(go("/someone/reels/", "/someone/reel/A/", { tap: tapIn("/someone/reels/") }).allow, true);
});

test("ignores a stale tap", () => {
  const thread = "/direct/t/1/";
  assert.equal(go(thread, "/reel/A/", { tap: { from: thread, at: NOW - 5000 } }).allow, false);
});

test("keeps the open reel but sends the next suggested reel back to the chat", () => {
  const open = { id: "A", opener: "/direct/t/1/" };
  assert.deepEqual(go("/reel/A/", "/reel/A/comments/", { open }), { allow: true, open });
  assert.deepEqual(go("/reel/A/", "/reel/B/", { open, tap: tapIn("/reel/A/") }), { allow: false, redirect: open.opener });
});

test("leaving a reel forgets it", () => {
  const open = { id: "A", opener: "/direct/t/1/" };
  assert.deepEqual(go("/reel/A/", "/direct/t/1/", { open }), { allow: true, open: null });
});

test("leaves ordinary pages alone", () => {
  for (const to of ["/", "/explore/", "/direct/inbox/", "/p/A/", "/someone/", "/someone/reels/", "/accounts/login/"]) {
    assert.equal(go("/", to).allow, true, to);
  }
});

const NAV = `<nav><div><div><a href="/">Home</a></div><div><span><a href="/reels/">Reels</a></span></div><div><a href="/direct/inbox/">DMs</a></div></div></nav>`;

test("removes only the Reels tab from the nav, wrapper included", () => {
  const { document } = page("/", NAV);
  const wrapper = document.querySelector('a[href="/reels/"]').parentElement.parentElement;
  assert.ok(wrapper.hasAttribute("data-unreel-hidden"));
  assert.ok(!document.querySelector('a[href="/"]').closest("[data-unreel-hidden]"));
  assert.ok(!document.querySelector('a[href="/direct/inbox/"]').closest("[data-unreel-hidden]"));
});

test("does not touch usernames that merely start with reels", () => {
  const { document } = page("/", `<a href="/reels_fan/">reels_fan</a>`);
  assert.ok(!document.querySelector("a").hasAttribute("data-unreel-hidden"));
});

const FEED = `<main><article id="reel"><a href="/someone/reel/A/">x</a></article><article id="post"><a href="/p/B/">x</a></article></main>`;

test("removes reels from the home feed and keeps posts", () => {
  const { document } = page("/", FEED);
  assert.ok(document.querySelector("#reel").hasAttribute("data-unreel-collapsed"));
  assert.ok(!document.querySelector("#post").hasAttribute("data-unreel-collapsed"));
});

test("masks the Explore grid only until a search is made", () => {
  assert.ok(page("/explore/").document.documentElement.classList.contains("unreel-explore"));
  assert.ok(!page("/explore/?q=cats").document.documentElement.classList.contains("unreel-explore"));
  assert.ok(!page("/explore/tags/cats/").document.documentElement.classList.contains("unreel-explore"));
});

test("keeps reel links in chats and on profiles", () => {
  for (const path of ["/direct/t/1/", "/someone/"]) {
    assert.ok(!page(path).document.documentElement.classList.contains("unreel-no-reel-links"), path);
  }
  assert.ok(page("/p/A/").document.documentElement.classList.contains("unreel-no-reel-links"));
});

const feedPage = (...types) =>
  JSON.stringify({
    data: {
      xdt_api__v1__feed__timeline__connection: {
        edges: types.map((product_type) => ({ node: { media: { product_type } } })),
        page_info: { has_next_page: true },
      },
    },
  });
const typesIn = (text) =>
  JSON.parse(text).data.xdt_api__v1__feed__timeline__connection.edges.map((edge) => edge.node.media.product_type);

test("removes Reels from a feed response and keeps everything else", () => {
  const result = withoutReels(feedPage("clips", "feed", "clips", "carousel_container"));
  assert.deepEqual([...typesIn(result)], ["feed", "carousel_container"]);
  assert.equal(JSON.parse(result).data.xdt_api__v1__feed__timeline__connection.page_info.has_next_page, true);
});

test("finds the feed when it is nested inside the page's embedded data", () => {
  const embedded = JSON.stringify({ require: [["Relay", { result: JSON.parse(feedPage("clips", "feed")) }]] });
  const edges = JSON.parse(withoutReels(embedded)).require[0][1].result.data.xdt_api__v1__feed__timeline__connection.edges;
  assert.equal(edges.length, 1);
});

test("leaves other responses and half-downloaded feeds untouched", () => {
  const profileReels = JSON.stringify({ data: { user_reels: [{ product_type: "clips" }] } });
  assert.equal(withoutReels(profileReels), profileReels);
  const partial = feedPage("clips").slice(0, 60);
  assert.equal(withoutReels(partial), partial);
});

test("filters each document of a multi-part response", () => {
  const result = withoutReels(`${feedPage("clips", "feed")}\n${feedPage("feed", "clips")}`).split("\n");
  assert.deepEqual([...typesIn(result[0])], ["feed"]);
  assert.deepEqual([...typesIn(result[1])], ["feed"]);
});

function reelViewer(window, videoHeight) {
  const video = window.document.querySelector("video");
  const pager = window.document.querySelector("#pager");
  video.getBoundingClientRect = () => ({ height: videoHeight });
  pager.style.overflowY = "scroll";
  Object.defineProperty(pager, "scrollHeight", { value: 2400 });
  Object.defineProperty(pager, "clientHeight", { value: 800 });
  window.__unreel.sweep();
  return pager.style.overflowY;
}

const VIEWER = `<div id="pager"><div><video></video></div></div>`;

test("freezes a full-screen reel pager in a chat", () => {
  assert.equal(reelViewer(page("/direct/t/1/", VIEWER), 800), "hidden");
});

test("leaves the chat scrollable around a small inline video", () => {
  assert.equal(reelViewer(page("/direct/t/1/", VIEWER), 200), "scroll");
});

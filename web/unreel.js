// Injected at document start into the main frame of instagram.com by InstagramView.swift.
// Blocking keys off URLs, not on-screen text, so it holds in every language.
(function () {
  if (window.__unreel) return;

  const TAP_WINDOW_MS = 2000;
  const NOT_USERNAMES = new Set([
    "p", "reel", "reels", "stories", "explore", "direct", "accounts", "about",
    "legal", "directory", "web", "challenge", "your_activity", "settings", "tv",
  ]);

  const reelId = (path) => path.match(/^\/(?:[^/]+\/)?reels?\/([^/]+)/)?.[1] ?? null;
  const isReelsTab = (path) => /^\/(?:explore\/)?reels\/?$/.test(path);

  const FOLLOWING_FEED = "/?variant=following";
  const PEOPLE_FEEDS = new Set(["following", "favorites"]);

  // "For you" is where suggested posts come from. The Following feed has none, so home always opens that.
  function isAlgorithmicFeed(url) {
    return url.pathname === "/" && !PEOPLE_FEEDS.has(url.searchParams.get("variant"));
  }

  function isProfile(path) {
    const match = path.match(/^\/([^/]+)(?:\/(?:reels|tagged))?\/?$/);
    return match !== null && !NOT_USERNAMES.has(match[1].toLowerCase());
  }

  // A reel may only be opened by a tap in a chat or on a profile: the places where you asked for that one reel.
  const canOpenReel = (path) => path.startsWith("/direct/") || isProfile(path);

  /**
   * Decides whether a navigation may happen. Pure, so every rule is unit-testable.
   * `open` is the reel currently allowed, as `{ id, opener }`. `tap` is the last tap, as `{ from, at }`.
   * Returns `{ allow: true, open }` with the next open reel, or `{ allow: false, redirect }`.
   */
  function decide({ from, to, open, tap, now }) {
    const fallback = open?.opener ?? (reelId(from) || isReelsTab(from) ? "/" : from);
    if (isReelsTab(to)) return { allow: false, redirect: fallback };

    const id = reelId(to);
    if (id === null) return { allow: true, open: null };
    if (id === open?.id) return { allow: true, open };

    const tapped = tap !== null && now - tap.at < TAP_WINDOW_MS && canOpenReel(tap.from);
    if (open === null && tapped) return { allow: true, open: { id, opener: tap.from } };
    return { allow: false, redirect: fallback };
  }

  const FEED_KEY = "xdt_api__v1__feed__timeline__connection";

  function dropReelsFromFeeds(value) {
    if (Array.isArray(value)) return value.forEach(dropReelsFromFeeds);
    if (value === null || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === FEED_KEY && Array.isArray(child?.edges)) {
        child.edges = child.edges.filter((edge) => edge?.node?.media?.product_type !== "clips");
      } else {
        dropReelsFromFeeds(child);
      }
    }
  }

  /**
   * Removes Reels from feed data, line by line since a response can hold several JSON documents.
   * This has to happen before Instagram sees the data: its feed sizes itself from what it was given, so
   * hiding posts afterwards leaves it rendering too few and the screen blank. Anything else passes through untouched.
   */
  function withoutReels(text) {
    if (!text.includes(FEED_KEY) || !text.includes('"clips"')) return text;
    return text
      .split("\n")
      .map((line) => {
        let document;
        try {
          document = JSON.parse(line);
        } catch {
          return line; // Still downloading, or not JSON.
        }
        dropReelsFromFeeds(document);
        return JSON.stringify(document);
      })
      .join("\n");
  }

  function filterFeedResponses() {
    for (const property of ["responseText", "response"]) {
      const native = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, property);
      Object.defineProperty(XMLHttpRequest.prototype, property, {
        ...native,
        get() {
          const value = native.get.call(this);
          return typeof value === "string" ? withoutReels(value) : value;
        },
      });
    }
  }

  const STYLE = `
    html.unreel-blocked body { visibility: hidden !important; }
    [data-unreel-hidden] { display: none !important; }
    /* For the first page of the feed, which is embedded in the HTML. It isn't filtered like later pages, because an empty first page stops the feed loading.
       Keeps a 1px box: the feed only renders posts near the screen, and a post with no box at all stops it rendering any more. */
    [data-unreel-collapsed] {
      height: 1px !important; min-height: 1px !important; margin: 0 !important; padding: 0 !important;
      border: 0 !important; overflow: hidden !important; visibility: hidden !important;
    }
    html.unreel-no-reel-links a[href*="/reel/"] { display: none !important; }
    /* Everything under the search bar: the grid, its spinner and its error message. */
    html.unreel-explore main > div { visibility: hidden !important; }
    /* The Following title links back to "For you", which home never shows, so its arrow would do nothing. */
    a[href="/"]:has(span) { pointer-events: none; }
    a[href="/"]:has(span) svg { display: none !important; }
    /* The "Use the app" banner above the tab bar. It has no label to match, and its text is translated. */
    main ~ div [style*="--x-width"]:has(> div > button) { display: none !important; }
    [aria-label="Open app" i], [aria-label="Use app" i], [aria-label="Open in app" i],
    [aria-label="App verwenden" i], [aria-label="In der App öffnen" i],
    a[href*="app.link"] { display: none !important; }
  `;

  function readSession(key) {
    const value = sessionStorage.getItem(key);
    return value === null ? null : JSON.parse(value);
  }

  const isLoggedIn = () => document.cookie.includes("ds_user_id");

  function leaveForFollowingFeed() {
    document.documentElement.classList.add("unreel-blocked");
    location.replace(FOLLOWING_FEED);
  }

  // Reads the stored state, so a full page load mid-flow still decides correctly.
  function navigate(from, to) {
    const verdict = decide({
      from,
      to,
      open: readSession("unreel.open"),
      tap: readSession("unreel.tap"),
      now: Date.now(),
    });
    if (verdict.allow) {
      sessionStorage.setItem("unreel.open", JSON.stringify(verdict.open));
      return true;
    }
    document.documentElement.classList.add("unreel-blocked");
    location.replace(verdict.redirect);
    return false;
  }

  function hideOwnWrapper(link) {
    let element = link;
    while (
      element.parentElement &&
      element.parentElement !== document.body &&
      element.parentElement.querySelectorAll("a, [role=link]").length === 1
    ) {
      element = element.parentElement;
    }
    element.setAttribute("data-unreel-hidden", "");
  }

  // Instagram's reel viewer pages to the next suggested reel by scrolling, so freezing that scroller stops the feed.
  function lockReelPager() {
    for (const video of document.querySelectorAll("video")) {
      if (video.getBoundingClientRect().height < window.innerHeight * 0.6) continue;
      for (let element = video.parentElement; element; element = element.parentElement) {
        const scrolls = /auto|scroll/.test(getComputedStyle(element).overflowY);
        if (scrolls && element.scrollHeight > element.clientHeight * 1.5) {
          element.style.setProperty("overflow-y", "hidden", "important");
          break;
        }
      }
    }
  }

  function sweep() {
    const path = location.pathname;
    const onExploreGrid = /^\/explore\/?$/.test(path) && !new URLSearchParams(location.search).get("q");
    const root = document.documentElement;
    root.classList.toggle("unreel-explore", onExploreGrid);
    root.classList.toggle("unreel-no-reel-links", !path.startsWith("/direct/") && !isProfile(path) && reelId(path) === null);

    for (const link of document.querySelectorAll('a[href^="/reels/"]:not([data-unreel-hidden])')) hideOwnWrapper(link);

    if (path === "/") {
      const reels = document.querySelectorAll('article:has(a[href*="/reel/"]):not([data-unreel-collapsed])');
      for (const post of reels) post.setAttribute("data-unreel-collapsed", "");
      // A first page of only Reels leaves nothing on screen, and the feed won't load more until it sees a scroll.
      if (reels.length > 0) {
        window.scrollBy(0, 1);
        window.scrollBy(0, -1);
      }
    }
    if (path.startsWith("/direct/") || reelId(path) !== null) lockReelPager();
  }

  window.__unreel = { decide, reelId, isProfile, isAlgorithmicFeed, withoutReels, sweep };

  if (isLoggedIn() && isAlgorithmicFeed(new URL(location.href))) return leaveForFollowingFeed();

  let currentPath = location.pathname;
  if (!navigate(document.referrer.startsWith(location.origin) ? new URL(document.referrer).pathname : "/", currentPath)) return;

  filterFeedResponses();

  const style = document.createElement("style");
  style.textContent = STYLE;
  document.documentElement.appendChild(style);

  document.addEventListener(
    "pointerdown",
    () => sessionStorage.setItem("unreel.tap", JSON.stringify({ from: location.pathname, at: Date.now() })),
    { capture: true, passive: true },
  );

  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function (state, title, url) {
      if (url !== undefined && url !== null) {
        const target = new URL(url, location.href);
        // Rewritten in place, so tapping Home switches feed without reloading the page.
        if (isLoggedIn() && isAlgorithmicFeed(target)) return original.call(this, state, title, FOLLOWING_FEED);
        const to = target.pathname;
        if (to !== currentPath) {
          if (!navigate(currentPath, to)) return;
          currentPath = to;
        }
      }
      return original.apply(this, arguments);
    };
  }

  // Catches every route change the history hooks can't see, such as back and forward.
  setInterval(() => {
    if (isLoggedIn() && isAlgorithmicFeed(new URL(location.href))) return leaveForFollowingFeed();
    if (location.pathname === currentPath) return;
    if (navigate(currentPath, location.pathname)) currentPath = location.pathname;
  }, 250);

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      sweep();
    });
  }).observe(document, { childList: true, subtree: true });
})();

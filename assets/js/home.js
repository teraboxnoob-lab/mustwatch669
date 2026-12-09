(() => {
  const BATCH_SIZE = 20;
  const MEDIA_PREVIEW_LIMIT = 4;

  const feed = document.getElementById("feed");
  const searchInput = document.getElementById("search-input");
  const searchClearBtn = document.getElementById("search-clear");
  const searchKbd = document.getElementById("search-kbd");
  const searchMeta = document.getElementById("search-meta");
  const searchResults = document.getElementById("search-results");
  const totalStat = document.getElementById("stat-total");
  const rangeStat = document.getElementById("stat-range");
  const missingStat = document.getElementById("stat-missing");
  const unnumberedStat = document.getElementById("stat-unnumbered");
  const tgHeaderCount = document.getElementById("tg-header-count");
  const loaderRow = document.getElementById("loader-row");
  const unnumberedBtn = document.getElementById("unnumbered-btn");
  const backToTopBtn = document.getElementById("back-to-top");
  const scrollIndicator = document.getElementById("scroll-indicator");
  const fastScroller = document.getElementById("fast-scroller");
  const fastScrollerTrack = document.getElementById("fast-scroller-track");
  const fastScrollerThumb = document.getElementById("fast-scroller-thumb");
  const fastScrollerTooltip = document.getElementById("fast-scroller-tooltip");

  const SUGGESTION_LIMIT = 8;
  const DEFAULT_HINT = "Type a post number (e.g. 392) to jump straight to it, or type text to see matching posts.";

  let allPosts = [];
  let unnumberedPosts = [];
  let currentList = [];
  let renderedCount = 0;
  let currentSection = "numbered";
  let observer = null;
  let activeSuggestions = [];
  let activeIndex = -1;
  let postNumberMap = new Map();

  let currentIndex = 0;
  let lastRenderedDateKey = null;
  let indicatorObserver = null;
  let isDragging = false;
  let indicatorHideTimer = null;
  let cachedTrackRect = null;
  let cachedThumbHeight = 48;
  let indicatorRAF = null;
  let pendingIndicatorIndex = -1;

  let currentOrder = "desc";
  try {
    localStorage.removeItem("mustwatch_sort_order");
  } catch (_) {}

  function getOrderedList(posts, order, isNumbered) {
    const list = posts.slice();
    if (isNumbered) {
      return order === "desc"
        ? list.sort((a, b) => Number(b.post_id || 0) - Number(a.post_id || 0))
        : list.sort((a, b) => Number(a.post_id || 0) - Number(b.post_id || 0));
    } else {
      return list.sort((a, b) => {
        const tA = a.date ? new Date(a.date).getTime() : 0;
        const tB = b.date ? new Date(b.date).getTime() : 0;
        if (tA !== tB) {
          return order === "desc" ? tB - tA : tA - tB;
        }
        return 0;
      });
    }
  }

  function getCurrentBaseList() {
    return currentSection === "numbered" ? allPosts : unnumberedPosts;
  }

  function updateOrderUI() {
    document.querySelectorAll(".sort-btn").forEach((btn) => {
      const isActive = btn.dataset.order === currentOrder;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
    if (rangeStat && allPosts.length > 0) {
      const maxId = allPosts[allPosts.length - 1].post_id;
      rangeStat.textContent = currentOrder === "desc" ? `${maxId} – 1` : `1 – ${maxId}`;
    }
  }

  function setOrder(order) {
    if (currentOrder === order) return;
    currentOrder = order;
    updateOrderUI();
    const sorted = getOrderedList(getCurrentBaseList(), currentOrder, currentSection === "numbered");
    resetFeed(sorted);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function permalink(post) {
    return typeof post.post_id === "number"
      ? `post.html?id=${post.post_id}`
      : `post.html?uid=${encodeURIComponent(post.post_id)}`;
  }

  function mediaHtml(post) {
    const media = post.media || [];
    if (media.length === 0) {
      return `<div class="no-media">No media for this post</div>`;
    }

    if (media.length === 1) {
      const m = media[0];
      const tag = m.type === "video"
        ? `<img data-src="${Archive.mediaUrl(m.path)}" alt="" class="lazy-thumb"><span class="badge-video">▶ Video</span>`
        : `<img data-src="${Archive.mediaUrl(m.path)}" alt="" class="lazy-thumb">`;
      return `<a href="${permalink(post)}">${tag}</a>`;
    }

    const shown = media.slice(0, MEDIA_PREVIEW_LIMIT);
    const extra = media.length - shown.length;
    const items = shown.map((m, i) => {
      const isLast = i === shown.length - 1 && extra > 0;
      const videoBadge = m.type === "video" ? `<span class="badge-video">▶</span>` : "";
      return `<div class="feed-media-tile">
        <img data-src="${Archive.mediaUrl(m.path)}" alt="" class="lazy-thumb">
        ${videoBadge}
        ${isLast ? `<div class="extra-count">+${extra}</div>` : ""}
      </div>`;
    }).join("");
    return `<a href="${permalink(post)}"><div class="feed-media-grid count-${shown.length}">${items}</div></a>`;
  }

  function linksHtml(links) {
    if (!links || links.length === 0) return "";
    if (links.length === 1) {
      return `<div class="feed-links single tg-inline-btns">
        <a class="link-btn" href="${links[0]}" target="_blank" rel="noopener noreferrer">
          <span>▶ Watch / Open</span>
          <span class="tg-ext-arrow">↗</span>
        </a>
      </div>`;
    }
    const chips = links.map((l, i) =>
      `<a class="link-btn" href="${l}" target="_blank" rel="noopener noreferrer">
        <span>Link ${i + 1}</span>
        <span class="tg-ext-arrow">↗</span>
      </a>`
    ).join("");
    return `<div class="feed-links tg-inline-btns">${chips}</div>`;
  }

  function formatDividerDate(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const yest = new Date(now.getTime() - 86400000);
    const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;
    let label;
    if (key === todayKey) label = "Today";
    else if (key === yestKey) label = "Yesterday";
    else label = d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
    return { key, label };
  }

  function formatBubbleTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function postHtml(post, index) {
    const timeStr = formatBubbleTime(post.date);
    const fullDate = Archive.formatDate(post.date);
    const plainLabel = typeof post.post_id === "number" ? `POST #${post.post_id}` : "Unnumbered";
    const idLabel = typeof post.post_id === "number"
      ? `<span class="hash">#</span>${post.post_id}`
      : `Unnumbered`;
    const mediaCount = (post.media || []).length;
    const hasVideo = (post.media || []).some((m) => m.type === "video");
    const mediaBadge = mediaCount > 1
      ? `<span class="feed-media-count">${hasVideo ? "🎬" : "🖼"} ${mediaCount}</span>`
      : "";
    const cleanText = Archive.stripLinkLines(post.text).trim();
    const textHtml = cleanText
      ? `<div class="feed-text">${Archive.escapeHtml(cleanText)}</div>`
      : "";

    return `
      <div class="tg-msg-row" id="feed-post-${index}" data-index="${index}" data-label="${Archive.escapeHtml(plainLabel)}">
        <img class="tg-msg-avatar" src="assets/img/profile.jpg" alt="" loading="lazy" />
        <div class="tg-msg-col">
          <article class="feed-post tg-bubble">
            <div class="feed-head">
              <div class="feed-head-left">
                <span class="tg-sender-name">mustwatch69</span>
                ${mediaBadge}
              </div>
              <span class="feed-post-id">${idLabel}</span>
            </div>
            <div class="feed-media">${mediaHtml(post)}</div>
            <div class="feed-body">
              ${textHtml}
              <div class="feed-foot">
                <span class="feed-date" title="${Archive.escapeHtml(fullDate)}">${timeStr || fullDate}</span>
                <a class="feed-view" href="${permalink(post)}">Open <span class="tg-checks">✓✓</span></a>
              </div>
            </div>
          </article>
          ${linksHtml(post.links)}
        </div>
      </div>`;
  }

  // A single persistent observer, fed only the images from freshly-inserted
  // posts (observeLazyImages), instead of re-scanning every image in the
  // document on each render. Re-querying the whole feed on every drag tick
  // of the fast-scroller was the main cause of the scroller feeling stuck.
  function ensureLazyObserver() {
    if (observer) return;
    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const img = entry.target;
          if (img.dataset.src) {
            img.src = img.dataset.src;
            img.removeAttribute("data-src");
          }
          observer.unobserve(img);
        }
      });
    }, { rootMargin: "300px 0px" });
  }

  function observeLazyImages(fromIndex, toIndex) {
    ensureLazyObserver();
    const start = (toIndex - fromIndex > 60) ? Math.max(fromIndex, toIndex - 40) : fromIndex;
    for (let i = start; i < toIndex; i++) {
      const el = document.getElementById(`feed-post-${i}`);
      if (!el) continue;
      el.querySelectorAll(".lazy-thumb[data-src]").forEach((img) => observer.observe(img));
    }
  }

  // Renders every not-yet-rendered post up to (and including) targetIndex in
  // one DOM insert. Used both by normal infinite scroll (small increments)
  // and by the fast-scroller (which can jump straight to index ~1600).
  function renderUpTo(targetIndex) {
    const upto = Math.min(currentList.length, targetIndex + 1);
    if (upto <= renderedCount) return;
    const slice = currentList.slice(renderedCount, upto);
    const parts = [];
    for (let i = 0; i < slice.length; i++) {
      const post = slice[i];
      const divInfo = formatDividerDate(post.date);
      if (divInfo && divInfo.key !== lastRenderedDateKey) {
        lastRenderedDateKey = divInfo.key;
        parts.push(`<div class="tg-date-divider"><span>${Archive.escapeHtml(divInfo.label)}</span></div>`);
      }
      parts.push(postHtml(post, renderedCount + i));
    }
    feed.insertAdjacentHTML("beforeend", parts.join(""));
    const startIndex = renderedCount;
    renderedCount = upto;
    observeLazyImages(startIndex, renderedCount);
    observeIndicator(startIndex);
    loaderRow.style.display = renderedCount < currentList.length ? "flex" : "none";
  }

  function renderNextBatch() {
    renderUpTo(renderedCount + BATCH_SIZE - 1);
  }

  function resetFeed(list) {
    currentList = list;
    renderedCount = 0;
    currentIndex = 0;
    lastRenderedDateKey = null;
    feed.innerHTML = "";
    resetScroller(list.length);
    if (list.length === 0) {
      feed.innerHTML = `<div class="empty-state">No posts match your search.</div>`;
      loaderRow.style.display = "none";
      return;
    }
    renderNextBatch();
  }

  // --- Current-post indicator + fast scroller ---
  // A single IntersectionObserver tracks which post's header is at the top
  // of the viewport as the user scrolls normally. That same "currentIndex"
  // drives both the floating "POST #N" pill and the thumb position on the
  // right-edge scrollbar. Dragging the thumb does the reverse: it picks an
  // index from the drag position, renders every post up to it (posts render
  // as flat HTML with lazy-loaded images, so jumping ahead by hundreds of
  // posts is cheap), then scrolls there.

  function observeIndicator(fromIndex) {
    if (!indicatorObserver) return;
    const start = Math.max(fromIndex, renderedCount - 40);
    for (let i = start; i < renderedCount; i++) {
      const el = document.getElementById(`feed-post-${i}`);
      if (el) indicatorObserver.observe(el);
    }
  }

  function scheduleIndicatorUpdate(idx) {
    pendingIndicatorIndex = idx;
    if (indicatorRAF) return;
    indicatorRAF = requestAnimationFrame(() => {
      indicatorRAF = null;
      if (pendingIndicatorIndex >= 0) {
        updateCurrentIndex(pendingIndicatorIndex, false);
      }
    });
  }

  function setupIndicatorObserver() {
    const headerEl = document.querySelector(".site-header");
    const headerHeight = headerEl ? headerEl.offsetHeight : 54;
    indicatorObserver = new IntersectionObserver((entries) => {
      if (isDragging) return;
      let lastIntersecting = -1;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.isIntersecting) {
          const idx = parseInt(entry.target.dataset.index, 10);
          if (!isNaN(idx)) lastIntersecting = idx;
        }
      }
      if (lastIntersecting >= 0) {
        scheduleIndicatorUpdate(lastIntersecting);
      }
    }, { rootMargin: `-${headerHeight + 4}px 0px -75% 0px`, threshold: 0 });
  }

  function showIndicator() {
    scrollIndicator.classList.add("visible");
    clearTimeout(indicatorHideTimer);
    indicatorHideTimer = setTimeout(() => scrollIndicator.classList.remove("visible"), 1500);
  }

  function updateCurrentIndex(index, fromDrag) {
    currentIndex = Math.max(0, Math.min(index, currentList.length - 1));
    const post = currentList[currentIndex];
    if (!post) return;
    const label = typeof post.post_id === "number" ? `POST #${post.post_id}` : "Unnumbered";
    scrollIndicator.textContent = label;
    showIndicator();
    if (!fromDrag) updateThumbPosition(currentIndex);
  }

  function updateTrackMetrics() {
    if (fastScroller) {
      cachedTrackRect = fastScroller.getBoundingClientRect();
      if (fastScrollerThumb) {
        cachedThumbHeight = fastScrollerThumb.offsetHeight || 48;
      }
    }
  }

  function trackRect() {
    if (!cachedTrackRect || cachedTrackRect.height === 0) updateTrackMetrics();
    return cachedTrackRect;
  }

  window.addEventListener("resize", () => {
    cachedTrackRect = null;
  }, { passive: true });

  // A smooth-scroll animation fires many intermediate 'scroll' events, and
  // the indicator IntersectionObserver would otherwise treat each one as a
  // real user scroll and overwrite the jump target with whatever post is
  // passing by mid-animation. Reuse the drag guard (isDragging) to mute the
  // observer for the animation's duration, and release it only once actual
  // scroll events stop firing (the animation has settled) rather than
  // guessing a fixed delay.
  let scrollSettleTimer = null;
  let scrollSettleListener = null;
  function suppressObserverUntilScrollSettles() {
    isDragging = true;
    clearTimeout(scrollSettleTimer);
    if (scrollSettleListener) window.removeEventListener("scroll", scrollSettleListener);
    scrollSettleListener = () => {
      clearTimeout(scrollSettleTimer);
      scrollSettleTimer = setTimeout(release, 150);
    };
    function release() {
      window.removeEventListener("scroll", scrollSettleListener);
      isDragging = false;
    }
    window.addEventListener("scroll", scrollSettleListener, { passive: true });
    scrollSettleTimer = setTimeout(release, 150);
  }

  function updateThumbPosition(index) {
    if (currentList.length <= 1) return;
    const rect = trackRect();
    if (!rect || rect.height <= 0) return;
    const usable = rect.height - cachedThumbHeight;
    const fraction = index / (currentList.length - 1);
    fastScrollerThumb.style.top = `${Math.max(0, Math.min(usable, fraction * usable))}px`;
  }

  function resetScroller(totalCount) {
    cachedTrackRect = null;
    fastScroller.classList.toggle("visible", totalCount > BATCH_SIZE);
    fastScrollerThumb.style.top = "0px";
    fastScrollerTooltip.classList.remove("visible");
    scrollIndicator.classList.remove("visible");
  }

  // Scrolls so el's top sits headerOffset below the viewport top, based on
  // el's *current* position (not a precomputed one) so it stays correct
  // even if the page has grown/shrunk since the last measurement.
  function scrollElementToTop(el, headerOffset, behavior) {
    const diff = el.getBoundingClientRect().top - headerOffset;
    window.scrollTo({ top: Math.max(0, window.scrollY + diff), behavior });
  }

  let lastUserScrollTime = 0;
  window.addEventListener("wheel", () => { lastUserScrollTime = Date.now(); }, { passive: true });
  window.addEventListener("touchstart", () => { lastUserScrollTime = Date.now(); }, { passive: true });

  // Re-snap to el gently as nearby images load, but abort immediately if user scrolls
  function settleScrollTo(el, headerOffset, attemptsLeft = 3) {
    if (attemptsLeft <= 0) return;
    setTimeout(() => {
      if (Date.now() - lastUserScrollTime < 400) return;
      scrollElementToTop(el, headerOffset, "auto");
      settleScrollTo(el, headerOffset, attemptsLeft - 1);
    }, 150);
  }

  function settleScrollToBottom(attemptsLeft = 6) {
    if (attemptsLeft <= 0) return;
    setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: "auto" });
      settleScrollToBottom(attemptsLeft - 1);
    }, 180);
  }

  function jumpToIndex(targetIndex, { showTooltip = false, smooth = false } = {}) {
    renderUpTo(targetIndex);
    const el = document.getElementById(`feed-post-${targetIndex}`);
    if (el) {
      const headerOffset = document.querySelector(".site-header").offsetHeight + 8;
      if (smooth) suppressObserverUntilScrollSettles();
      scrollElementToTop(el, headerOffset, smooth ? "smooth" : "auto");
      settleScrollTo(el, headerOffset);
    }
    updateCurrentIndex(targetIndex, true);

    const fraction = currentList.length > 1 ? targetIndex / (currentList.length - 1) : 0;
    const rect = trackRect();
    if (rect && rect.height > 0) {
      const thumbTop = fraction * (rect.height - cachedThumbHeight);
      fastScrollerThumb.style.top = `${thumbTop}px`;
    }

    if (showTooltip) {
      const post = currentList[targetIndex];
      const label = post
        ? (typeof post.post_id === "number" ? `POST #${post.post_id}` : "Unnumbered")
        : "";
      const date = post ? Archive.formatDate(post.date) : "";
      fastScrollerTooltip.textContent = date ? `${label} · ${date}` : label;
      fastScrollerTooltip.style.top = `${thumbTop + fastScrollerThumb.offsetHeight / 2}px`;
      fastScrollerTooltip.classList.add("visible");
    }
    return targetIndex;
  }

  function jumpToFraction(fraction, showTooltip) {
    const clamped = Math.max(0, Math.min(1, fraction));
    const targetIndex = Math.round(clamped * (currentList.length - 1));
    jumpToIndex(targetIndex, { showTooltip, smooth: false });
  }

  function setupFastScroller() {
    function fractionFromClientY(clientY) {
      const rect = trackRect();
      const y = Math.min(Math.max(clientY, rect.top), rect.bottom);
      return (y - rect.top) / rect.height;
    }

    // Raw pointermove fires far faster than the feed can usefully re-render
    // (each jump can insert hundreds of posts). Without throttling, dragging
    // the thumb queued up a jumpToFraction render per pixel of movement and
    // the thumb fell badly behind the pointer, which read as "dragging does
    // nothing". Coalescing to one jump per animation frame keeps it live.
    let dragRAF = null;
    let latestDragY = 0;

    // Drag tracking lives on the whole rail (fastScroller), not just the
    // 18px-wide thumb. It used to be split: pointerdown/move/up only on the
    // thumb, plus a separate one-off "jump on click" handler on the rail for
    // clicks that missed the thumb. A real press very often lands a pixel or
    // two off the thumb and hits the rail instead — that fired only the
    // one-off jump, never set isDragging, and follow-up pointermove events
    // (still targeting the rail) had no handler at all. So the very first
    // press-and-drag gesture most people tried simply did nothing after the
    // initial jump. Handling everything on the rail (the thumb is a child of
    // it, so its events bubble up) means any press-and-drag anywhere on the
    // scrollbar reliably starts and continues a drag.
    function onPointerDown(e) {
      if (currentList.length === 0) return;
      isDragging = true;
      fastScrollerThumb.classList.add("dragging");
      try { fastScroller.setPointerCapture(e.pointerId); } catch (_) {}
      jumpToFraction(fractionFromClientY(e.clientY), true);
    }

    function onPointerMove(e) {
      if (!isDragging) return;
      latestDragY = e.clientY;
      if (dragRAF) return;
      dragRAF = requestAnimationFrame(() => {
        dragRAF = null;
        jumpToFraction(fractionFromClientY(latestDragY), true);
      });
    }

    function onPointerUp(e) {
      if (!isDragging) return;
      isDragging = false;
      if (dragRAF) {
        cancelAnimationFrame(dragRAF);
        dragRAF = null;
      }
      fastScrollerThumb.classList.remove("dragging");
      try { fastScroller.releasePointerCapture(e.pointerId); } catch (_) {}
      fastScrollerTooltip.classList.remove("visible");
      showIndicator();
    }

    fastScroller.addEventListener("pointerdown", onPointerDown);
    fastScroller.addEventListener("pointermove", onPointerMove);
    fastScroller.addEventListener("pointerup", onPointerUp);
    fastScroller.addEventListener("pointercancel", onPointerUp);
  }

  // --- Search: number jumps straight to the post, text shows a
  // click-to-open suggestions dropdown. The main feed underneath is never
  // filtered — search is purely a "find & go to a post" tool. ---

  function highlightSnippet(text, query, len = 90) {
    const clean = (text || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    const idx = clean.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return Archive.escapeHtml(Archive.textPreview(clean, len));
    const start = Math.max(0, idx - 25);
    const end = Math.min(clean.length, idx + query.length + 45);
    let snippet = clean.slice(start, end);
    if (start > 0) snippet = "…" + snippet;
    if (end < clean.length) snippet += "…";
    try {
      const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return Archive.escapeHtml(snippet).replace(
        new RegExp(Archive.escapeHtml(escapedQuery), "ig"),
        (m) => `<mark>${m}</mark>`
      );
    } catch (_) {
      return Archive.escapeHtml(snippet);
    }
  }

  function buildSuggestions(rawQuery) {
    const query = rawQuery.trim();
    if (!query) return { suggestions: [], exactJump: null, isNumeric: false, query: "" };

    if (/^\d+$/.test(query)) {
      const num = parseInt(query, 10);
      const exact = currentSection === "numbered" ? (postNumberMap.get(num) || null) : null;
      const partial = [];
      const maxMatches = SUGGESTION_LIMIT - (exact ? 1 : 0);

      // Fast scan through currentList (which is already sorted)
      for (let i = 0; i < currentList.length && partial.length < maxMatches; i++) {
        const p = currentList[i];
        if (typeof p.post_id === "number" && p.post_id !== num) {
          if (String(p.post_id).includes(query)) {
            partial.push(p);
          }
        }
      }
      const suggestions = exact ? [exact, ...partial] : partial;
      return { suggestions, exactJump: exact, isNumeric: true, query };
    }

    const q = query.toLowerCase();
    const suggestions = [];
    for (let i = 0; i < currentList.length && suggestions.length < SUGGESTION_LIMIT; i++) {
      const p = currentList[i];
      const text = p._clean !== undefined ? p._clean : (p._clean = (p.text || "").toLowerCase());
      if (text.includes(q)) {
        suggestions.push(p);
      }
    }
    return { suggestions, exactJump: null, isNumeric: false, query };
  }

  function suggestionRowHtml(post, index, { isNumeric, query, exactJump }) {
    const media = post.media && post.media[0];
    const thumb = media
      ? `<img src="${Archive.mediaUrl(media.path)}" alt="" loading="lazy">`
      : `<span>No img</span>`;
    const isJump = exactJump && post.post_id === exactJump.post_id;
    const idLabel = typeof post.post_id === "number" ? `#${post.post_id}` : "Unnumbered";
    const snippet = isNumeric
      ? Archive.escapeHtml(Archive.textPreview(Archive.stripLinkLines(post.text), 90))
      : highlightSnippet(Archive.stripLinkLines(post.text), query);

    return `
      <div class="search-result-item${isJump ? " jump-item" : ""}" data-index="${index}">
        <div class="search-result-thumb">${thumb}</div>
        <div class="search-result-body">
          <div class="search-result-id${isJump ? " jump" : ""}">${isJump ? `↵ Go to POST ${idLabel}` : `POST ${idLabel}`}</div>
          <div class="search-result-text">${snippet}</div>
        </div>
      </div>`;
  }

  function renderDropdown(query) {
    // The dropdown sits under the sticky header, in the same screen region
    // as the floating "current post" pill — hide the pill while it's open
    // so they never overlap.
    clearTimeout(indicatorHideTimer);
    scrollIndicator.classList.remove("visible");

    if (!query.trim()) {
      closeDropdown();
      searchMeta.textContent = DEFAULT_HINT;
      searchMeta.classList.remove("hint-jump");
      return;
    }

    const result = buildSuggestions(query);
    activeSuggestions = result.suggestions;
    activeIndex = -1;

    if (result.suggestions.length === 0) {
      searchResults.innerHTML = `<div class="search-result-empty">${
        result.isNumeric ? `No POST ${Archive.escapeHtml(query)} in this section.` : "No posts match that text."
      }</div>`;
      searchResults.classList.add("open");
      searchMeta.textContent = "";
      searchMeta.classList.remove("hint-jump");
      return;
    }

    searchResults.innerHTML = result.suggestions
      .map((post, i) => suggestionRowHtml(post, i, result))
      .join("");
    searchResults.classList.add("open");

    if (result.exactJump) {
      searchMeta.textContent = `Press Enter to jump straight to POST ${result.exactJump.post_id}`;
      searchMeta.classList.add("hint-jump");
    } else {
      searchMeta.textContent = `${result.suggestions.length} suggestion${result.suggestions.length === 1 ? "" : "s"} — click one to open it`;
      searchMeta.classList.remove("hint-jump");
    }
  }

  function closeDropdown() {
    searchResults.classList.remove("open");
    searchResults.innerHTML = "";
    activeSuggestions = [];
    activeIndex = -1;
  }

  function navigateTo(post) {
    if (!post) return;
    const idx = currentList.findIndex(p => p.post_id === post.post_id);
    if (idx !== -1) {
      closeDropdown();
      if (searchInput) searchInput.blur();
      jumpToIndex(idx, { showTooltip: true, smooth: false });
      setTimeout(() => fastScrollerTooltip.classList.remove("visible"), 1500);
    } else {
      window.location.href = permalink(post);
    }
  }

  function updateActiveHighlight() {
    searchResults.querySelectorAll(".search-result-item").forEach((el, i) => {
      el.classList.toggle("active", i === activeIndex);
    });
  }

  function setupInfiniteScroll() {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) renderNextBatch();
      });
    }, { rootMargin: "500px 0px" });
    io.observe(loaderRow);
  }

  function switchSection(section) {
    currentSection = section;
    const isUnnumbered = section === "unnumbered";
    if (unnumberedBtn) {
      unnumberedBtn.classList.toggle("active", isUnnumbered);
      unnumberedBtn.setAttribute("aria-pressed", isUnnumbered ? "true" : "false");
      unnumberedBtn.title = isUnnumbered ? "Back to numbered posts" : "View unnumbered posts";
    }
    searchInput.value = "";
    if (searchClearBtn) searchClearBtn.style.display = "none";
    if (searchKbd) searchKbd.style.display = "";
    closeDropdown();
    searchInput.placeholder = isUnnumbered
      ? "Search unnumbered posts…"
      : "Jump to post # or search captions…";
    searchMeta.textContent = isUnnumbered
      ? "Showing unnumbered posts — click Unnumbered again to return to the main archive."
      : DEFAULT_HINT;
    searchMeta.classList.remove("hint-jump");
    const activeBase = isUnnumbered ? unnumberedPosts : allPosts;
    resetFeed(getOrderedList(activeBase, currentOrder, !isUnnumbered));
  }

  async function init() {
    const [main, unnumbered] = await Promise.all([
      Archive.loadMain(),
      Archive.loadUnnumbered(),
    ]);
    allPosts = main;
    unnumberedPosts = unnumbered;

    postNumberMap = new Map();
    main.forEach(p => {
      postNumberMap.set(p.post_id, p);
      p._clean = (p.text || "").toLowerCase();
    });
    unnumbered.forEach(p => {
      p._clean = (p.text || "").toLowerCase();
    });

    const maxId = main.length > 0 ? main[main.length - 1].post_id : 1788;
    const missingCount = maxId - main.length;
    totalStat.textContent = main.length;
    rangeStat.textContent = currentOrder === "desc" ? `${maxId} – 1` : `1 – ${maxId}`;
    missingStat.textContent = missingCount;
    if (unnumberedStat) unnumberedStat.textContent = unnumbered.length;
    if (tgHeaderCount) tgHeaderCount.textContent = `${main.length.toLocaleString()} messages`;

    renderRecentUpdates(main);

    setupInfiniteScroll();
    setupIndicatorObserver();
    setupFastScroller();
    updateOrderUI();
    resetFeed(getOrderedList(allPosts, currentOrder, true));

    let searchDebounceTimer = null;
    searchInput.addEventListener("input", () => {
      clearTimeout(searchDebounceTimer);
      const val = searchInput.value;
      if (searchClearBtn) {
        searchClearBtn.style.display = val.length > 0 ? "flex" : "none";
      }
      if (searchKbd) {
        searchKbd.style.display = val.length > 0 ? "none" : "";
      }
      if (!val.trim()) {
        renderDropdown("");
        return;
      }
      const isNum = /^\d+$/.test(val.trim());
      searchDebounceTimer = setTimeout(() => {
        renderDropdown(val);
      }, isNum ? 16 : 80);
    });

    if (searchClearBtn) {
      searchClearBtn.addEventListener("click", () => {
        searchInput.value = "";
        searchClearBtn.style.display = "none";
        if (searchKbd) searchKbd.style.display = "";
        renderDropdown("");
        searchInput.focus();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
        if (tag !== "input" && tag !== "textarea") {
          e.preventDefault();
          searchInput.focus();
        }
      }
    });

    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeDropdown();
        searchInput.blur();
        return;
      }
      if (e.key === "ArrowDown") {
        if (activeSuggestions.length === 0) return;
        e.preventDefault();
        activeIndex = (activeIndex + 1) % activeSuggestions.length;
        updateActiveHighlight();
        return;
      }
      if (e.key === "ArrowUp") {
        if (activeSuggestions.length === 0) return;
        e.preventDefault();
        activeIndex = (activeIndex - 1 + activeSuggestions.length) % activeSuggestions.length;
        updateActiveHighlight();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (activeIndex >= 0 && activeSuggestions[activeIndex]) {
          navigateTo(activeSuggestions[activeIndex]);
        } else if (activeSuggestions.length > 0) {
          navigateTo(activeSuggestions[0]);
        }
      }
    });

    searchResults.addEventListener("click", (e) => {
      const row = e.target.closest(".search-result-item");
      if (!row) return;
      const idx = parseInt(row.dataset.index, 10);
      navigateTo(activeSuggestions[idx]);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) closeDropdown();
    });

    if (unnumberedBtn) {
      unnumberedBtn.addEventListener("click", () => {
        switchSection(currentSection === "numbered" ? "unnumbered" : "numbered");
      });
    }

    if (backToTopBtn) {
      window.addEventListener("scroll", () => {
        backToTopBtn.classList.toggle("visible", window.scrollY > 500);
      }, { passive: true });
      backToTopBtn.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    const sortToggle = document.getElementById("sort-toggle");
    if (sortToggle) {
      sortToggle.addEventListener("click", (e) => {
        const btn = e.target.closest(".sort-btn");
        if (!btn) return;
        setOrder(btn.dataset.order);
      });
    }
  }

  function renderRecentUpdates(posts) {
    const banner = document.getElementById("recent-updates-banner");
    const textEl = document.getElementById("recent-updates-text");
    if (!banner || !textEl || posts.length === 0) return;

    let latestTime = 0;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let todayCount = 0;

    posts.forEach(p => {
      if (!p.date) return;
      const d = new Date(p.date).getTime();
      if (!isNaN(d)) {
        if (d > latestTime) latestTime = d;
        if (d >= startOfToday) todayCount++;
      }
    });

    if (latestTime === 0) return;

    const diffHours = Math.max(0, Math.floor((now.getTime() - latestTime) / (1000 * 60 * 60)));
    let timeAgoStr = diffHours < 1 ? "less than an hour ago" : (diffHours < 24 ? `${diffHours} hour${diffHours > 1 ? 's' : ''} ago` : `${Math.floor(diffHours/24)} day${Math.floor(diffHours/24) > 1 ? 's' : ''} ago`);

    let text = ``;
    if (todayCount > 0) {
      text += `Dropped <strong style="color:var(--accent); font-weight:700;" class="highlight-text-anim">${todayCount} new post${todayCount > 1 ? 's' : ''}</strong> today! `;
    } else {
      text += `Archive active. `;
    }
    text += `(Last updated: ${timeAgoStr})`;

    textEl.innerHTML = text;
    banner.style.display = "flex";

    const latestDateObj = new Date(latestTime);
    const startOfLatestDay = new Date(latestDateObj.getFullYear(), latestDateObj.getMonth(), latestDateObj.getDate()).getTime();

    const scroller = document.getElementById("latest-posts-scroller");
    if (scroller) {
      const latest = posts.slice(-50).reverse();
      scroller.innerHTML = latest.map(post => {
        const idLabel = typeof post.post_id === "number" ? `#${post.post_id}` : "Unnum";
        const media = post.media && post.media[0];
        const thumbHtml = media ? `<img src="${Archive.mediaUrl(media.path)}" loading="lazy">` : `<span>-</span>`;
        
        let isNew = false;
        if (post.date) {
          const d = new Date(post.date).getTime();
          if (!isNaN(d) && d >= startOfLatestDay) isNew = true;
        }
        
        const newBadge = isNew ? `<div class="badge-new">NEW</div>` : "";
        const highlightClass = isNew ? " highlighted-post" : "";
        
        return `<a href="${permalink(post)}" class="latest-post-card${highlightClass}">
          <div class="latest-post-thumb">${thumbHtml}${newBadge}</div>
          <div class="latest-post-id">POST ${idLabel}</div>
        </a>`;
      }).join("");
    }
  }

  init().catch((err) => {
    feed.innerHTML = `<div class="empty-state">Failed to load archive data.<br>${Archive.escapeHtml(err.message)}</div>`;
    loaderRow.style.display = "none";
  });
})();

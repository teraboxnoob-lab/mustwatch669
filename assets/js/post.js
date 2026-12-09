(() => {
  const content = document.getElementById("post-content");

  function getParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function galleryHtml(media) {
    if (!media || media.length === 0) {
      return `<div class="no-media-block">No media available for this post.</div>`;
    }
    const countClass = media.length === 1 ? "count-1" : media.length === 2 ? "count-2" : "count-multi";
    let imgIdx = 0;
    const items = media.map((m) => {
      if (m.type === "video") {
        return `<div class="gallery-item">
          <video controls preload="metadata" playsinline>
            <source src="${Archive.mediaUrl(m.path)}" />
          </video>
        </div>`;
      }
      const idx = imgIdx++;
      return `<div class="gallery-item gallery-zoomable" data-img-index="${idx}" title="Click to view full image">
        <img src="${Archive.mediaUrl(m.path)}" alt="" loading="lazy" />
        <span class="zoom-hint">⤢</span>
      </div>`;
    }).join("");
    return `<div class="gallery ${countClass}">${items}</div>`;
  }

  function linksHtml(links) {
    if (!links || links.length === 0) return "";
    if (links.length === 1) {
      return `<div class="feed-links single tg-inline-btns" style="margin-bottom:14px">
        <a class="link-btn" href="${links[0]}" target="_blank" rel="noopener noreferrer">
          <span>▶ Watch / Open Link</span>
          <span class="tg-ext-arrow">↗</span>
        </a>
      </div>`;
    }
    // Some posts carry many links (up to 16) — compact wrapping chips instead
    // of a wall of full-width buttons.
    const chips = links.map((l, i) =>
      `<a class="link-btn" href="${l}" target="_blank" rel="noopener noreferrer">
        <span>▶ Link ${i + 1}</span>
        <span class="tg-ext-arrow">↗</span>
      </a>`
    ).join("");
    return `<div class="feed-links tg-inline-btns" style="margin-bottom:14px">${chips}</div>`;
  }

  function navButton(post, label, dir) {
    if (!post) {
      return `<span class="nav-btn disabled">${label}</span>`;
    }
    const href = typeof post.post_id === "number" ? `post.html?id=${post.post_id}` : `post.html?uid=${encodeURIComponent(post.post_id)}`;
    return `<a class="nav-btn" href="${href}">${label}</a>`;
  }

  function ownerControlsHtml(post, isUnnumbered) {
    const editHref = isUnnumbered
      ? `add-post.html?edit=${encodeURIComponent(post.post_id)}&unnumbered=true`
      : `add-post.html?edit=${post.post_id}`;
    return `
      <div class="owner-controls">
        <a class="nav-btn" href="${editHref}">✎ Edit</a>
        <button type="button" class="nav-btn danger" id="delete-post-btn">🗑 Delete</button>
      </div>`;
  }

  function openLightbox(images, startIndex) {
    if (!images.length) return;
    let current = startIndex;
    let overlay = document.getElementById("lightbox-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "lightbox-overlay";
      overlay.className = "lightbox-overlay";
      overlay.innerHTML = `
        <button type="button" class="lightbox-close" aria-label="Close">✕</button>
        <button type="button" class="lightbox-nav prev" aria-label="Previous image">‹</button>
        <div class="lightbox-stage">
          <img class="lightbox-img" id="lightbox-img" src="" alt="" />
        </div>
        <button type="button" class="lightbox-nav next" aria-label="Next image">›</button>
        <div class="lightbox-counter" id="lightbox-counter"></div>
      `;
      document.body.appendChild(overlay);
    }

    const imgEl = overlay.querySelector("#lightbox-img");
    const counterEl = overlay.querySelector("#lightbox-counter");
    const prevBtn = overlay.querySelector(".lightbox-nav.prev");
    const nextBtn = overlay.querySelector(".lightbox-nav.next");
    const closeBtn = overlay.querySelector(".lightbox-close");

    function update() {
      imgEl.src = images[current];
      counterEl.textContent = images.length > 1 ? `${current + 1} / ${images.length}` : "";
      prevBtn.style.display = images.length > 1 ? "flex" : "none";
      nextBtn.style.display = images.length > 1 ? "flex" : "none";
    }

    function close() {
      overlay.classList.remove("open");
      document.removeEventListener("keydown", onKey);
    }

    function onKey(e) {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft" && images.length > 1) {
        current = (current - 1 + images.length) % images.length;
        update();
      } else if (e.key === "ArrowRight" && images.length > 1) {
        current = (current + 1) % images.length;
        update();
      }
    }

    prevBtn.onclick = (e) => { e.stopPropagation(); current = (current - 1 + images.length) % images.length; update(); };
    nextBtn.onclick = (e) => { e.stopPropagation(); current = (current + 1) % images.length; update(); };
    closeBtn.onclick = close;
    overlay.onclick = (e) => { if (e.target === overlay || e.target.classList.contains("lightbox-stage")) close(); };

    document.addEventListener("keydown", onKey);
    update();
    overlay.classList.add("open");
  }

  function render(post, { prev, next, isUnnumbered, loggedIn }) {
    const idLabel = isUnnumbered ? `UNNUMBERED POST` : `POST NO ${post.post_id}`;
    const date = Archive.formatDate(post.date);

    content.innerHTML = `
      <div class="post-top-bar">
        <a class="back-link" href="index.html">← Back to group</a>
      </div>
      <div class="tg-msg-row single-view">
        <img class="tg-msg-avatar" src="assets/img/profile.jpg" alt="mustwatch69" />
        <div class="tg-msg-col">
          <div class="post-card-shell tg-bubble">
            <div class="post-head-row">
              <div class="tg-sender-name">mustwatch69</div>
              <div class="feed-post-id">${idLabel}</div>
            </div>
            ${galleryHtml(post.media)}
            <div class="post-text">${Archive.escapeHtml(Archive.stripLinkLines(post.text))}</div>
            <div class="post-foot-meta">
              <span class="post-date">${date || "Date unavailable"}</span>
              <span class="tg-checks">✓✓</span>
            </div>
            ${loggedIn ? ownerControlsHtml(post, isUnnumbered) : ""}
          </div>
          ${linksHtml(post.links)}
        </div>
      </div>
      <div class="nav-row">
        ${navButton(prev, "← Previous", "prev")}
        ${navButton(next, "Next →", "next")}
      </div>
    `;

    const imageUrls = (post.media || []).filter((m) => m.type !== "video").map((m) => Archive.mediaUrl(m.path));
    content.querySelectorAll(".gallery-zoomable").forEach((el) => {
      el.addEventListener("click", () => {
        const idx = parseInt(el.dataset.imgIndex, 10) || 0;
        openLightbox(imageUrls, idx);
      });
    });

    document.addEventListener("keydown", (e) => {
      const lb = document.getElementById("lightbox-overlay");
      if (lb && lb.classList.contains("open")) return;
      const tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea") return;
      if (e.key === "ArrowLeft" && prev) {
        window.location.href = typeof prev.post_id === "number" ? `post.html?id=${prev.post_id}` : `post.html?uid=${encodeURIComponent(prev.post_id)}`;
      } else if (e.key === "ArrowRight" && next) {
        window.location.href = typeof next.post_id === "number" ? `post.html?id=${next.post_id}` : `post.html?uid=${encodeURIComponent(next.post_id)}`;
      }
    });

    if (loggedIn) {
      document.getElementById("delete-post-btn").addEventListener("click", () => deletePost(post, isUnnumbered));
    }
  }

  async function deletePost(post, isUnnumbered) {
    const label = isUnnumbered ? "this unnumbered post" : `POST ${post.post_id}`;
    if (!confirm(`Delete ${label}? This removes it from the site and deletes any media you uploaded for it. This can't be undone.`)) {
      return;
    }
    const fd = new FormData();
    fd.append("unnumbered", isUnnumbered ? "true" : "false");
    fd.append("post_id", String(post.post_id));
    try {
      const res = await Auth.authFetch("/api/delete-post", { method: "POST", body: fd });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || "Delete failed");
      window.location.href = "index.html";
    } catch (err) {
      alert("Couldn't delete: " + err.message);
    }
  }

  async function init() {
    const idParam = getParam("id");
    const uidParam = getParam("uid");
    const loggedIn = Auth.isLoggedIn();

    if (idParam !== null) {
      const postId = parseInt(idParam, 10);
      const post = await Archive.getById(postId);
      if (!post) {
        content.innerHTML = `<div class="empty-state">POST ${Archive.escapeHtml(idParam)} does not exist in the archive.<br><a class="back-link" href="index.html">← Back to mustwatch69 archive</a></div>`;
        document.title = "Post not found — mustwatch69";
        return;
      }
      const { prev, next } = await Archive.neighbors(postId);
      document.title = `POST ${postId} — mustwatch69`;
      render(post, { prev, next, isUnnumbered: false, loggedIn });
      return;
    }

    if (uidParam !== null) {
      const unnumbered = await Archive.loadUnnumbered();
      const idx = unnumbered.findIndex((p) => p.post_id === uidParam);
      if (idx === -1) {
        content.innerHTML = `<div class="empty-state">Post not found.<br><a class="back-link" href="index.html">← Back to mustwatch69 archive</a></div>`;
        return;
      }
      const post = unnumbered[idx];
      const prev = idx > 0 ? unnumbered[idx - 1] : null;
      const next = idx < unnumbered.length - 1 ? unnumbered[idx + 1] : null;
      document.title = `Unnumbered Post — mustwatch69`;
      render(post, { prev, next, isUnnumbered: true, loggedIn });
      return;
    }

    content.innerHTML = `<div class="empty-state">No post specified.<br><a class="back-link" href="index.html">← Back to mustwatch69 archive</a></div>`;
  }

  init().catch((err) => {
    content.innerHTML = `<div class="empty-state">Failed to load post.<br>${Archive.escapeHtml(err.message)}</div>`;
  });
})();

/* Rotate the actual cards so that article links and editor controls each exist once. */
window.mountNewsCarousel = function mountNewsCarousel(track, {editing = false} = {}) {
  if (!track || !track.childElementCount) return () => {};

  const root = track.parentElement;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const listeners = new AbortController();
  const {signal} = listeners;
  let paused = motion.matches;
  let hovering = false;
  let playFromButton = false;
  let gesture = null;
  let swipeEnd = -Infinity;
  let timer;
  let animation = null;
  let visible = 0;

  root.setAttribute("aria-roledescription", "轮播");
  track.id = "icelab-news-track";
  const cards = Array.from(track.children);
  cards.forEach((card, index) => {
    card.setAttribute("role", "group");
    card.setAttribute("aria-roledescription", "新闻卡片");
    card.setAttribute("aria-label", (index + 1) + " / " + cards.length);
  });

  const controls = document.createElement("div");
  controls.className = "news-carousel-controls";
  function button(label, glyph, action) {
    const element = document.createElement("button");
    element.type = "button";
    element.setAttribute("aria-controls", track.id);
    element.setAttribute("aria-label", label);
    element.title = label;
    element.textContent = glyph;
    element.addEventListener("click", action, {signal});
    controls.append(element);
    return element;
  }
  const previous = button("上一条新闻", "‹", () => turn(-1));
  const playback = button("暂停自动滚动", "Ⅱ", () => {
    paused = !paused;
    playFromButton = !paused;
    updatePlayback();
    schedule();
  });
  const next = button("下一条新闻", "›", () => turn(1));
  playback.hidden = editing;
  root.prepend(controls);

  function updatePlayback() {
    playback.title = paused ? "播放新闻轮播" : "暂停自动滚动";
    playback.setAttribute("aria-label", playback.title);
    playback.textContent = paused ? "▶" : "Ⅱ";
  }
  function updateVisible() {
    Array.from(track.children).forEach((card, index) => { card.inert = index >= visible; });
  }
  function schedule() {
    clearTimeout(timer);
    const manualPlay = playFromButton && document.activeElement === playback;
    if (signal.aborted || visible >= cards.length || editing || paused || gesture || document.hidden) return;
    if (!manualPlay && (hovering || root.contains(document.activeElement))) return;
    timer = setTimeout(() => turn(1), 2500);
  }
  function turn(direction) {
    if (animation || visible >= cards.length) return;
    clearTimeout(timer);
    const first = track.firstElementChild;
    const end = track.lastElementChild;
    const stride = first.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap);
    if (direction < 0) track.prepend(end);
    function finish() {
      if (direction > 0) track.append(first);
      animation = null;
      updateVisible();
      schedule();
    }
    if (!motion.matches && stride > 0 && typeof track.animate === "function") {
      animation = track.animate([
        {transform: direction > 0 ? "translateX(0)" : "translateX(-" + stride + "px)"},
        {transform: direction > 0 ? "translateX(-" + stride + "px)" : "translateX(0)"}
      ], {duration: 300, easing: "ease"});
      animation.onfinish = finish;
    } else {
      finish();
    }
  }
  function resize() {
    const count = Number(getComputedStyle(root).getPropertyValue("--news-count")) || 1;
    visible = Math.min(count, cards.length);
    controls.hidden = visible >= cards.length;
    updateVisible();
    schedule();
  }
  root.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || controls.hidden) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const forward = event.key === "ArrowRight";
    (forward ? next : previous).focus({preventScroll:true});
    turn(forward ? 1 : -1);
  }, {signal});
  root.addEventListener("focusin", () => { playFromButton = false; schedule(); }, {signal});
  root.addEventListener("focusout", () => queueMicrotask(schedule), {signal});
  controls.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") { hovering = true; schedule(); }
  }, {signal});
  controls.addEventListener("pointerleave", () => { hovering = false; schedule(); }, {signal});
  root.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.pointerType === "mouse" || controls.contains(event.target)) return;
    gesture = {x:event.clientX, y:event.clientY, id:event.pointerId};
    schedule();
  }, {signal});
  root.addEventListener("pointerup", event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    gesture = null;
    if (!controls.hidden && Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) {
      swipeEnd = performance.now();
      turn(dx < 0 ? 1 : -1);
    } else { schedule(); }
  }, {signal});
  root.addEventListener("pointercancel", () => { gesture = null; schedule(); }, {signal});
  root.addEventListener("click", event => {
    if (performance.now() - swipeEnd < 350 && !controls.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, {capture:true, signal});
  window.addEventListener("resize", resize, {signal});
  document.addEventListener("visibilitychange", schedule, {signal});
  motion.addEventListener("change", () => {
    paused = motion.matches;
    updatePlayback();
    schedule();
  }, {signal});
  updatePlayback();
  resize();

  return () => {
    listeners.abort();
    clearTimeout(timer);
    if (animation) { animation.onfinish = null; animation.cancel(); }
    controls.remove();
    cards.forEach(card => { card.inert = false; });
  };
};

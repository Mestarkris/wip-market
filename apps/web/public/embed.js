/* WIP MARKET embed: <div data-wip-story="123"></div><script async src="https://mestarkris.github.io/wip-market/embed.js"></script> */
(function () {
  var me = document.currentScript && document.currentScript.src;
  var base = me ? me.replace(/\/embed\.js(\?.*)?$/, "") : "https://mestarkris.github.io/wip-market";
  var frames = {};
  function mount(el) {
    if (el.getAttribute("data-wip-mounted")) return;
    var id = parseInt(el.getAttribute("data-wip-story"), 10);
    if (!id) return;
    el.setAttribute("data-wip-mounted", "1");
    var f = document.createElement("iframe");
    f.src = base + "/embed/" + id;
    f.title = "Live odds on this story from WIP MARKET";
    f.loading = "lazy";
    f.style.cssText = "width:100%;max-width:560px;height:240px;border:0;border-radius:12px;display:block;color-scheme:dark";
    el.appendChild(f);
    frames[id] = (frames[id] || []).concat(f);
  }
  window.addEventListener("message", function (e) {
    var d = e.data;
    if (!d || d.type !== "wip-embed-height" || e.origin !== new URL(base).origin) return;
    (frames[d.id] || []).forEach(function (f) { if (f.contentWindow === e.source) f.style.height = Math.ceil(d.height) + "px"; });
  });
  function scan() { document.querySelectorAll("[data-wip-story]").forEach(mount); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan); else scan();
})();

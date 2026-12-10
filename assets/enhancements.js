(function () {
  if (window.__jaiIos26Bound) return;
  window.__jaiIos26Bound = true;

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations().then(function (r) {
      r.forEach(function (x) { x.unregister(); });
    }).catch(function () {});
  }

  var DEFAULT_PROMPTS = [
    { t: "In-Character Scene", b: "Respond strictly in character as my active Gem. Set the scene briefly, keep your signature cadence, and react to: [situation]" },
    { t: "Jarvis Briefing", b: "Give an executive Jarvis briefing on [topic]: key facts, critical trade-offs, and 3 concrete next actions." },
    { t: "Code Architecture & Audit", b: "Review [code] for bugs, edge cases, and performance bottlenecks, then return clean production-ready code." },
    { t: "First-Principles Study", b: "Break down [topic] from first principles with clear structure, mechanisms, and 3 active-recall questions." }
  ];

  var S = {
    mode: localStorage.getItem("jai_s_mode") || "Balanced",
    lore: localStorage.getItem("jai_s_lore") || "Natural",
    autoSpeak: localStorage.getItem("jai_s_autospeak") === "1",
    web: localStorage.getItem("jai_s_web") === "1",
    compactCtx: localStorage.getItem("jai_s_compact") === "1",
    customSys: localStorage.getItem("jai_s_customsys") || "",
    mems: JSON.parse(localStorage.getItem("jai_s_mems") || "[]"),
    prompts: JSON.parse(localStorage.getItem("jai_s_prompts") || JSON.stringify(DEFAULT_PROMPTS)),
    bookmarks: JSON.parse(localStorage.getItem("jai_s_bookmarks") || "[]"),
    canvas: localStorage.getItem("jai_s_canvas") || ""
  };

  function isAuthUi(el) {
    if (!el) return false;
    if (el.closest("#g_id_onload, [data-client_id], [src*='accounts.google.com'], iframe[src*='accounts.google.com'], .nsm7Bb-HzV7m-LgbsSe")) return true;
    var txt = (el.innerText || "").toLowerCase();
    return txt.indexOf("sign in to continue") !== -1 || txt.indexOf("sign in with your google account") !== -1;
  }

  function updatePill() {
    var lbl = document.getElementById("jai-mode-label");
    if (lbl) lbl.textContent = S.mode;
    var sub = document.getElementById("jai-sheet-sub");
    if (sub) sub.textContent = S.mode + " · " + S.lore + (S.autoSpeak ? " · Voice Auto" : "");
    var st = document.getElementById("jai-ios-status-text");
    if (st) st.textContent = S.mode + " · " + S.lore + (S.mems.length ? " · " + S.mems.length + " memories" : "");
  }

  function saveS() {
    localStorage.setItem("jai_s_mode", S.mode);
    localStorage.setItem("jai_s_lore", S.lore);
    localStorage.setItem("jai_s_autospeak", S.autoSpeak ? "1" : "0");
    localStorage.setItem("jai_s_web", S.web ? "1" : "0");
    localStorage.setItem("jai_s_compact", S.compactCtx ? "1" : "0");
    localStorage.setItem("jai_s_customsys", S.customSys);
    localStorage.setItem("jai_s_mems", JSON.stringify(S.mems));
    localStorage.setItem("jai_s_prompts", JSON.stringify(S.prompts));
    localStorage.setItem("jai_s_bookmarks", JSON.stringify(S.bookmarks));
    localStorage.setItem("jai_s_canvas", S.canvas);
    updatePill();
  }

  var PROTOCOLS = [
    { id: "Balanced", sub: "Adaptive assistant & character voice", sys: "" },
    { id: "Tactical", sub: "Jarvis-style concise, high-signal answers", sys: "Adopt a sharp, efficient Jarvis analytical cadence: concise, high-signal, zero filler." },
    { id: "Research", sub: "Multi-angle analysis & trade-offs", sys: "Provide thorough, multi-angle analysis, compare trade-offs, and structure clearly." },
    { id: "Architect", sub: "Modular, bug-free production code", sys: "Output clean, modular, bug-free production code with brief architectural notes." },
    { id: "Study", sub: "Step-by-step mastery & active recall", sys: "Teach step by step with clear definitions, mechanisms, and active-recall checks." },
    { id: "Story", sub: "Atmospheric anime narrative prose", sys: "Write rich, immersive, atmospheric narrative prose with expressive character voice." }
  ];

  var LORE_LEVELS = [
    { id: "Natural", sub: "Authentic tone + clear answers", sys: "" },
    { id: "Deep Roleplay", sub: "100% canon in-character immersion", sys: "Stay 100% in character at all times, using your authentic anime/Jarvis personality and worldview." },
    { id: "Pure Assistant", sub: "Direct neutral technical clarity", sys: "Prioritize direct, neutral technical clarity over roleplay mannerisms." }
  ];

  function buildDirective() {
    var parts = [];
    var pObj = PROTOCOLS.find(function (x) { return x.id === S.mode; });
    var lObj = LORE_LEVELS.find(function (x) { return x.id === S.lore; });
    if (pObj && pObj.sys) parts.push(pObj.sys);
    if (lObj && lObj.sys) parts.push(lObj.sys);
    if (S.compactCtx) parts.push("Keep responses tight, structured, and token-efficient.");
    if (S.web) parts.push("Prioritize current specifications, up-to-date facts, and careful verification.");
    if (S.customSys.trim()) parts.push("User Directive: " + S.customSys.trim());
    if (S.mems.length) parts.push("Persistent Memory: " + S.mems.join(" | "));
    return parts.join("\n");
  }

  var origFetch = window.fetch;
  window.fetch = function (url, opts) {
    try {
      if (opts && opts.body && typeof opts.body === "string" && opts.body.trim().startsWith("{")) {
        var p = JSON.parse(opts.body);
        var dir = buildDirective();
        if (dir) {
          var injected = false;
          if (typeof p.system === "string") {
            p.system = p.system ? p.system + "\n\n" + dir : dir;
            injected = true;
          } else if (typeof p.systemPrompt === "string") {
            p.systemPrompt = p.systemPrompt ? p.systemPrompt + "\n\n" + dir : dir;
            injected = true;
          } else if (Array.isArray(p.messages)) {
            if (S.compactCtx && p.messages.length > 14) {
              var sys0 = p.messages[0] && p.messages[0].role === "system" ? [p.messages[0]] : [];
              p.messages = sys0.concat(p.messages.slice(-12));
            }
            var sysMsg = p.messages.find(function (m) { return m && m.role === "system"; });
            if (sysMsg && typeof sysMsg.content === "string") {
              sysMsg.content = sysMsg.content + "\n\n" + dir;
              injected = true;
            } else {
              p.messages.unshift({ role: "system", content: dir });
              injected = true;
            }
          }
          if (injected) {
            opts = Object.assign({}, opts, { body: JSON.stringify(p) });
          }
        }
      }
    } catch (e) {}
    return origFetch.apply(this, arguments);
  };

  function esc(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function getComposer() {
    var all = Array.from(document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]'));
    return all.find(function (el) { return !isAuthUi(el) && !el.closest("#jai-sheet-backdrop"); }) || null;
  }

  function setInputText(txt) {
    var inp = getComposer();
    if (!inp) return;
    if (inp.isContentEditable) {
      inp.focus();
      inp.textContent = txt;
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    var proto = inp.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(inp, txt);
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.focus();
  }

  function getMsgs() {
    return Array.from(document.querySelectorAll('[data-role], .message, .msg, .chat-msg, [class*="message"], [class*="msg-"]')).map(function (m) {
      return {
        el: m,
        role: m.getAttribute("data-role") || (/user/i.test(m.className) ? "user" : "assistant"),
        text: (m.innerText || "").trim()
      };
    }).filter(function (e) {
      return e.text && e.text.length > 1 && e.text.length < 18000;
    });
  }

  window.jarvisDockAutoSpeak = function () { return S.autoSpeak; };

  function openSheet(tab) {
    curTab = tab || curTab;
    updatePill();
    document.getElementById("jai-sheet-backdrop").style.display = "flex";
    renderTab(curTab);
  }
  function closeSheet() {
    document.getElementById("jai-sheet-backdrop").style.display = "none";
  }

  function renderTab(tab) {
    curTab = tab;
    document.querySelectorAll("#jai-tabs .jai-tab").forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    var v = document.getElementById("jai-tab-view");

    if (tab === "modes") {
      v.innerHTML =
        '<div class="jai-dock-label">Intelligence Protocols</div>' +
        '<div class="jai-group">' +
        PROTOCOLS.map(function (m) {
          var on = S.mode === m.id;
          return '<button type="button" data-mode="' + esc(m.id) + '" class="jai-group-row" style="width:100%;background:transparent;border:none;border-bottom:0.5px solid rgba(84,84,88,0.42);color:inherit;text-align:left;cursor:pointer;">' +
            '<div><div style="font-size:15px;font-weight:500;">' + esc(m.id) + '</div>' +
            '<div style="font-size:12.5px;color:rgba(235,235,245,0.6);margin-top:2px;">' + esc(m.sub) + '</div></div>' +
            '<span style="color:#0A84FF;font-size:17px;font-weight:700;">' + (on ? "✓" : "") + '</span></button>';
        }).join("") +
        '</div>' +
        '<div class="jai-group">' +
        '<div class="jai-group-row">' +
        '<div><div style="font-size:15px;font-weight:500;">Fast Context Window</div>' +
        '<div style="font-size:12.5px;color:rgba(235,235,245,0.6);margin-top:2px;">Keep recent turns crisp for lower latency</div></div>' +
        '<button type="button" id="jai-cmp-tog" class="jai-switch' + (S.compactCtx ? " on" : "") + '" aria-label="Fast Context"></button></div>' +
        '<div class="jai-group-row">' +
        '<div><div style="font-size:15px;font-weight:500;">Web-Grounded Precision</div>' +
        '<div style="font-size:12.5px;color:rgba(235,235,245,0.6);margin-top:2px;">Prioritize current specifications and verification</div></div>' +
        '<button type="button" id="jai-web-tog" class="jai-switch' + (S.web ? " on" : "") + '" aria-label="Web Grounding"></button></div></div>';

      v.querySelectorAll("[data-mode]").forEach(function (b) {
        b.onclick = function () { S.mode = b.dataset.mode; saveS(); renderTab("modes"); };
      });
      v.querySelector("#jai-cmp-tog").onclick = function () { S.compactCtx = !S.compactCtx; saveS(); renderTab("modes"); };
      v.querySelector("#jai-web-tog").onclick = function () { S.web = !S.web; saveS(); renderTab("modes"); };

    } else if (tab === "persona") {
      v.innerHTML =
        '<div class="jai-dock-label">Roleplay &amp; Character Depth</div>' +
        '<div class="jai-group">' +
        LORE_LEVELS.map(function (l) {
          var on = S.lore === l.id;
          return '<button type="button" data-lore="' + esc(l.id) + '" class="jai-group-row" style="width:100%;background:transparent;border:none;border-bottom:0.5px solid rgba(84,84,88,0.42);color:inherit;text-align:left;cursor:pointer;">' +
            '<div><div style="font-size:15px;font-weight:500;">' + esc(l.id) + '</div>' +
            '<div style="font-size:12.5px;color:rgba(235,235,245,0.6);margin-top:2px;">' + esc(l.sub) + '</div></div>' +
            '<span style="color:#0A84FF;font-size:17px;font-weight:700;">' + (on ? "✓" : "") + '</span></button>';
        }).join("") +
        '</div>' +
        '<div class="jai-group">' +
        '<div class="jai-group-row">' +
        '<div><div style="font-size:15px;font-weight:500;">Auto-Speak Replies</div>' +
        '<div style="font-size:12.5px;color:rgba(235,235,245,0.6);margin-top:2px;">Play character voice automatically on new replies</div></div>' +
        '<button type="button" id="jai-as-tog" class="jai-switch' + (S.autoSpeak ? " on" : "") + '" aria-label="Auto-Speak"></button></div></div>' +
        '<div><div class="jai-dock-label" style="margin-bottom:6px;">Custom Character &amp; System Directive</div>' +
        '<textarea id="jai-csys" class="jai-ta" rows="3" placeholder="e.g., Address me concisely, keep answers crisp, or set custom lore...">' + esc(S.customSys) + '</textarea></div>';

      v.querySelectorAll("[data-lore]").forEach(function (b) {
        b.onclick = function () { S.lore = b.dataset.lore; saveS(); renderTab("persona"); };
      });
      v.querySelector("#jai-as-tog").onclick = function () { S.autoSpeak = !S.autoSpeak; saveS(); renderTab("persona"); };
      v.querySelector("#jai-csys").oninput = function (e) { S.customSys = e.target.value; saveS(); };

    } else if (tab === "canvas") {
      v.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;padding:0 4px;">' +
        '<span class="jai-dock-label">Code &amp; Markdown Workspace</span>' +
        '<span id="jcv-stat" style="font-size:12px;color:rgba(235,235,245,0.6);">0 chars</span></div>' +
        '<textarea id="jcv-ta" class="jai-ta" rows="10" placeholder="Draft code, HTML/JS, or structured prompts here..."></textarea>' +
        '<iframe id="jcv-prev" sandbox="allow-scripts" title="Canvas preview" style="display:none;width:100%;height:220px;border-radius:16px;border:0.5px solid rgba(255,255,255,0.14);background:#ffffff;"></iframe>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        '<button type="button" id="jcv-send" class="jai-btn">Insert into Chat</button>' +
        '<button type="button" id="jcv-run" class="jai-btn ghost">Live Preview</button>' +
        '<button type="button" id="jcv-copy" class="jai-btn ghost">Copy</button>' +
        '<button type="button" id="jcv-dl" class="jai-btn ghost">Export .md</button>' +
        '<button type="button" id="jcv-clr" class="jai-btn ghost">Clear</button></div>';

      var ta = v.querySelector("#jcv-ta");
      var st = v.querySelector("#jcv-stat");
      var pv = v.querySelector("#jcv-prev");
      ta.value = S.canvas;
      function upd() {
        st.textContent = ta.value.length + " chars · ~" + Math.round(ta.value.length / 4) + " tokens";
      }
      upd();
      ta.oninput = function () { S.canvas = ta.value; saveS(); upd(); };
      v.querySelector("#jcv-run").onclick = function () {
        if (pv.style.display === "none") {
          pv.style.display = "block";
          pv.srcdoc = ta.value;
          this.textContent = "Hide Preview";
        } else {
          pv.style.display = "none";
          this.textContent = "Live Preview";
        }
      };
      v.querySelector("#jcv-send").onclick = function () { if (ta.value.trim()) { setInputText(ta.value); closeSheet(); } };
      v.querySelector("#jcv-copy").onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(ta.value); };
      v.querySelector("#jcv-dl").onclick = function () {
        if (!ta.value.trim()) return;
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([ta.value], { type: "text/markdown" }));
        a.download = "canvas-" + Date.now() + ".md";
        a.click();
      };
      v.querySelector("#jcv-clr").onclick = function () { ta.value = ""; S.canvas = ""; pv.style.display = "none"; saveS(); upd(); };

    } else if (tab === "prompts") {
      v.innerHTML =
        '<div id="jp-fill-box" style="display:none;background:rgba(44,44,46,0.75);padding:13px;border-radius:18px;border:0.5px solid rgba(255,255,255,0.14);"></div>' +
        '<div class="jai-group">' +
        S.prompts.map(function (p, i) {
          return '<div class="jai-group-row" style="align-items:flex-start;">' +
            '<div style="flex:1;min-width:0;"><div style="font-size:15px;font-weight:500;">' + esc(p.t) + '</div>' +
            '<div style="font-size:12.5px;color:rgba(235,235,245,0.6);margin-top:3px;white-space:pre-wrap;">' + esc(p.b) + '</div></div>' +
            '<div style="display:flex;gap:6px;flex:0 0 auto;">' +
            '<button type="button" data-use="' + i + '" class="jai-btn sm">Use</button>' +
            '<button type="button" data-del="' + i + '" class="jai-btn ghost sm">Delete</button></div></div>';
        }).join("") +
        '</div>' +
        '<details style="background:rgba(44,44,46,0.56);padding:12px 15px;border-radius:18px;border:0.5px solid rgba(255,255,255,0.09);">' +
        '<summary style="cursor:pointer;font-size:14px;font-weight:500;">+ New Prompt Template</summary>' +
        '<input id="jp-nt" class="jai-in" placeholder="Template name" style="margin-top:10px;" />' +
        '<textarea id="jp-nb" class="jai-ta" rows="3" placeholder="Prompt body (use [topic] or [code] for variables)" style="margin-top:8px;"></textarea>' +
        '<button type="button" id="jp-save" class="jai-btn sm" style="margin-top:8px;">Save Template</button></details>';

      v.querySelector("#jp-save").onclick = function () {
        var t = v.querySelector("#jp-nt").value.trim();
        var b = v.querySelector("#jp-nb").value.trim();
        if (!t || !b) return;
        S.prompts.unshift({ t: t, b: b });
        saveS();
        renderTab("prompts");
      };
      v.querySelectorAll("[data-del]").forEach(function (b) {
        b.onclick = function () { S.prompts.splice(Number(b.dataset.del), 1); saveS(); renderTab("prompts"); };
      });
      v.querySelectorAll("[data-use]").forEach(function (b) {
        b.onclick = function () {
          var p = S.prompts[Number(b.dataset.use)];
          var tags = Array.from(new Set(p.b.match(/\[([^\]]+)\]/g) || []));
          if (!tags.length) { setInputText(p.b); closeSheet(); return; }
          var fb = v.querySelector("#jp-fill-box");
          fb.style.display = "block";
          fb.innerHTML =
            '<div style="font-size:14px;font-weight:600;margin-bottom:6px;">' + esc(p.t) + '</div>' +
            tags.map(function (tg) {
              return '<input class="jai-in" data-tag="' + esc(tg) + '" placeholder="' + esc(tg.slice(1, -1)) + '" style="margin-top:6px;" />';
            }).join("") +
            '<div style="display:flex;gap:6px;margin-top:10px;">' +
            '<button type="button" id="jp-apply" class="jai-btn sm">Insert</button>' +
            '<button type="button" id="jp-cancel" class="jai-btn ghost sm">Cancel</button></div>';
          fb.querySelector("#jp-cancel").onclick = function () { fb.style.display = "none"; };
          fb.querySelector("#jp-apply").onclick = function () {
            var outTxt = p.b;
            fb.querySelectorAll("input[data-tag]").forEach(function (inpEl) {
              if (inpEl.value.trim()) outTxt = outTxt.split(inpEl.dataset.tag).join(inpEl.value.trim());
            });
            setInputText(outTxt);
            closeSheet();
          };
        };
      });

    } else if (tab === "memory") {
      v.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;padding:0 4px;">' +
        '<span class="jai-dock-label">Persistent Memory Vault</span>' +
        (S.mems.length ? '<button type="button" id="jm-clear" class="jai-btn ghost sm">Clear All</button>' : '') +
        '</div>' +
        '<div style="display:flex;gap:8px;">' +
        '<input id="jm-in" class="jai-in" placeholder="Save preference or fact..." style="flex:1;" />' +
        '<button type="button" id="jm-add" class="jai-btn">Add</button></div>' +
        (S.mems.length
          ? '<div class="jai-group">' +
            S.mems.map(function (m, i) {
              return '<div class="jai-group-row">' +
                '<span style="font-size:14.5px;">' + esc(m) + '</span>' +
                '<button type="button" data-dm="' + i + '" class="jai-btn ghost sm">Remove</button></div>';
            }).join("") +
            '</div>'
          : '<div style="font-size:13px;color:rgba(235,235,245,0.45);padding:8px 4px;">No saved memories yet. Type /remember fact in chat or add above.</div>');

      v.querySelector("#jm-add").onclick = function () {
        var val = v.querySelector("#jm-in").value.trim();
        if (!val) return;
        S.mems.push(val);
        saveS();
        renderTab("memory");
      };
      var clrBtn = v.querySelector("#jm-clear");
      if (clrBtn) clrBtn.onclick = function () { S.mems = []; saveS(); renderTab("memory"); };
      v.querySelectorAll("[data-dm]").forEach(function (b) {
        b.onclick = function () { S.mems.splice(Number(b.dataset.dm), 1); saveS(); renderTab("memory"); };
      });

    } else if (tab === "history") {
      var ms = getMsgs();
      var chars = ms.reduce(function (a, b) { return a + b.text.length; }, 0);
      v.innerHTML =
        '<div class="jai-group"><div class="jai-group-row">' +
        '<span style="font-size:13px;color:rgba(235,235,245,0.6);">Current thread: <strong style="color:#FFFFFF;">' + ms.length + ' msgs</strong> (~' + Math.round(chars / 4) + ' tokens)</span>' +
        '<div style="display:flex;gap:6px;">' +
        '<button type="button" id="jb-save" class="jai-btn sm">Bookmark</button>' +
        '<button type="button" id="je-md" class="jai-btn ghost sm">Export .md</button></div></div></div>' +
        '<input id="js-q" class="jai-in" placeholder="Search current conversation..." />' +
        '<div id="js-hits" style="display:flex;flex-direction:column;gap:6px;"></div>' +
        (S.bookmarks.length
          ? '<div class="jai-dock-label" style="margin-top:4px;">Bookmarked Threads</div><div class="jai-group">' +
            S.bookmarks.map(function (bm, i) {
              return '<details class="jai-group-row" style="display:block;">' +
                '<summary style="cursor:pointer;font-size:14px;font-weight:500;">' + esc(bm.title) + ' <span style="color:rgba(235,235,245,0.5);font-weight:400;">(' + esc(bm.date) + ')</span></summary>' +
                '<div style="margin-top:8px;font-size:12.5px;max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;">' +
                bm.msgs.map(function (m) {
                  return '<div><strong style="color:#ffffff;">' + esc(m.role.toUpperCase()) + ':</strong> <span style="color:#d1d1d6;white-space:pre-wrap;">' + esc(m.text) + '</span></div>';
                }).join("") +
                '</div><button type="button" data-rbm="' + i + '" class="jai-btn ghost sm" style="margin-top:8px;">Delete</button></details>';
            }).join("") +
            '</div>'
          : '');

      v.querySelector("#jb-save").onclick = function () {
        if (!ms.length) return;
        S.bookmarks.unshift({
          title: ms[0].text.slice(0, 52),
          date: new Date().toLocaleString(),
          msgs: ms.map(function (m) { return { role: m.role, text: m.text }; })
        });
        saveS();
        renderTab("history");
      };
      v.querySelectorAll("[data-rbm]").forEach(function (b) {
        b.onclick = function () { S.bookmarks.splice(Number(b.dataset.rbm), 1); saveS(); renderTab("history"); };
      });
      v.querySelector("#je-md").onclick = function () {
        if (!ms.length) return;
        var md = ms.map(function (m) { return "### " + m.role.toUpperCase() + "\n" + m.text; }).join("\n\n---\n\n");
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
        a.download = "conversation-" + Date.now() + ".md";
        a.click();
      };
      var sq = v.querySelector("#js-q");
      var sh = v.querySelector("#js-hits");
      sq.oninput = function () {
        var q = sq.value.trim().toLowerCase();
        if (!q) { sh.innerHTML = ""; return; }
        var hits = ms.filter(function (m) { return m.text.toLowerCase().indexOf(q) !== -1; });
        sh.innerHTML = hits.length
          ? '<div class="jai-group">' + hits.map(function (h, idx) {
              return '<div data-hit="' + idx + '" class="jai-group-row" style="display:block;cursor:pointer;">' +
                '<strong style="color:#ffffff;font-size:11.5px;">' + esc(h.role.toUpperCase()) + '</strong>' +
                '<div style="color:rgba(235,235,245,0.6);font-size:13px;margin-top:2px;">' + esc(h.text.slice(0, 140)) + '...</div></div>';
            }).join("") + '</div>'
          : '<div style="font-size:13px;color:rgba(235,235,245,0.45);">No matching messages.</div>';
        sh.querySelectorAll("[data-hit]").forEach(function (el) {
          el.onclick = function () {
            var target = hits[Number(el.dataset.hit)].el;
            closeSheet();
            target.scrollIntoView({ behavior: "smooth", block: "center" });
            target.classList.add("jai-hl");
            setTimeout(function () { target.classList.remove("jai-hl"); }, 2200);
          };
        });
      };
    }
  }

  var SLASH_CMDS = [
    { cmd: "/protocol", desc: "Switch intelligence protocol", fn: function () { openSheet("modes"); } },
    { cmd: "/persona", desc: "Roleplay depth, Auto-Speak & directives", fn: function () { openSheet("persona"); } },
    { cmd: "/canvas", desc: "Code & Live HTML Preview workspace", fn: function () { openSheet("canvas"); } },
    { cmd: "/prompts", desc: "Insert prompt template", fn: function () { openSheet("prompts"); } },
    { cmd: "/memory", desc: "Manage persistent memory", fn: function () { openSheet("memory"); } },
    { cmd: "/threads", desc: "Search, bookmark, or export chat", fn: function () { openSheet("history"); } },
    { cmd: "/voice", desc: "Toggle Auto-Speak character voice", fn: function () { S.autoSpeak = !S.autoSpeak; saveS(); openSheet("persona"); } }
  ];

  // Unstick & enhance sidebar drawer with tap-outside + swipe-left close
  function bindSidebarClose(drawer) {
    if (drawer.dataset.jaiDrawerBound) return;
    drawer.dataset.jaiDrawerBound = "1";
    var startX = 0;
    drawer.addEventListener("touchstart", function (e) {
      if (e.touches && e.touches[0]) startX = e.touches[0].clientX;
    }, { passive: true });
    drawer.addEventListener("touchend", function (e) {
      if (e.changedTouches && e.changedTouches[0]) {
        var dx = e.changedTouches[0].clientX - startX;
        if (dx < -55) {
          var menuBtn = document.querySelector("header button, nav button");
          if (menuBtn) menuBtn.click();
        }
      }
    }, { passive: true });

    document.addEventListener("click", function (e) {
      var rect = drawer.getBoundingClientRect();
      if (rect.width > 120 && rect.left >= -5 && e.clientX > rect.right + 8) {
        var menuBtn = document.querySelector("header button, nav button");
        if (menuBtn) menuBtn.click();
      }
    }, true);
  }

  function polishMenusAndSettings() {
    document.querySelectorAll("div, section, aside, ul").forEach(function (el) {
      if (el.id === "jai-sheet-backdrop" || el.id === "jai-slash-menu" || el.closest("#jai-sheet-backdrop,#jai-slash-menu") || isAuthUi(el)) return;
      var txt = (el.innerText || "").toLowerCase();
      var st = window.getComputedStyle(el);

      if ((txt.indexOf("voice provider") !== -1 || txt.indexOf("api key") !== -1 || txt.indexOf("custom system") !== -1 || txt.indexOf("gem manager") !== -1) &&
          el.offsetHeight > 140) {
        el.classList.add("jai-apple-settings-panel");
        return;
      }

      if (st.position === "fixed" && el.offsetWidth > 180 && el.offsetWidth < window.innerWidth * 0.92 && el.offsetHeight > window.innerHeight * 0.5) {
        el.classList.add("jai-apple-sidebar");
        bindSidebarClose(el);
        return;
      }

      if ((st.position === "fixed" || st.position === "absolute" || el.getAttribute("role") === "menu" || el.getAttribute("role") === "listbox") &&
          el.offsetParent !== null && el.offsetHeight > 45 && el.offsetHeight < window.innerHeight * 0.85 && el.offsetWidth > 100) {
        el.classList.add("jai-apple-popover");
      }
    });
  }

  function wire() {
    var sb = document.getElementById("jai-sheet-backdrop");
    var sc = document.getElementById("jai-sheet-close");
    var sg = document.getElementById("jai-sheet-grabber");
    if (sc) sc.onclick = closeSheet;
    if (sg) sg.onclick = closeSheet;
    if (sb) sb.onclick = function (e) { if (e.target === sb) closeSheet(); };

    document.querySelectorAll("#jai-tabs .jai-tab").forEach(function (t) {
      t.onclick = function () { renderTab(t.dataset.tab); };
    });

    var vcBtn = null;
    document.querySelectorAll('button, a, [role="button"]').forEach(function (el) {
      if (el.id === "jai-mode-pill" || el.closest("#jai-sheet-backdrop,#jai-slash-menu,#jai-hero-cards") || isAuthUi(el)) return;
      var t = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (t.indexOf("video call") !== -1 || t.indexOf("3d call") !== -1 || t.indexOf("3d model") !== -1) {
        el.style.setProperty("display", "none", "important");
        if (!vcBtn) vcBtn = el;
      }
    });

    if (!document.getElementById("jai-mode-pill")) {
      var pill = document.createElement("button");
      pill.type = "button";
      pill.id = "jai-mode-pill";
      pill.title = "Open Intelligence & Persona Settings";
      pill.innerHTML = '<span id="jai-mode-dot"></span><span id="jai-mode-label">' + esc(S.mode) + '</span><span style="color:rgba(235,235,245,0.6);font-size:11px;">⌄</span>';
      pill.onclick = function () { openSheet(curTab); };
      if (vcBtn && vcBtn.parentElement) {
        vcBtn.parentElement.insertBefore(pill, vcBtn);
      }
    }

    updatePill();
    polishMenusAndSettings();
    polishComposer();

    var inp = getComposer();
    if (inp && !inp.dataset.jaiSlashBound) {
      inp.dataset.jaiSlashBound = "1";
      var sm = document.getElementById("jai-slash-menu");
      function hideSlash() { if (sm) sm.style.display = "none"; }

      inp.addEventListener("input", function () {
        var v = inp.isContentEditable ? (inp.textContent || "") : (inp.value || "");
        if (!v.startsWith("/") || v.indexOf(" ") !== -1) { hideSlash(); return; }
        var q = v.toLowerCase();
        var hits = SLASH_CMDS.filter(function (c) { return c.cmd.indexOf(q) === 0; });
        if (!hits.length) { hideSlash(); return; }
        var r = inp.getBoundingClientRect();
        sm.style.left = Math.max(10, r.left) + "px";
        sm.style.width = Math.min(350, window.innerWidth - 20) + "px";
        sm.style.bottom = (window.innerHeight - r.top + 8) + "px";
        sm.style.top = "auto";
        sm.innerHTML = hits.map(function (h, i) {
          return '<button type="button" class="jai-slash-item" data-idx="' + i + '">' +
            '<span class="jai-slash-cmd">' + esc(h.cmd) + '</span>' +
            '<span class="jai-slash-desc">' + esc(h.desc) + '</span></button>';
        }).join("");
        sm.style.display = "block";
        sm.querySelectorAll(".jai-slash-item").forEach(function (btn) {
          btn.onclick = function () {
            var item = hits[Number(btn.dataset.idx)];
            setInputText("");
            hideSlash();
            item.fn();
          };
        });
      });

      inp.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { hideSlash(); return; }
        if (e.key === "Enter") {
          var rawTxt = (inp.isContentEditable ? (inp.textContent || "") : (inp.value || "")).trim();
          if (rawTxt.toLowerCase().startsWith("/remember ")) {
            e.preventDefault();
            e.stopPropagation();
            var fact = rawTxt.slice(10).trim();
            if (fact) { S.mems.push(fact); saveS(); }
            setInputText("");
            hideSlash();
            openSheet("memory");
            return;
          }
          var hit = SLASH_CMDS.find(function (c) { return c.cmd === rawTxt.toLowerCase(); });
          if (hit) {
            e.preventDefault();
            e.stopPropagation();
            setInputText("");
            hideSlash();
            hit.fn();
          }
        }
      }, true);
    }
  }

  var rafId = null;
  function sched() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = null;
      try { wire(); } catch (e) {}
    });
  }

  if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", sched);
  else sched();
  new MutationObserver(function (records) {
    if (records.some(function (record) {
      var container = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      return container && container.closest('#settingsScreen, #plusSheet, #jai-sheet-backdrop');
    })) sched();
  }).observe(document.body, { childList: true, subtree: true });
})();

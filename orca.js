```javascript
/*!
 * OrcaCore v0.3.2 — por OneSide Studios
 * Librería para crear videojuegos en la web sin tocar canvas.
 *
 *   import Orca from "https://cdn.jsdelivr.net/gh/oneside-studios/OrcaCore@0.3.2/orca.js";
 *
 *   objeto.Orca.set.Collision({ shape: "rect", size: "contain" });
 *   objeto.Orca.set.Movement("left");
 *   Orca.get.Collides(a, b, () => { ... });
 *   Orca.debug.Collision = true;
 */
(function (root) {
  "use strict";

  // =====================================================================
  //  VERSIÓN
  //  Cambia únicamente este valor al publicar una nueva versión.
  // =====================================================================
  var ORCA_VERSION = "0.3.2";

  var hasDOM = typeof document !== "undefined" && typeof window !== "undefined";

  // =====================================================================
  //  Utilidades
  // =====================================================================

  function isEl(o) {
    return typeof Element !== "undefined" && o instanceof Element;
  }

  /** Pasa las claves de un objeto a minúsculas: { Type, Key } -> { type, key } */
  function lowerKeys(o) {
    var r = {};
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k.toLowerCase()] = o[k];
    return r;
  }

  // =====================================================================
  //  COLISIONES
  // =====================================================================

  var entries = [];
  var byTarget = new WeakMap();
  var debugAll = false;

  function baseBox(o) {
    if (isEl(o)) {
      var r = o.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return {
      x: o.x || 0,
      y: o.y || 0,
      w: o.w != null ? o.w : (o.width || 0),
      h: o.h != null ? o.h : (o.height || 0),
    };
  }

  function parseSize(v, full) {
    if (v == null || v === "contain") return full;
    if (typeof v === "number") return v;
    var s = String(v).trim();
    if (s.slice(-1) === "%") return (parseFloat(s) / 100) * full;
    return parseFloat(s) || 0;
  }

  function shapeOf(entry) {
    var b = baseBox(entry.target);
    var size = entry.size;
    var w = b.w, h = b.h;

    if (Array.isArray(size)) {
      w = parseSize(size[0], b.w);
      h = parseSize(size[1], b.h);
    } else if (size !== "contain" && size != null) {
      w = h = parseSize(size, Math.min(b.w, b.h));
    }

    var x = b.x + (b.w - w) / 2;
    var y = b.y + (b.h - h) / 2;

    if (entry.shape === "circle") {
      return { type: "circle", x: x + w / 2, y: y + h / 2, r: Math.min(w, h) / 2 };
    }

    if (entry.shape === "polygon" && entry.points) {
      return { type: "polygon", x: x, y: y, points: entry.points };
    }

    return { type: "rect", x: x, y: y, w: w, h: h };
  }

  function worldPoints(c) {
    if (c.type === "rect") {
      return [
        [c.x, c.y],
        [c.x + c.w, c.y],
        [c.x + c.w, c.y + c.h],
        [c.x, c.y + c.h]
      ];
    }

    return c.points.map(function (p) {
      return [p[0] + c.x, p[1] + c.y];
    });
  }

  function project(pts, ax) {
    var min = Infinity, max = -Infinity;

    for (var i = 0; i < pts.length; i++) {
      var d = pts[i][0] * ax[0] + pts[i][1] * ax[1];
      if (d < min) min = d;
      if (d > max) max = d;
    }

    return [min, max];
  }

  function axesOf(pts) {
    var out = [];

    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      var ex = b[0] - a[0], ey = b[1] - a[1];
      var len = Math.hypot(ex, ey) || 1;

      out.push([-ey / len, ex / len]);
    }

    return out;
  }

  function polyPoly(pa, pb) {
    var axes = axesOf(pa).concat(axesOf(pb));

    for (var i = 0; i < axes.length; i++) {
      var A = project(pa, axes[i]), B = project(pb, axes[i]);
      if (A[1] < B[0] || B[1] < A[0]) return false;
    }

    return true;
  }

  function pointInPoly(px, py, pts) {
    var inside = false;

    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1];
      var xj = pts[j][0], yj = pts[j][1];

      if ((yi > py) !== (yj > py) &&
          px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }

    return inside;
  }

  function distSeg(px, py, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var l2 = dx * dx + dy * dy;

    var t = l2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));

    return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
  }

  function circlePoly(c, pts) {
    if (pointInPoly(c.x, c.y, pts)) return true;

    for (var i = 0; i < pts.length; i++) {
      if (distSeg(c.x, c.y, pts[i], pts[(i + 1) % pts.length]) <= c.r) {
        return true;
      }
    }

    return false;
  }

  function intersects(a, b) {
    if (a.type === "circle" && b.type === "circle") {
      return Math.hypot(a.x - b.x, a.y - b.y) <= a.r + b.r;
    }

    if (a.type === "rect" && b.type === "rect") {
      return a.x < b.x + b.w &&
        a.x + a.w > b.x &&
        a.y < b.y + b.h &&
        a.y + a.h > b.y;
    }

    if (a.type === "circle") return circlePoly(a, worldPoints(b));
    if (b.type === "circle") return circlePoly(b, worldPoints(a));

    return polyPoly(worldPoints(a), worldPoints(b));
  }

  function registerCollision(target, opts) {
    opts = lowerKeys(opts || {});

    var entry = byTarget.get(target);

    if (!entry) {
      entry = { target: target };
      byTarget.set(target, entry);
      entries.push(entry);
    }

    entry.shape = opts.shape || entry.shape || "rect";
    entry.size = opts.size !== undefined
      ? opts.size
      : (entry.size !== undefined ? entry.size : "contain");

    entry.points = opts.points || entry.points || null;

    if (opts.debug !== undefined) entry.debug = !!opts.debug;

    refreshDebug();
    return entry;
  }

  function entryOf(target) {
    return byTarget.get(target) || registerCollision(target);
  }

  // ---------- Debug (divs encima de los objetos) ----------
  // Cada hitbox con debug es un <div> fijo, sin eventos, que se pone encima del objeto.
  // Solo se escribe en el DOM cuando algo cambió, y en pantallas táctiles se actualiza
  // cada 2 frames para cuidar la batería y el rendimiento.

  var IS_TOUCH = hasDOM && (("ontouchstart" in window) || (navigator.maxTouchPoints > 0));
  var DEBUG_EVERY = IS_TOUCH ? 2 : 1;
  var debugBox = null;
  var debugRaf = null;
  var debugFrame = 0;

  function anyDebug() {
    if (debugAll) return true;

    for (var i = 0; i < entries.length; i++) {
      if (entries[i].debug) return true;
    }

    return false;
  }

  function dropDebugEl(entry) {
    if (entry.dbgEl && entry.dbgEl.parentNode) {
      entry.dbgEl.parentNode.removeChild(entry.dbgEl);
    }

    entry.dbgEl = null;
    entry.dbgKey = null;
  }

  function refreshDebug() {
    if (!hasDOM) return;

    if (anyDebug()) startDebug();
    else stopDebug();
  }

  function startDebug() {
    if (debugBox) return;

    if (!document.body) {
      document.addEventListener("DOMContentLoaded", refreshDebug, { once: true });
      return;
    }

    debugBox = document.createElement("div");
    debugBox.id = "orca-debug";
    debugBox.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:2147483647";

    document.body.appendChild(debugBox);

    (function loop() {
      debugRaf = requestAnimationFrame(loop);

      if (++debugFrame % DEBUG_EVERY === 0) updateDebug();
    })();
  }

  function stopDebug() {
    if (debugRaf) cancelAnimationFrame(debugRaf);

    debugRaf = null;

    for (var i = 0; i < entries.length; i++) {
      dropDebugEl(entries[i]);
    }

    if (debugBox && debugBox.parentNode) {
      debugBox.parentNode.removeChild(debugBox);
    }

    debugBox = null;
  }

  function r1(n) {
    return Math.round(n * 10) / 10;
  }

  function updateDebug() {
    if (!debugBox) return;

    var i, j, e;

    // 1) Lecturas (todas juntas, antes de escribir en el DOM)
    var shapes = new Array(entries.length);

    for (i = 0; i < entries.length; i++) {
      shapes[i] = shapeOf(entries[i]);
    }

    // 2) Escrituras (solo si algo cambió)
    for (i = 0; i < entries.length; i++) {
      e = entries[i];

      if (!debugAll && !e.debug) {
        if (e.dbgEl) dropDebugEl(e);
        continue;
      }

      var s = shapes[i], hit = false;

      for (j = 0; j < shapes.length; j++) {
        if (i !== j && intersects(s, shapes[j])) {
          hit = true;
          break;
        }
      }

      var bx, by, bw, bh, clip = "";

      if (s.type === "circle") {
        bx = s.x - s.r;
        by = s.y - s.r;
        bw = bh = s.r * 2;
      } else if (s.type === "polygon") {
        var wp = worldPoints(s);
        var minX = Infinity, minY = Infinity;
        var maxX = -Infinity, maxY = -Infinity;

        for (j = 0; j < wp.length; j++) {
          if (wp[j][0] < minX) minX = wp[j][0];
          if (wp[j][0] > maxX) maxX = wp[j][0];
          if (wp[j][1] < minY) minY = wp[j][1];
          if (wp[j][1] > maxY) maxY = wp[j][1];
        }

        bx = minX;
        by = minY;
        bw = maxX - minX;
        bh = maxY - minY;

        clip = "polygon(" + wp.map(function (q) {
          return r1(q[0] - minX) + "px " + r1(q[1] - minY) + "px";
        }).join(",") + ")";
      } else {
        bx = s.x;
        by = s.y;
        bw = s.w;
        bh = s.h;
      }

      bx = r1(bx);
      by = r1(by);
      bw = r1(bw);
      bh = r1(bh);

      var key = s.type + "|" + bx + "|" + by + "|" + bw + "|" + bh + "|" + (hit ? 1 : 0);

      if (e.dbgKey === key) continue;
      e.dbgKey = key;

      if (!e.dbgEl) {
        e.dbgEl = document.createElement("div");
        e.dbgEl.style.cssText =
          "position:absolute;left:0;top:0;box-sizing:border-box;border:2px solid;will-change:transform";

        debugBox.appendChild(e.dbgEl);
      }

      var rgb = hit ? "255,23,68" : "0,230,118";
      var st = e.dbgEl.style;

      st.transform = "translate3d(" + bx + "px," + by + "px,0)";
      st.width = bw + "px";
      st.height = bh + "px";
      st.borderColor = "rgb(" + rgb + ")";
      st.background = "rgba(" + rgb + "," + (clip ? ".35" : ".2") + ")";
      st.borderRadius = s.type === "circle" ? "50%" : "0";
      st.clipPath = clip;
      st.webkitClipPath = clip;
    }
  }

  // =====================================================================
  //  MOVIMIENTO
  // =====================================================================

  var TYPES = ["forward", "backward", "left", "right", "jump"];

  var TYPE_ALIASES = {
    rigth: "right",
    up: "forward",
    down: "backward"
  };

  var DEFAULT_KEYS = {
    forward: ["arrowup"],
    backward: ["arrowdown"],
    left: ["arrowleft"],
    right: ["arrowright"],
    jump: [" "],
  };

  var KEY_ALIASES = {
    downarrow: "arrowdown",
    uparrow: "arrowup",
    leftarrow: "arrowleft",
    rightarrow: "arrowright",
    space: " ",
    spacebar: " ",
    esc: "escape",
  };

  var BTN_LABELS = {
    forward: "▲",
    backward: "▼",
    left: "◀",
    right: "▶",
    jump: "JUMP"
  };

  var movers = [];
  var moverOf = new WeakMap();
  var pressed = {};
  var buttons = {};
  var loopRunning = false;
  var lastTime = 0;
  var listenersReady = false;
  var styleReady = false;

  var HAS_TRANSLATE = hasDOM &&
    typeof document.documentElement.style.translate === "string";

  function nowMs() {
    return (typeof performance !== "undefined" && performance.now)
      ? performance.now()
      : Date.now();
  }

  function normKey(k) {
    var s = String(k);
    var low = s.toLowerCase();

    if (s === " ") return " ";

    return KEY_ALIASES[low] || low;
  }

  function parseType(t) {
    var low = String(t).toLowerCase();
    low = TYPE_ALIASES[low] || low;

    if (TYPES.indexOf(low) === -1) {
      throw new Error(
        'Orca.set.Movement: tipo "' + t + '" no válido. Usa: ' + TYPES.join(", ")
      );
    }

    return low;
  }

  /** device: undefined | 1 | 2 | 3 | [n] | [n, "idBoton"] */
  function parseDevice(d) {
    var n = 1, id = null;

    if (Array.isArray(d)) {
      if (d.length) n = d[0];
      if (d.length > 1) id = d[1];
    } else if (d != null) {
      n = d;
    }

    n = Number(n);

    if (n !== 1 && n !== 2 && n !== 3) {
      throw new Error(
        "Orca.set.Movement: device debe ser 1 (PC), 2 (móvil) o 3 (ambos)"
      );
    }

    return {
      pc: n === 1 || n === 3,
      phone: n === 2 || n === 3,
      id: id
    };
  }

  function ensureStyle() {
    if (styleReady || !hasDOM) return;

    var st = document.createElement("style");
    st.id = "orca-style";

    // :where() => especificidad 0: tu CSS siempre gana sin necesidad de !important
    st.textContent =
      ":where(.orca-btn){--s:clamp(44px,15vmin,76px);--g:calc(var(--s)*.14);" +
      "--x0:calc(var(--g) + env(safe-area-inset-left,0px));--x1:calc(var(--x0) + var(--s) + var(--g));" +
      "--x2:calc(var(--x1) + var(--s) + var(--g));" +
      "--y0:calc(var(--g) + env(safe-area-inset-bottom,0px));--y1:calc(var(--y0) + var(--s) + var(--g));" +
      "--y2:calc(var(--y1) + var(--s) + var(--g));" +
      "position:fixed;width:var(--s);height:var(--s);border-radius:50%;border:0;" +
      "background:rgba(124,77,255,.55);color:#fff;font-family:sans-serif;font-weight:700;" +
      "font-size:calc(var(--s)*.34);cursor:pointer;touch-action:none;user-select:none;" +
      "-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;" +
      "z-index:2147483000;padding:0;margin:0}" +
      ":where(.orca-btn:active){background:rgba(124,77,255,.9)}" +
      ":where(.orca-btn-left){left:var(--x0);bottom:var(--y1)}" +
      ":where(.orca-btn-right){left:var(--x2);bottom:var(--y1)}" +
      ":where(.orca-btn-forward){left:var(--x1);bottom:var(--y2)}" +
      ":where(.orca-btn-backward){left:var(--x1);bottom:var(--y0)}" +
      ":where(.orca-btn-jump){right:calc(var(--g)*2 + env(safe-area-inset-right,0px));bottom:var(--y1);" +
      "width:calc(var(--s)*1.3);height:calc(var(--s)*1.3);font-size:calc(var(--s)*.28)}";

    document.head.appendChild(st);
    styleReady = true;
  }

  /** Crea (o reutiliza) un botón táctil y le conecta el binding. Devuelve cleanup. */
  function attachButton(binding, id) {
    if (!hasDOM) return function () {};

    var info = buttons[id];

    if (!info) {
      var el = document.getElementById(id);
      var created = false;

      if (!el) {
        ensureStyle();

        el = document.createElement("button");
        el.id = id;
        el.type = "button";
        el.className = "orca-btn orca-btn-" + binding.type;
        el.textContent = BTN_LABELS[binding.type];

        created = true;

        var add = function () {
          document.body.appendChild(el);
        };

        if (document.body) add();
        else document.addEventListener("DOMContentLoaded", add, { once: true });
      }

      info = buttons[id] = {
        el: el,
        count: 0,
        created: created
      };
    }

    info.count++;

    var el2 = info.el;

    function down(e) {
      e.preventDefault();

      try {
        el2.setPointerCapture(e.pointerId);
      } catch (err) {}

      binding.holds[e.pointerId] = true;
      ensureLoop();
    }

    function up(e) {
      delete binding.holds[e.pointerId];
    }

    function noMenu(e) {
      e.preventDefault();
    }

    el2.addEventListener("pointerdown", down);
    el2.addEventListener("pointerup", up);
    el2.addEventListener("pointercancel", up);
    el2.addEventListener("contextmenu", noMenu);

    return function () {
      el2.removeEventListener("pointerdown", down);
      el2.removeEventListener("pointerup", up);
      el2.removeEventListener("pointercancel", up);
      el2.removeEventListener("contextmenu", noMenu);

      binding.holds = {};

      info.count--;

      if (info.count <= 0) {
        if (info.created && el2.parentNode) {
          el2.parentNode.removeChild(el2);
        }

        delete buttons[id];
      }
    };
  }

  function bindingActive(b) {
    for (var p in b.holds) {
      if (b.holds[p]) return true;
    }

    if (!b.pc) return false;

    var i;

    if (b.combination) {
      for (i = 0; i < b.keys.length; i++) {
        if (!pressed[b.keys[i]]) return false;
      }

      return b.keys.length > 0;
    }

    for (i = 0; i < b.keys.length; i++) {
      if (pressed[b.keys[i]]) return true;
    }

    return false;
  }

  function isBoundKey(k) {
    for (var i = 0; i < movers.length; i++) {
      var bs = movers[i].bindings;

      for (var j = 0; j < bs.length; j++) {
        if (bs[j].pc && bs[j].keys.indexOf(k) !== -1) return true;
      }
    }

    return false;
  }

  function setupListeners() {
    if (listenersReady || !hasDOM) return;

    listenersReady = true;

    function typing(e) {
      var t = e.target;

      return t && (
        t.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
      );
    }

    window.addEventListener("keydown", function (e) {
      if (typing(e)) return;

      var k = e.key ? e.key.toLowerCase() : "";
      var c = e.code ? e.code.toLowerCase() : "";
      var bound = isBoundKey(k) || isBoundKey(c);

      if (k) pressed[k] = true;
      if (c) pressed[c] = true;

      if (bound) {
        e.preventDefault();
        ensureLoop();
      }
    });

    window.addEventListener("keyup", function (e) {
      var k = e.key ? e.key.toLowerCase() : "";
      var c = e.code ? e.code.toLowerCase() : "";

      if (k) delete pressed[k];
      if (c) delete pressed[c];
    });

    window.addEventListener("blur", function () {
      pressed = {};
    });
  }

  function ensureLoop() {
    if (loopRunning) return;

    loopRunning = true;
    lastTime = nowMs();

    requestAnimationFrame(tick);
  }

  function tick() {
    var t = nowMs();
    var dt = Math.min((t - lastTime) / 1000, 0.05);

    lastTime = t;

    var active = false;

    for (var i = 0; i < movers.length; i++) {
      if (stepMover(movers[i], dt)) active = true;
    }

    if (active) requestAnimationFrame(tick);
    else loopRunning = false;
  }

  function stepMover(mv, dt) {
    var act = {}, any = false, i;

    for (i = 0; i < mv.bindings.length; i++) {
      var b = mv.bindings[i];

      if (bindingActive(b)) {
        act[b.type] = true;
        any = true;
      }
    }

    var ax = (act.right ? 1 : 0) - (act.left ? 1 : 0);
    var ay = (act.backward ? 1 : 0) - (act.forward ? 1 : 0);

    if (ax && ay) {
      ax *= Math.SQRT1_2;
      ay *= Math.SQRT1_2;
    }

    var dx = ax * mv.speed * dt;
    var dy = ay * mv.speed * dt;

    // Salto: sube con jumpForce y cae con gravity, relativo a donde esté el personaje
    if (act.jump && mv.jy === 0 && mv.vy === 0) {
      mv.vy = -mv.jumpForce;
    }

    if (mv.vy !== 0 || mv.jy < 0) {
      var prev = mv.jy;

      mv.vy += mv.gravity * dt;
      mv.jy += mv.vy * dt;

      if (mv.jy >= 0) {
        mv.jy = 0;
        mv.vy = 0;
      }

      dy += mv.jy - prev;
    }

    if (dx || dy) applyMove(mv, dx, dy);

    return any || mv.jy < 0 || mv.vy !== 0;
  }

  function applyMove(mv, dx, dy) {
    var t = mv.target;

    if (mv.isEl) {
      mv.tx += dx;
      mv.ty += dy;

      if (HAS_TRANSLATE) {
        t.style.translate = mv.tx + "px " + mv.ty + "px";
      } else {
        t.style.transform = "translate(" + mv.tx + "px," + mv.ty + "px)";
      }
    } else {
      t.x = (t.x || 0) + dx;
      t.y = (t.y || 0) + dy;
    }
  }

  function moverFor(target) {
    var mv = moverOf.get(target);

    if (!mv) {
      mv = {
        target: target,
        isEl: isEl(target),
        bindings: [],
        tx: 0,
        ty: 0,
        jy: 0,
        vy: 0,
        speed: 200,
        jumpForce: 600,
        gravity: 1800,
      };

      moverOf.set(target, mv);
      movers.push(mv);
    }

    return mv;
  }

  function removeBindingOfType(mv, type) {
    for (var i = mv.bindings.length - 1; i >= 0; i--) {
      if (mv.bindings[i].type === type) {
        mv.bindings[i].cleanup();
        mv.bindings.splice(i, 1);
      }
    }
  }

  function addBinding(mv, cfg) {
    var type = parseType(cfg.type);
    var dev = parseDevice(cfg.device);

    var keys = cfg.key != null ? cfg.key : DEFAULT_KEYS[type];

    if (!Array.isArray(keys)) keys = [keys];

    keys = keys.map(normKey);

    removeBindingOfType(mv, type);

    var b = {
      type: type,
      keys: keys,
      pc: dev.pc,
      phone: dev.phone,
      combination: !!cfg.combination,
      holds: {},
      cleanup: function () {},
    };

    if (dev.phone) {
      b.cleanup = attachButton(b, dev.id || "orca-" + type);
    }

    mv.bindings.push(b);

    if (cfg.speed != null) mv.speed = Number(cfg.speed);
    if (cfg.jumpforce != null) mv.jumpForce = Number(cfg.jumpforce);
    if (cfg.gravity != null) mv.gravity = Number(cfg.gravity);
  }

  /**
   * Orca.set.Movement(objeto, "left")
   * Orca.set.Movement(objeto, ["left", "right", "jump"])
   * Orca.set.Movement(objeto, { type, key, combination, device, speed, jumpForce, gravity })
   */
  function setMovement(target, arg) {
    if (!target) {
      throw new Error("Orca.set.Movement: falta el objeto");
    }

    if (arg == null) {
      throw new Error("Orca.set.Movement: falta el tipo de movimiento");
    }

    var mv = moverFor(target);

    setupListeners();

    var list = Array.isArray(arg) ? arg : [arg];

    list.forEach(function (item) {
      if (typeof item === "string") {
        addBinding(mv, { type: item });
      } else {
        addBinding(mv, lowerKeys(item));
      }
    });

    return target;
  }

  function removeMovement(target) {
    var mv = moverOf.get(target);

    if (!mv) return;

    mv.bindings.forEach(function (b) {
      b.cleanup();
    });

    movers.splice(movers.indexOf(mv), 1);
    moverOf.delete(target);
  }

  // =====================================================================
  //  API PÚBLICA
  // =====================================================================

  var Orca = {
    version: ORCA_VERSION,
    set: {},
    get: {},
    remove: {},
    debug: {},
  };

  Orca.set.Collision = function (target, opts) {
    if (!target) {
      throw new Error("Orca.set.Collision: falta el objeto");
    }

    registerCollision(target, opts);
    return target;
  };

  Orca.get.Collides = function (a, b, fn) {
    var hit = intersects(
      shapeOf(entryOf(a)),
      shapeOf(entryOf(b))
    );

    if (hit && typeof fn === "function") fn(a, b);

    return hit;
  };

  Orca.remove.Collision = function (target) {
    var e = byTarget.get(target);

    if (!e) return;

    dropDebugEl(e);
    entries.splice(entries.indexOf(e), 1);
    byTarget.delete(target);

    refreshDebug();
  };

  Orca.set.Movement = setMovement;
  Orca.remove.Movement = removeMovement;

  Object.defineProperty(Orca.debug, "Collision", {
    enumerable: true,

    get: function () {
      return debugAll;
    },

    set: function (v) {
      debugAll = !!v;
      refreshDebug();
    },
  });

  // ---------- objeto.Orca.set... ----------

  var bound = new WeakMap();

  /** Devuelve la API enlazada a un objeto: Orca.bind(obj).set.Movement("left") */
  Orca.bind = function (target) {
    var api = bound.get(target);

    if (api) return api;

    api = {
      set: {
        Collision: function (opts) {
          Orca.set.Collision(target, opts);
          return target;
        },

        Movement: function (arg) {
          setMovement(target, arg);
          return target;
        },
      },

      get: {
        Collides: function (other, fn) {
          return Orca.get.Collides(target, other, fn);
        },
      },

      remove: {
        Collision: function () {
          Orca.remove.Collision(target);
        },

        Movement: function () {
          removeMovement(target);
        },
      },
    };

    bound.set(target, api);

    return api;
  };

  // Todos los elementos HTML ganan la propiedad .Orca
  if (
    typeof Element !== "undefined" &&
    !Object.prototype.hasOwnProperty.call(Element.prototype, "Orca")
  ) {
    Object.defineProperty(Element.prototype, "Orca", {
      configurable: true,

      get: function () {
        return Orca.bind(this);
      },
    });
  }

  // Exposición global opcional y exportación ES Module.
  // En el navegador, globalThis y window hacen referencia al mismo objeto.
  root.Orca = Orca;

})(globalThis);

export default globalThis.Orca;

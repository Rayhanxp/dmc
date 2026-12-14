/*
 * Kosh preview shim for the design artboards (*.dc.html).
 * NOT the original design-tool runtime (that file was never available). Written for Kosh so the
 * artboards render in a normal browser and in Playwright screenshots. It understands only what the
 * artboards use: <helmet>, {{expr}} interpolation, <sc-for list as>, <sc-if value>, and the
 * `class Component extends DCLogic { renderVals() }` script with data-props defaults.
 * Override props through the URL, e.g. SA-Overview.dc.html?theme=dark&showDrawer=false
 */
(function () {
  class DCLogic { constructor(props) { this.props = props; } }

  function evalExpr(expr, scope) {
    try { return Function(...Object.keys(scope), `"use strict"; return (${expr});`)(...Object.values(scope)); }
    catch { return undefined; }
  }
  const unwrap = (s) => { const m = /^\s*\{\{([\s\S]*)\}\}\s*$/.exec(s || ""); return m ? m[1] : s; };
  const interp = (str, scope) => str.replace(/\{\{([\s\S]*?)\}\}/g, (_, e) => { const v = evalExpr(e.trim(), scope); return v == null ? "" : String(v); });

  function render(node, scope, out) {
    if (node.nodeType === 3) { out.push(document.createTextNode(interp(node.nodeValue, scope))); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === "sc-for") {
      const list = evalExpr(unwrap(node.getAttribute("list")), scope) || [];
      const as = node.getAttribute("as") || "item";
      list.forEach((item, i) => node.childNodes.forEach((c) => render(c, { ...scope, [as]: item, index: i }, out)));
      return;
    }
    if (tag === "sc-if") {
      if (evalExpr(unwrap(node.getAttribute("value")), scope)) node.childNodes.forEach((c) => render(c, scope, out));
      return;
    }
    const el = document.createElementNS(node.namespaceURI, node.localName);
    for (const a of node.attributes) if (!a.name.startsWith("hint-")) el.setAttribute(a.name, interp(a.value, scope));
    const kids = [];
    (tag === "template" ? node.content : node).childNodes.forEach((c) => render(c, scope, kids));
    kids.forEach((k) => el.appendChild(k));
    out.push(el);
  }

  function boot() {
    const root = document.querySelector("x-dc");
    if (!root) return;
    const helmet = root.querySelector("helmet");
    if (helmet) { [...helmet.childNodes].forEach((n) => document.head.appendChild(n)); helmet.remove(); }

    const script = document.querySelector("script[data-dc-script]");
    const schema = script ? JSON.parse(script.getAttribute("data-props") || "{}") : {};
    const props = {};
    for (const [k, v] of Object.entries(schema)) if (!k.startsWith("$") && v && "default" in v) props[k] = v.default;
    new URLSearchParams(location.search).forEach((v, k) => { props[k] = v === "true" ? true : v === "false" ? false : v; });

    let vals = {};
    if (script) {
      try {
        const Component = Function("DCLogic", `${script.textContent}; return Component;`)(DCLogic);
        vals = new Component(props).renderVals() || {};
      } catch (e) { console.error("artboard script failed", e); }
    }
    const scope = { ...props, ...vals, props };
    const out = [];
    root.childNodes.forEach((c) => render(c, scope, out));
    root.replaceChildren(...out);
    root.style.display = "block";
    document.documentElement.dataset.rendered = "1";
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

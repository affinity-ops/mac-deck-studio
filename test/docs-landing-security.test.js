const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const docsDir = path.join(__dirname, "..", "docs");

test("GitHub Pages SEO Landing Site (docs/) — Security & SEO Integrity", async (t) => {
  await t.test("enforces strict CSP without unsafe-inline or unsafe-eval and contains zero inline handlers", () => {
    const html = fs.readFileSync(path.join(docsDir, "index.html"), "utf8");

    const cspMatch = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    assert.ok(cspMatch, "Missing Content-Security-Policy meta tag");
    const csp = cspMatch[1];
    assert.ok(csp.includes("default-src 'none'"), "CSP must deny default-src");
    assert.ok(csp.includes("script-src 'self'"), "CSP must restrict script-src to 'self'");
    assert.ok(csp.includes("style-src 'self'"), "CSP must restrict style-src to 'self'");
    assert.ok(!csp.includes("unsafe-inline"), "CSP must not allow unsafe-inline");
    assert.ok(!csp.includes("unsafe-eval"), "CSP must not allow unsafe-eval");

    assert.ok(!/\son[a-z]+\s*=/i.test(html), "HTML must not contain inline event handlers");
    assert.ok(!/\sstyle\s*=/i.test(html), "HTML must not contain inline style attributes");
  });

  await t.test("site.js uses safe DOM APIs with zero innerHTML, eval, storage, or blocking dialogs", () => {
    const js = fs.readFileSync(path.join(docsDir, "site.js"), "utf8");
    for (const forbidden of [
      "innerHTML",
      "outerHTML",
      "insertAdjacentHTML",
      "document.write",
      "eval(",
      "localStorage",
      "sessionStorage",
      "alert(",
      "confirm(",
      "prompt(",
    ]) {
      assert.ok(!js.includes(forbidden), `Forbidden API found in docs/site.js: ${forbidden}`);
    }
  });

  await t.test("embeds valid JSON-LD SoftwareApplication + FAQPage schema and intact assets", () => {
    const html = fs.readFileSync(path.join(docsDir, "index.html"), "utf8");
    const ldMatch = html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);
    assert.ok(ldMatch, "Missing JSON-LD structured data block");
    const parsed = JSON.parse(ldMatch[1]);
    assert.ok(Array.isArray(parsed["@graph"]), "JSON-LD @graph must be an array");

    const appNode = parsed["@graph"].find((n) => n["@type"] === "SoftwareApplication");
    const faqNode = parsed["@graph"].find((n) => n["@type"] === "FAQPage");
    assert.ok(appNode && appNode.name === "Mac Deck Studio", "Missing SoftwareApplication schema");
    assert.equal(appNode.offers.price, "0");
    assert.ok(faqNode && faqNode.mainEntity.length >= 5, "Missing FAQPage schema entries");

    for (const rel of [
      ".nojekyll",
      "icon.svg",
      "site.css",
      "site.js",
      "robots.txt",
      "sitemap.xml",
      "screenshots/01-studio-main.png",
      "screenshots/02-website-symbol-editor.png",
      "screenshots/03-about-asai.png",
    ]) {
      assert.ok(fs.existsSync(path.join(docsDir, rel)), `Missing required docs asset: ${rel}`);
    }
  });
});

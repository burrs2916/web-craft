// @vitest-environment jsdom
/**
 * Phase 9 P1 contract: the published-artefact read-back must be deterministic
 * and honest. It answers "did my config change land in the HTML?" without
 * pretending to be a browser's getComputedStyle.
 */
import { describe, expect, it } from "vitest";

import { inspectPreviewComputed, inspectPreviewDom } from "../previewArtifact";

function artefact(color: string): string {
  return `<!doctype html><html><head>` +
    `<style>.nav-link{color:${color};background:transparent}</style>` +
    `</head><body><nav id="top">` +
    `<a class="nav-link" style="color:${color}" href="/a">Home</a>` +
    `<a class="nav-link" href="/b">Docs</a></nav>` +
    `<script>var MENU_COLOR="${color}"; var INIT_YEAR=2026;</script>` +
    `</body></html>`;
}

const parser = (html: string): Document => new DOMParser().parseFromString(html, "text/html");

describe("preview_dom · structural read-back of the published HTML", () => {
  it("reports real nodes, block counts and a stable htmlDigest", () => {
    const html = artefact("#9ca3af");
    const a = inspectPreviewDom(html, { selector: "a.nav-link" }, parser);
    expect(a.method).toBe("static-html");
    expect(a.htmlDigest).toMatch(/^fnv1a-[0-9a-f]{8}$/);
    expect(a.htmlBytes).toBe(html.length);
    expect(a.totalElements).toBeGreaterThan(5);
    expect(a.styleBlockCount).toBe(1);
    expect(a.scriptBlockCount).toBe(1);
    expect(a.matchedTotal).toBe(2);
    expect(a.nodes[0].tag).toBe("a");
    expect(a.nodes[0].className).toBe("nav-link");
    expect(a.nodes[0].inlineStyles.color).toBe("#9ca3af");
    expect(a.nodes[0].text).toBe("Home");
    // DOM result must not pretend to carry computed-style data.
    expect(a).not.toHaveProperty("cssMatches");
    expect(a).not.toHaveProperty("properties");
  });

  it("htmlDigest moves when the published color changes (the core black-box proof)", () => {
    const before = inspectPreviewDom(artefact("#9ca3af"), {}, parser);
    const after = inspectPreviewDom(artefact("#ff9800"), {}, parser);
    expect(before.htmlDigest).not.toBe(after.htmlDigest);
    expect(inspectPreviewDom(artefact("#9ca3af"), {}, parser).htmlDigest).toBe(before.htmlDigest);
  });

  it("invalid selector falls back to body and records a warning, maxNodes truncates honestly", () => {
    const html = artefact("#9ca3af");
    const bad = inspectPreviewDom(html, { selector: ">>>" }, parser);
    expect(bad.warnings.length).toBeGreaterThan(0);
    expect(bad.nodes[0].tag).toBe("body");
    const limited = inspectPreviewDom(html, { selector: "a.nav-link", maxNodes: 1 }, parser);
    expect(limited.nodes).toHaveLength(1);
    expect(limited.matchedTotal).toBe(2);
    expect(limited.truncated).toBe(true);
  });
});

describe("preview_computed · style facts from the artefact, never a guess", () => {
  it("prefers inline style, falls back to matching CSS rules, returns null when absent", () => {
    const r = inspectPreviewComputed(
      artefact("#9ca3af"),
      { selector: "a.nav-link", keys: ["color", "background", "border"] },
      parser,
    );
    expect(r.method).toBe("static-html-cascade");
    expect(r.properties.color).toBe("#9ca3af");
    expect(r.properties.background).toBe("transparent");
    expect(r.properties.border).toBeNull();
    expect(r.note).toContain("不是 window.getComputedStyle");
    expect(r.cssMatches.length).toBeGreaterThan(0);
  });

  it("exposes injected runtime variables so JS-driven config is not invisible", () => {
    const r = inspectPreviewComputed(artefact("#654d17"), {}, parser);
    expect(r.injectedVars).toContainEqual({ name: "MENU_COLOR", value: "#654d17" });
    expect(r.injectedVars).toContainEqual({ name: "INIT_YEAR", value: "2026" });
  });

  it("a config change is visible in both the resolved property and the digest", () => {
    const before = inspectPreviewComputed(artefact("#9ca3af"), { keys: ["color"], selector: "a.nav-link" }, parser);
    const after = inspectPreviewComputed(artefact("#ff9800"), { keys: ["color"], selector: "a.nav-link" }, parser);
    expect(before.properties.color).toBe("#9ca3af");
    expect(after.properties.color).toBe("#ff9800");
    expect(before.htmlDigest).not.toBe(after.htmlDigest);
  });
});

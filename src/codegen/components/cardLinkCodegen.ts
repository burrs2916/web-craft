/**
 * Publish-side resolver for the shared card link contract.
 *
 * All three card components funnel their `<a>` generation through here so the
 * preview/publish behaviour is identical to `container` and `link-button`:
 * `resolveMenuLink` is the single source of truth for page/anchor links.
 */
import type { MenuItem } from "../../editor/utils/menuItems";
import type { ViewFileRef } from "../../shared/viewFile";
import { normalizeCardLink, safeCardHref } from "../../editor/data/cardLink";
import { escapeHTML } from "../layout";
import { resolveMenuLink } from "./layout/shared";

export interface CardLinkAttrs {
  /** False for an empty, unsafe or unresolvable link: emit the historical <div>, never a fake <a>. */
  clickable: boolean;
  /** Already HTML-escaped href. */
  href: string;
  /** Already-escaped extra attributes (data-view-link / data-anchor / target+rel). */
  attrs: string;
}

const NOT_CLICKABLE: CardLinkAttrs = { clickable: false, href: "", attrs: "" };

/** page/anchor ids are interpolated into data-* attributes by resolveMenuLink, so reject attribute-breaking chars. */
const ATTR_UNSAFE = /["<>&]/;

export function resolveCardLink(
  raw: unknown,
  views: ViewFileRef[],
  preview: boolean,
): CardLinkAttrs {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const link = normalizeCardLink(obj);
  if (link.link === "") return NOT_CLICKABLE;

  let href: string;
  let attrs = "";
  if (link.linkType === "page" || link.linkType === "anchor") {
    // resolveMenuLink writes the raw id into data-view-link / data-anchor. An
    // id carrying a quote would break out of the attribute, so refuse it.
    if (ATTR_UNSAFE.test(link.link)) return NOT_CLICKABLE;
    const r = resolveMenuLink(
      { label: "", linkType: link.linkType, href: link.link, sourceUrl: link.sourceUrl } as MenuItem,
      views,
      preview,
    );
    // viewPageHref returns "#" when the target view was never generated and no
    // sourceUrl provenance exists. Do not ship a dead href="#"; fall back to an
    // honest non-clickable card instead of inventing a destination.
    if (r.href === "#") return NOT_CLICKABLE;
    href = r.href || `#${link.link}`;
    attrs = r.extraAttrs;
  } else {
    href = safeCardHref(link.link);
    if (href !== "" && link.linkTarget === "_blank") {
      attrs = ' target="_blank" rel="noopener noreferrer"';
    }
  }

  const safe = safeCardHref(href);
  if (safe === "") return NOT_CLICKABLE;
  return { clickable: true, href: escapeHTML(safe), attrs };
}

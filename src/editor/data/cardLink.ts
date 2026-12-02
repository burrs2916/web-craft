/**
 * Card link contract — ONE vocabulary for every card-ish component.
 *
 * `link-button` already ships the exact same four keys:
 * link / linkType / linkTarget / sourceUrl. `container` ships the same three
 * semantic keys minus linkTarget (it has no new-tab option). This leaf module
 * lets `card`, `feature-cards` and `article-list-card` reuse that contract
 * instead of inventing a second one, so an external agent learns it once for
 * the whole editor and the property panel, canvas and published output cannot
 * drift.
 *
 * LEAF: type-only imports, no store / renderer / codegen dependencies. Codegen
 * imports this module in reverse (never the other way round).
 */
import type { MouseEvent } from "react";
import type { ConfigField } from "../../types/editor";

export const CARD_LINK_TYPES = ["page", "url", "anchor"] as const;
export type CardLinkType = (typeof CARD_LINK_TYPES)[number];

export interface CardLink {
  /** Empty = the card is NOT clickable (honest <div>, never a fake href). */
  link: string;
  /** Same vocabulary as navbar / link-button / container. */
  linkType: CardLinkType;
  linkTarget: "_self" | "_blank";
  /** Provenance only: publish-side fallback when the target view was skipped. */
  sourceUrl: string;
}

export const DEFAULT_CARD_LINK: CardLink = {
  link: "",
  linkType: "url",
  linkTarget: "_self",
  sourceUrl: "",
};

/** Tolerant parser: array items and top-level configs share one shape. Dirty values fall back, never throw. */
export function normalizeCardLink(raw: unknown): CardLink {
  const c = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const t = String(c.linkType ?? "url");
  return {
    link: typeof c.link === "string" ? c.link.trim() : "",
    linkType: (CARD_LINK_TYPES as readonly string[]).includes(t) ? (t as CardLinkType) : "url",
    linkTarget: String(c.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
    sourceUrl: typeof c.sourceUrl === "string" ? c.sourceUrl : "",
  };
}

/**
 * Field definitions usable BOTH at the top level (card) and inside
 * `list-editor.itemFields` (feature-cards / article-list-card): `hidden`
 * receives the current config / current item respectively, same signature.
 */
export const CARD_LINK_FIELDS: ConfigField[] = [
  {
    key: "link", label: "跳转链接", type: "text", defaultValue: "",
    placeholder: "如 view_projects、/projects 或 https://…",
    help: "留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home）",
  },
  {
    key: "linkType", label: "链接类型", type: "select", defaultValue: "url",
    options: [
      { label: "站内页面（切视图）", value: "page" },
      { label: "外部链接", value: "url" },
      { label: "锚点滚动", value: "anchor" },
    ],
    hidden: (c) => !String(c.link ?? "").trim(),
    help: "与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件",
  },
  {
    key: "linkTarget", label: "打开方式", type: "select", defaultValue: "_self",
    options: [
      { label: "当前页", value: "_self" },
      { label: "新窗口", value: "_blank" },
    ],
    hidden: (c) => !String(c.link ?? "").trim() || String(c.linkType ?? "url") !== "url",
    help: "新窗口必带 rel=noopener noreferrer",
  },
  {
    key: "sourceUrl", label: "源站 URL", type: "text", defaultValue: "",
    hidden: () => true,
    help: "反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址",
  },
];

/** Attach a group label for top-level property panels; list items stay flat. */
export function cardLinkFieldsWithGroup(group: string): ConfigField[] {
  return CARD_LINK_FIELDS.map((f) => ({ ...f, group }));
}

/**
 * Protocol allow-list for user-supplied hrefs. Relative paths, anchors and
 * generated view filenames carry no scheme and pass through untouched, so
 * existing output stays byte-identical; only unknown schemes are rejected.
 */
export function safeCardHref(href: string): string {
  const v = href.trim();
  if (v === "") return "";
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v);
  if (scheme && !["http", "https", "mailto", "tel", "data"].includes(scheme[1].toLowerCase())) {
    return "";
  }
  return v;
}

/** Editor-side href: page/anchor become a hash so the canvas never navigates away. */
export function cardLinkEditorHref(link: CardLink): string | undefined {
  if (link.link === "") return undefined;
  if (link.linkType === "page" || link.linkType === "anchor") return `#${link.link}`;
  return safeCardHref(link.link) || undefined;
}

/** Editor-side clickability: page links stay clickable in edit mode (switchView), url/anchor only in preview. */
export function isCardLinkClickable(link: CardLink, isEdit: boolean): boolean {
  return link.link !== "" && (link.linkType === "page" || !isEdit);
}

/**
 * ONE editor-side prop bundle for all three card renderers. Mirrors
 * LinkButtonRenderer exactly: page links switch views in edit/preview and emit
 * data-view-link, anchors smooth-scroll, url links only navigate in preview.
 * The `switchView` callback is passed in (hooks stay in the React component,
 * never in this leaf) so per-item links in a card grid share one store hook.
 */
export interface CardLinkEditorProps {
  clickable: boolean;
  href?: string;
  target?: "_blank";
  rel?: "noopener noreferrer";
  "data-view-link"?: string;
  "data-anchor"?: string;
  onClick?: (e: MouseEvent) => void;
}

export function cardLinkEditorProps(
  link: CardLink,
  isEdit: boolean,
  switchView: (viewId: string) => void,
): CardLinkEditorProps {
  if (!isCardLinkClickable(link, isEdit)) return { clickable: false };
  const isPage = link.linkType === "page";
  const isAnchor = link.linkType === "anchor";
  const href = cardLinkEditorHref(link);
  if (!href) return { clickable: false };
  const target = !isPage && !isAnchor && link.linkTarget === "_blank" ? "_blank" : undefined;
  const out: CardLinkEditorProps = {
    clickable: true,
    href,
    target,
    rel: target === "_blank" ? "noopener noreferrer" : undefined,
    onClick: (e: MouseEvent) => {
      if (isPage) {
        e.stopPropagation();
        switchView(link.link);
      } else if (isAnchor && !isEdit) {
        const el = document.getElementById(link.link);
        if (el) {
          e.preventDefault();
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    },
  };
  if (isPage) out["data-view-link"] = link.link;
  if (isAnchor) out["data-anchor"] = link.link;
  return out;
}

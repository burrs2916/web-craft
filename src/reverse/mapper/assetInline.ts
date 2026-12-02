/**
 * 反推资产内联（P2 · 根治发布产物破图）。
 *
 * 背景：采集链路把同源图片 src 折回成站内相对路径（normalizeAssetUrl / projectedUrls），
 * 发布端 imageCodegen（media.ts）原样吐进 `<img src="/projects/snap-craft/icon.png">`；
 * codegen/publish 全栈没有任何资源 base-url / 内联机制 → 独立产物（含编辑器预览）里
 * 这些文件不存在 → 破图，表现为用户看到的"信息不全"。本模块在物化之后、写盘之前，
 * 把同源静态资产 fetch 成 data URI 写进 draft.config，产物自包含。
 *
 * 设计纪律：
 * - 异步 pass，零侵入 materialize（materialize 保持同步、既有测试零回归）；
 * - resolver 不存在（reverse_remap 无采集服务 / legacy 路径）→ 整段空操作，字节级零回归；
 * - 只动 image / video / audio / carousel 的静态资源键；data: 已内联的跳过；
 * - 解析失败 / 非同源 / 超大小上限 → 原值不动 + 计数 failed，绝不抛错中断管线。
 */
import type { SceneDSL } from "../../types/scene";

/** 资产解析器：传入（相对或绝对）资源 URL，返回 data URI 或 null（保留原值）。 */
export type AssetResolver = (url: string) => Promise<string | null>;

/** 各类组件里要尝试内联的静态资源 config 键 */
const ASSET_KEYS_BY_TYPE: Record<string, string[]> = {
  image: ["source"],
  video: ["source", "poster"],
  audio: ["source", "cover"],
};

const MAX_INLINE_BYTES = 2 * 1024 * 1024; // 2MB 上限，避免把大图/视频轰进 JSON

type AnyComp = { type: string; config?: Record<string, unknown> };

function guessMime(url: string): string {
  const m = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url);
  switch ((m?.[1] ?? "").toLowerCase()) {
    case "png": return "image/png";
    case "jpg": case "jpeg": return "image/jpeg";
    case "gif": return "image/gif";
    case "webp": return "image/webp";
    case "svg": return "image/svg+xml";
    case "avif": return "image/avif";
    case "mp4": return "video/mp4";
    case "webm": return "video/webm";
    case "mp3": return "audio/mpeg";
    case "ogg": return "audio/ogg";
    case "wav": return "audio/wav";
    default: return "application/octet-stream";
  }
}

/**
 * 构造一个基于 loopback 采集服务的资产解析器：把站内相对路径 / 同源绝对 URL
 * fetch 成 data URI。解析失败 / 非同源 / 超上限 → 返回 null（调用方保留原值）。
 */
export function makeLoopbackAssetResolver(baseUrl: string, opts?: { maxBytes?: number }): AssetResolver {
  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    origin = baseUrl.replace(/\/+$/, "");
  }
  const maxBytes = opts?.maxBytes ?? MAX_INLINE_BYTES;
  return async (url: string) => {
    const trimmed = url.trim();
    if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("#") || trimmed.startsWith("blob:")) {
      return null;
    }
    let target: string;
    if (trimmed.startsWith("//")) {
      target = origin.split(":")[0] + ":" + trimmed;
    } else if (trimmed.startsWith("/")) {
      target = origin + trimmed;
    } else if (/^[a-z]+:/i.test(trimmed)) {
      // 绝对 URL：仅同源才内联（外链保持原样，避免把第三方图塞进产物）
      try {
        if (new URL(trimmed).origin !== origin) return null;
        target = trimmed;
      } catch {
        return null;
      }
    } else {
      // 无 scheme 的裸相对（如 "icon.png"）→ 无法安全解析，跳过
      return null;
    }
    try {
      const res = await fetch(target, { cache: "no-store" });
      if (!res.ok) return null;
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > maxBytes) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > maxBytes) return null;
      const mime =
        (res.headers.get("content-type") || guessMime(target)).split(";")[0].trim() || guessMime(target);
      // Latin1 二进制串 → btoa（字节 0-255 与 Latin1 一一对应，与浏览器 btoa 同语义）
      let binary = "";
      const CHUNK = 0x8000;
      for (let i = 0; i < buf.length; i += CHUNK) {
        binary += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + CHUNK)));
      }
      return `data:${mime};base64,${btoa(binary)}`;
    } catch {
      return null;
    }
  };
}

/**
 * 物化后内联：扫描 scene 所有组件的静态资源键，命中则替换为 data URI。
 * 返回内联成功 / 失败计数（失败 = 原值保留，不抛错）。resolver 为空 → 原样返回零计数。
 */
export async function inlineReverseAssets(
  scene: SceneDSL,
  resolver: AssetResolver | null | undefined,
): Promise<{ inlined: number; failed: number }> {
  if (!resolver) return { inlined: 0, failed: 0 };
  let inlined = 0;
  let failed = 0;
  for (const view of scene.views ?? []) {
    // favicon（视图级 metadata）：采集期把同源绝对 URL（如 loopback 服务的
    // /favicon.svg）写进 canvasConfig.metadata.favicon，codegen 原样透传 →
    // 采集服务一停，发布产物全站 favicon 死链。走同一条 resolver 内联成
    // data URI；解析失败/非同源 → 原值保留计 failed，绝不中断管线。
    const meta = view.canvasConfig?.metadata;
    if (meta && typeof meta.favicon === "string") {
      const fav = meta.favicon.trim();
      if (fav && !fav.startsWith("data:")) {
        const data = await resolver(fav);
        if (data) {
          meta.favicon = data;
          inlined++;
        } else {
          failed++;
        }
      }
    }
    for (const raw of view.components ?? []) {
      const comp = raw as unknown as AnyComp;
      const cfg = comp.config;
      if (!cfg || typeof cfg !== "object") continue;
      const keys = ASSET_KEYS_BY_TYPE[comp.type];
      if (keys) {
        for (const k of keys) {
          const v = typeof cfg[k] === "string" ? (cfg[k] as string).trim() : "";
          if (!v || v.startsWith("data:")) continue;
          const data = await resolver(v);
          if (data) {
            cfg[k] = data;
            inlined++;
          } else {
            failed++;
          }
        }
      }
      // carousel 的 slides[].imageUrl（嵌套数组，单独处理）
      if (comp.type === "carousel") {
        const slides = Array.isArray(cfg.slides) ? (cfg.slides as Array<Record<string, unknown>>) : [];
        for (const slide of slides) {
          const v = typeof slide.imageUrl === "string" ? (slide.imageUrl as string).trim() : "";
          if (!v || v.startsWith("data:")) continue;
          const data = await resolver(v);
          if (data) {
            slide.imageUrl = data;
            inlined++;
          } else {
            failed++;
          }
        }
      }
    }
  }
  return { inlined, failed };
}

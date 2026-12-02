/**
 * 开工任务书守门（刀 56 重写版）。
 * ① 点名的 canvas_ops 动作必须真实存在于双端词表（教 AI 用不存在的动作 = 教它撞墙）；
 * ② 旧管线动作一个都不许回潮（用户判旧方案作废；文档/代码最容易"说着新词、留着旧路"）；
 * ③ 红线口径不许从任务书里丢失。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildStudioKickoffBrief,
  studioBannedLegacyTokens,
  studioRequiredCanvasActions,
} from "../kickoffBrief";
import { CANVAS_OPS_ACTION_LIST } from "../../../canvasops/executor";

describe("buildStudioKickoffBrief（AI 原生主线）", () => {
  it("点名的 canvas_ops 动作必须在词表里（asset_import 必须在）", () => {
    const vocab = new Set<string>(CANVAS_OPS_ACTION_LIST);
    const missing = studioRequiredCanvasActions().filter((a) => !vocab.has(a));
    expect(missing).toEqual([]);
    expect(studioRequiredCanvasActions()).toContain("asset_import");
  });

  it("旧管线动作不许回潮：任务书正文不得含任何禁用 token", () => {
    const text = buildStudioKickoffBrief({
      siteName: "生态站",
      siteId: "site-9",
      projectRoot: "/abs/proj",
    });
    for (const banned of studioBannedLegacyTokens()) {
      expect(text, `任务书出现了已废弃的 ${banned}`).not.toContain(banned);
    }
  });

  it("红线口径齐全", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/abs/proj", siteId: "s1" });
    expect(text).toContain("/abs/proj");
    expect(text).toContain("**只读**");
    expect(text).toContain("DB WRITE RULE");
    expect(text).toContain("droppedKeys");
    expect(text).toContain("不问，接着干"); // 刀 95（李先生真机口径）：疑问不许踢回用户
    expect(text).not.toContain("一次只问一个问题");
    expect(text).toContain("siteId=s1");
    expect(text).toContain("plan_apply");
    expect(text).not.toContain("undefined");
  });

  it("没有 siteId 时不编造落点，让 AI 问那唯一的一个问题", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/abs/p2" });
    expect(text).toContain("scene_list");
    expect(text).toContain("只问这一次");
  });
});

/**
 * 刀 57 · 落点直通。
 *
 * 起因是链路上的一处"事实丢失"：用户是在**某个场景**上点的「反推」入口，入口手里就拿着
 * 那个场景 id，却只转成 siteId 传进工作台。于是任务书只能要求 AI 用 scene_list 反查落点 ——
 * 站点下 0 个场景 → AI 反问用户（用户已经用点击回答过一次）；≥2 个场景 → AI 只能猜，
 * 猜错就是把一整站搭进别的场景。这一组测试锁的是：**已经知道的事不许再问、不许再猜**。
 */
describe("迁移使命与表格交付（刀 81 · 李先生口径：反推 = 把存量项目搬上平台，搬完不再需要原项目）", () => {
  const text = buildStudioKickoffBrief({ projectRoot: "/p/biosphere-static" });
  it("使命段：搬家口径 + 成功判据 + 行为推论都在", () => {
    for (const token of ["搬家", "客户搬完后不再需要原项目", "视图命名沿用原项目的页面语义", "可编辑"]) {
      expect(text, `缺「${token}」`).toContain(token);
    }
  });
  it("两处表格交付点名（扫完清单表 / 完工对账表）", () => {
    expect(text).toContain("markdown 表格");
    expect(text).toContain("对账表");
  });
  it("刀 95：每步收尾必须给「下一步」一行，且不许写成问句（小模型接力口径）", () => {
    expect(text).toContain("「下一步：<具体要做的那一件事>」");
    expect(text).toContain("不许写成问句");
    expect(text).toContain("不许停等回复");
    // 栈不匹配只许一行、不开警示段（李先生真机撞出的"⚠️平台栈不匹配"长文病）
    expect(text).toContain("最多占你输出里的一行");
    expect(text).toContain("不许就此问用户");
  });
});

describe("技术栈判定与孪生出口（刀 88：反推终点 = 真实代码，与网站编辑器同一通道）", () => {
  const text = buildStudioKickoffBrief({ projectRoot: "/p/x" });
  it("四个平台栈点名 + 命中/未命中两种口径都在", () => {
    for (const t of ["static-html", "vue", "react", "angular", "同栈复现", "1:1 复现"]) {
      expect(text, `缺 ${t}`).toContain(t);
    }
  });
  it("技术栈判定被写进扫完表格的义务里", () => {
    expect(text).toContain("技术栈判定");
    expect(text).toContain("package.json");
  });
});

describe("扫描与叙述纪律（刀 79 · 真机复盘：8 回合全喂给了目录遍历 + 全程零文字被当成死机）", () => {
  const text = buildStudioKickoffBrief({ projectRoot: "/p/x" });
  it("噪声黑名单点名：依赖产物/lock/生成声明一律不读不进", () => {
    for (const token of ["node_modules", "package-lock", ".svelte-kit", "dist", "*.d.ts"]) {
      expect(text, `扫描纪律缺 ${token}`).toContain(token);
    }
    expect(text).toContain("package.json");
  });
  it("叙述纪律：里程碑要出声，沉默=死机被点名", () => {
    expect(text).toContain("边干边说");
    expect(text).toContain("只干不说");
  });
});

describe("buildStudioKickoffBrief · 落点直通（刀 57）", () => {
  it("给了 landingSceneId：落点写成事实，且不再出现任何\"问落点/反查落点\"的口径", () => {
    const text = buildStudioKickoffBrief({
      projectRoot: "/abs/proj",
      siteId: "site-9",
      landingSceneId: "scene_1730_sceneabc",
    });
    expect(text).toContain("scene_1730_sceneabc");
    // 动作必须真实存在（scene_open 在词表里），且落点写死了参数形状
    expect(new Set<string>(CANVAS_OPS_ACTION_LIST).has("scene_open")).toBe(true);
    expect(text).toContain('scene_open {sceneId:"scene_1730_sceneabc"}');
    // 关键反向断言：这三句都是"落点未知"时才会出现的口径
    expect(text).not.toContain("只问这一次");
    expect(text).not.toContain("问用户搭进哪一个");
    expect(text).not.toContain("用 scene_list 找到 boundSiteId 指向它的场景");
    expect(text).not.toContain("undefined");
  });

  it("落点场景没绑站点：不许停下来问，占位纪律顶上 + 封掉\"用绝对路径绕过\"的邪路（刀 95 改口径）", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/abs/p3", landingSceneId: "scene_x" });
    expect(text).toContain("scene_x");
    expect(text).toContain("WC_CANVAS_NO_SITE");
    // 李先生真机撞出的病根：这一支原文写着「如实告诉我并只问这一个问题」⇒ 助手当场停工反问「要不要先绑站点」。
    // 新口径 = 绑站点是用户的事，AI 用占位继续搭、记待补清单。
    expect(text).toContain("绑不绑定站点是用户的事");
    expect(text).toContain("占位");
    expect(text).toContain("待补素材");
    expect(text).toContain("图像组件编造 source 或写本地绝对路径 = 事故");
    expect(text).not.toContain("只问这一个问题");
  });

  it("只有 siteId（旧链路/续跑作业）：保留反查口径，不假装知道落点", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/abs/p4", siteId: "s9" });
    expect(text).toContain("siteId=s9");
    expect(text).toContain("scene_list");
    expect(text).not.toContain("scene_open {sceneId:");
  });

  it("空白 sceneId 不算落点（不许把空串写成事实）", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/abs/p5", siteId: "s5", landingSceneId: "   " });
    expect(text).not.toContain("scene_open {sceneId:");
    expect(text).toContain("siteId=s5");
  });
});

/**
 * 新主线界面的**源码级**回潮闸门。
 *
 * 上面的产物断言只能管住任务书正文，管不住界面文案。本轮实测抓到一处真实回潮：工作台
 * 「落库」按钮的报错原本写着"先让 AI 把旧管线的产稿动作跑完"（动作名见禁用清单，
 * 为免自我打脸不在此拼出）—— 界面当面指挥用户回老路，而同一页面的任务书禁止 AI 用那个词。
 * 纪律拦不住这种事，把源码当被测对象才拦得住。
 *
 * 不扫 kickoffBrief.ts：它必须持有那份禁用清单本身，扫它等于逼测试挖空自己。
 */
describe("新主线界面不得回潮旧管线动作（源码级）", () => {
  const STUDIO_SURFACES = [
    "src/pages/ReverseStudioPage/index.tsx",
    "src/core/services/window.service.ts",
    // 刀 59 新增的工作台触点：新主线的每一块新面都进这道闸
    "src/reverse/studio/preflight.ts",
    "src/reverse/studio/staging.ts",
    "src/canvasops/presence.ts",
    "src/components/ReverseStagingHost.tsx",
  ];
  for (const file of STUDIO_SURFACES) {
    it(`${file} 不含任何旧管线动作名`, () => {
      const source = readFileSync(file, "utf8");
      for (const banned of studioBannedLegacyTokens()) {
        expect(source, `${file} 出现了已废弃的 ${banned}`).not.toContain(banned);
      }
    });
  }
});

/**
 * 刀 97（真机教训 2026-11-03 在场轮）：旧口径只说「多窗口先 window_list + windowLabel」，
 * 实测 AI 从 window_list 挑了工作台自己的窗（reverse-studio 不消费 canvas_ops），
 * overview 黑等 15s NO_EDITOR × 5 连，搭建段整体挂死（debug.log 09:46~09:51）。
 * 判据：窗口身份 = 开工探针实测的事实，事实必须进任务书；误导文案必须封死不许回潮。
 */
describe("落点窗口真值进任务书（刀 97 · 窗口身份不许 AI 猜）", () => {
  it("有探针应答窗：windowLabel 直接给定真值，且点名 reverse-studio 陷阱", () => {
    const text = buildStudioKickoffBrief({
      projectRoot: "/abs/proj", landingSceneId: "sc-1", siteId: "site-9", landingWindowLabel: "main",
    });
    expect(text).toContain("windowLabel 一律填 `main`");
    expect(text).toContain("reverse-studio");
    expect(text).toContain("不消费 canvas_ops");
  });

  it("无应答窗（开工超时/旧链路）：给判别口径而不是空串，红线句仍在", () => {
    const text = buildStudioKickoffBrief({ projectRoot: "/abs/proj", landingSceneId: "sc-1", siteId: "site-9" });
    expect(text).toContain("只填**装着场景的网站编辑器窗口**");
    expect(text).toContain("reverse-studio");
    expect(text).not.toContain("undefined");
  });

  it("误导文案封死：「多窗口先 window_list + windowLabel」两种分支都不许回潮", () => {
    const withLabel = buildStudioKickoffBrief({ projectRoot: "/p", landingWindowLabel: "main" });
    const bare = buildStudioKickoffBrief({ projectRoot: "/p" });
    expect(withLabel).not.toContain("多窗口先 `window_list` + windowLabel");
    expect(bare).not.toContain("多窗口先 `window_list` + windowLabel");
  });
});

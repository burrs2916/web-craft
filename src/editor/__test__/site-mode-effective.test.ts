/**
 * 站点性质解析（resolveEffectiveSiteMode）回归锁 —— 三端同步的判据真源。
 *
 * 锁的是什么：
 * 1. 显式声明直接采纳（画布/事件引擎/产物零歧义）；
 * 2. **活动视图旧副本排除**：编辑器 store 里活动视图组件存两份 —— 活态 components（新）
 *    与 views[activeViewId].components（懒同步旧副本）。推断若双扫，刚删掉的 API 组件
 *    仍会让画布判 dynamic 而产物判 static —— 三端漂移。此用例锁"以活态为准"；
 * 3. auto 推断与产物共用 codegen inferSiteMode（不建第二份推断逻辑）。
 */
import { describe, test, expect } from "vitest";
import { resolveEffectiveSiteMode } from "../data/siteModeEffective";

const apiComp = { id: "m1", type: "metric", config: { dataMode: "api", dataSourceId: "ds1" } };

describe("resolveEffectiveSiteMode：三端判据真源", () => {
  test("显式声明直接采纳（static/dynamic 均不推断）", () => {
    expect(resolveEffectiveSiteMode({ siteMode: "static", dataSources: [{ id: "ds1", dataMode: "api" }] }))
      .toEqual({ declared: "static", effective: "static", source: "explicit" });
    expect(resolveEffectiveSiteMode({ siteMode: "dynamic" }))
      .toEqual({ declared: "dynamic", effective: "dynamic", source: "explicit" });
  });

  test("编辑器侧：活动视图旧副本排除 —— 刚删掉 API 组件后画布推断回落 static，与产物一致", () => {
    const r = resolveEffectiveSiteMode({
      siteMode: "auto",
      activeComponents: [{ id: "t", type: "text", config: {} }],
      // 懒同步旧副本：活动视图的 views[i].components 里还残留 API 组件（已删）
      views: [
        { id: "v1", components: [apiComp] },
        { id: "v2", components: [{ id: "t2", type: "text", config: {} }] },
      ],
      activeViewId: "v1",
      globalComponents: [],
    });
    expect(r).toEqual({ declared: "auto", effective: "static", source: "inferred" });
  });

  test("编辑器侧：其他视图的 API 组件仍参与推断（只有活动视图副本被排除）", () => {
    const r = resolveEffectiveSiteMode({
      siteMode: "auto",
      activeComponents: [{ id: "t", type: "text", config: {} }],
      views: [
        { id: "v1", components: [{ id: "t1", type: "text", config: {} }] },
        { id: "v2", components: [apiComp] },
      ],
      activeViewId: "v1",
      globalComponents: [],
    });
    expect(r.effective).toBe("dynamic");
  });

  test("scene 侧（不传 activeViewId）：views 全量扫描，与产物 globalConfig 同口径", () => {
    const r = resolveEffectiveSiteMode({
      siteMode: "auto",
      views: [{ components: [apiComp] }],
    });
    expect(r.effective).toBe("dynamic");
    expect(r.source).toBe("inferred");
  });

  test("认证组件/submitUrl 的推断证据与产物 inferSiteMode 同一张表（引用验证）", () => {
    expect(resolveEffectiveSiteMode({ siteMode: "auto", views: [{ components: [{ id: "g", type: "auth-guard", config: {} }] }] }).effective).toBe("dynamic");
    expect(resolveEffectiveSiteMode({ siteMode: "auto", views: [{ components: [{ id: "f", type: "form-container", config: { submitUrl: "https://x/submit" } }] }] }).effective).toBe("dynamic");
    expect(resolveEffectiveSiteMode({ siteMode: "auto", views: [{ components: [{ id: "f", type: "form-container", config: {} }] }] }).effective).toBe("static");
  });
});

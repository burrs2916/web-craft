/**
 * M15（第三十三轮）：落库即接管裁决 —— 纯逻辑锁。
 *
 * 产品裁定：本平台只有两条路（反推接管 / 编辑器发布），"绑定已有项目"不再是
 * 独立用户动作，接管发生在反推落库时。本函数是那条路上唯一的破坏性动作
 * （改写站点绑定）的裁决面，锁四件事：
 * 1. 无绑定或托管 → 放心接管（adopt）；
 * 2. 已接管同一目录 → 幂等（already），重复落库不重绑；
 * 3. 已接管别的工程 → 绝不动（other-project），原因里带现绑定路径让人自查；
 * 4. 没站点/没项目路径 → skip，落库不动绑定。
 */
import { describe, expect, it } from "vitest";
import { planAdoptOnImport } from "../pipeline/wizardModel";

describe("planAdoptOnImport", () => {
  it("无绑定 → 接管", () => {
    expect(planAdoptOnImport(null, "/proj/my-vue", true).kind).toBe("adopt");
  });

  it("托管绑定 → 接管（托管目录让位给项目根，正是接管的含义）", () => {
    expect(
      planAdoptOnImport({ bindingMode: "managed", sourceDir: "" }, "/proj/my-vue", true).kind,
    ).toBe("adopt");
  });

  it("已接管同一目录 → 幂等 already（尾斜杠差异不影响判同）", () => {
    const p = planAdoptOnImport({ bindingMode: "adopted", sourceDir: "/proj/my-vue/" }, "/proj/my-vue", true);
    expect(p.kind).toBe("already");
  });

  it("已接管别的工程 → other-project，绝不覆盖，原因带现绑定路径", () => {
    const p = planAdoptOnImport({ bindingMode: "adopted", sourceDir: "/proj/other" }, "/proj/my-vue", true);
    expect(p.kind).toBe("other-project");
    expect(p.reason).toContain("/proj/other");
  });

  it("没选站点或没项目路径 → skip（落库照常，绑定不动）", () => {
    expect(planAdoptOnImport(null, "/proj/a", false).kind).toBe("skip");
    expect(planAdoptOnImport(null, "   ", true).kind).toBe("skip");
  });
});

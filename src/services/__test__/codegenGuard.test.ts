import { describe, expect, it, vi } from "vitest";
import {
  isAdoptedBinding,
  shouldSkipOtherFrameworkClean,
  parseWriteConflict,
  formatWriteConflictMessage,
  WRITE_CONFLICT_PREFIX,
  PublishConflictError,
  PublishCancelledError,
  isPublishConflictError,
  isPublishCancelledError,
  runWithConflictGuard,
  type WriteConflictDto,
} from "../codegenGuard";
import type { SiteBindingDto } from "../../proto";

describe("isAdoptedBinding（adopted 门禁判定）", () => {
  const binding = (mode: string): SiteBindingDto => ({
    siteId: "s1",
    bindingMode: mode,
    sourceDir: "/Users/x/my-vue-app",
    outputDir: "/Users/x/my-vue-app",
    writePolicy: "manifest_only",
    detectedFramework: "vue",
  });

  it("adopted → true", () => {
    expect(isAdoptedBinding(binding("adopted"))).toBe(true);
  });

  it("managed → false", () => {
    expect(isAdoptedBinding(binding("managed"))).toBe(false);
  });

  it("null / undefined → false（查询失败按 managed 处理，Rust manifest 兜底）", () => {
    expect(isAdoptedBinding(null)).toBe(false);
    expect(isAdoptedBinding(undefined)).toBe(false);
  });

  it("形状不符（脏数据）→ false", () => {
    expect(isAdoptedBinding("adopted" as unknown as SiteBindingDto)).toBe(false);
    expect(isAdoptedBinding({} as SiteBindingDto)).toBe(false);
    expect(isAdoptedBinding(binding("ADOPTED"))).toBe(false);
  });

  it("shouldSkipOtherFrameworkClean 与 isAdoptedBinding 同判", () => {
    expect(shouldSkipOtherFrameworkClean(binding("adopted"))).toBe(true);
    expect(shouldSkipOtherFrameworkClean(binding("managed"))).toBe(false);
    expect(shouldSkipOtherFrameworkClean(null)).toBe(false);
  });
});

describe("parseWriteConflict（覆盖写冲突解析 · M5-B 残片引擎半）", () => {
  const conflict: WriteConflictDto = {
    rel: "index.html",
    oldBytes: 42,
    newBytes: 60,
    oldLines: 3,
    newLines: 5,
    added: 4,
    removed: 2,
    diffPreview: "-old\n+new\n",
    diffTruncated: false,
    backupRel: "index.html.orig",
  };
  const encoded = `${WRITE_CONFLICT_PREFIX}${JSON.stringify(conflict)}`;

  it("从 Error 实例解析完整冲突", () => {
    const parsed = parseWriteConflict(new Error(encoded));
    expect(parsed).not.toBeNull();
    expect(parsed!.rel).toBe("index.html");
    expect(parsed!.added).toBe(4);
    expect(parsed!.backupRel).toBe("index.html.orig");
  });

  it("从裸字符串解析", () => {
    expect(parseWriteConflict(encoded)!.rel).toBe("index.html");
  });

  it("前缀前有额外文字也能解析（错误链包裹）", () => {
    expect(parseWriteConflict(new Error(`发布失败: ${encoded}`))!.rel).toBe("index.html");
  });

  it("无冲突前缀 → null（普通错误不误判）", () => {
    expect(parseWriteConflict(new Error("WC_FOREIGN_DIR: 目录非空"))).toBeNull();
    expect(parseWriteConflict(new Error("network down"))).toBeNull();
    expect(parseWriteConflict(null)).toBeNull();
    expect(parseWriteConflict(undefined)).toBeNull();
  });

  it("残损 JSON → null（解析失败绝不当作无冲突）", () => {
    expect(parseWriteConflict(`${WRITE_CONFLICT_PREFIX}{bad json`)).toBeNull();
    // 缺必备字段 → null
    expect(parseWriteConflict(`${WRITE_CONFLICT_PREFIX}{"rel":"a.html"}`)).toBeNull();
  });

  it("可选字段缺失时兜底默认值", () => {
    const minimal = `${WRITE_CONFLICT_PREFIX}${JSON.stringify({
      rel: "a.html",
      added: 1,
      removed: 2,
      backupRel: "a.html.orig",
    })}`;
    const p = parseWriteConflict(minimal)!;
    expect(p.oldBytes).toBe(0);
    expect(p.diffTruncated).toBe(true); // 缺省按截断（保守）
    expect(p.diffPreview).toBe("");
  });

  it("formatWriteConflictMessage 含关键信息", () => {
    const msg = formatWriteConflictMessage(conflict);
    expect(msg).toContain("index.html");
    expect(msg).toContain("+4/-2");
    expect(msg).toContain("index.html.orig");
    expect(msg).toContain("没有覆盖");
  });
});

// ── 刀 2d：发布冲突确认契约（预检 → diff 弹窗 → 确认后覆盖写的错误语义）──

const mkConflict = (rel: string): WriteConflictDto => ({
  rel,
  oldBytes: 10,
  newBytes: 20,
  oldLines: 2,
  newLines: 4,
  added: 3,
  removed: 1,
  diffPreview: "-a\n+b",
  diffTruncated: false,
  backupRel: `${rel}.orig`,
});

describe("PublishConflictError / PublishCancelledError（刀 2d 错误契约）", () => {
  it("单文件冲突：人话沿用 formatWriteConflictMessage（含备份去向）", () => {
    const err = new PublishConflictError([mkConflict("index.html")]);
    expect(err.name).toBe("PublishConflictError");
    expect(err.message).toContain("index.html");
    expect(err.message).toContain("index.html.orig");
    expect(err.conflicts).toHaveLength(1);
  });

  it("多文件冲突：汇总条数与文件名", () => {
    const err = new PublishConflictError([mkConflict("index.html"), mkConflict("about.html")]);
    expect(err.message).toContain("2 个");
    expect(err.message).toContain("index.html");
    expect(err.message).toContain("about.html");
    expect(err.conflicts).toHaveLength(2);
  });

  it("isPublishConflictError：instanceof 与鸭子判定（跨实例/序列化往返）都认", () => {
    expect(isPublishConflictError(new PublishConflictError([mkConflict("a.html")]))).toBe(true);
    const duckErr = Object.assign(new Error("x"), {
      name: "PublishConflictError",
      conflicts: [mkConflict("a.html")],
    });
    expect(isPublishConflictError(duckErr)).toBe(true);
    // 只有名字没有 conflicts → 不认（绝不把别的错误当冲突放行确认流）
    expect(isPublishConflictError(new Error("PublishConflictError"))).toBe(false);
    expect(isPublishConflictError(null)).toBe(false);
  });

  it("取消是独立语义：不是故障，文案讲清未改动", () => {
    const err = new PublishCancelledError();
    expect(err.name).toBe("PublishCancelledError");
    expect(err.message).toContain("未改动");
    expect(isPublishCancelledError(err)).toBe(true);
    expect(isPublishCancelledError(new PublishConflictError([mkConflict("a.html")]))).toBe(false);
    expect(isPublishCancelledError(null)).toBe(false);
  });
});

describe("runWithConflictGuard（确认流编排 · 弹窗接线前的纯逻辑底座）", () => {
  const conflictErr = () => new PublishConflictError([mkConflict("index.html")]);

  it("无冲突：action 只跑一次且未确认态，ask 不触发", async () => {
    const action = vi.fn(async (_c: boolean) => "ok");
    const ask = vi.fn(async () => true);
    await expect(runWithConflictGuard(action, ask)).resolves.toBe("ok");
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it("冲突 + 用户批准 → 带 overwriteConfirmed=true 整段重放，返回重放结果", async () => {
    const action = vi
      .fn<(c: boolean) => Promise<string>>()
      .mockImplementationOnce(async () => {
        throw conflictErr();
      })
      .mockImplementationOnce(async (c: boolean) => (c ? "rewritten" : "again-blocked"));
    const ask = vi.fn(async (_list: WriteConflictDto[]) => true);
    await expect(runWithConflictGuard(action, ask)).resolves.toBe("rewritten");
    expect(action).toHaveBeenNthCalledWith(1, false);
    expect(action).toHaveBeenNthCalledWith(2, true);
    // ask 收到的是结构化冲突清单（弹窗数据源）
    expect(ask.mock.calls[0][0]).toHaveLength(1);
    expect(ask.mock.calls[0][0][0].rel).toBe("index.html");
  });

  it("冲突 + 用户拒绝 → PublishCancelledError，action 不再重放", async () => {
    const action = vi.fn(async () => {
      throw conflictErr();
    });
    const ask = vi.fn(async () => false);
    await expect(runWithConflictGuard(action, ask)).rejects.toBeInstanceOf(PublishCancelledError);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("非冲突错误原样上抛：不吞、不误弹确认", async () => {
    const boom = new Error("network down");
    const action = vi.fn(async () => {
      throw boom;
    });
    const ask = vi.fn(async () => true);
    await expect(runWithConflictGuard(action, ask)).rejects.toBe(boom);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("owner-change 归属锁冲突（三条链路共用出口）", () => {
  const ownerMessage =
    "输出目录归属已变化，本次没有清理、也没有写入任何文件。\n" +
    "上次：场景 s1 · vue 框架 · 由AI 复刻工作台生成（第 3 代）。\n" +
    "本次：场景 s1 · static-html 框架 · 由发布预览写入。";
  const ownerConflict: WriteConflictDto = {
    rel: ".webcraft-manifest.json",
    oldBytes: 0,
    newBytes: 0,
    oldLines: 1,
    newLines: 1,
    added: 0,
    removed: 0,
    diffPreview: ownerMessage,
    diffTruncated: false,
    backupRel: ".webcraft-manifest.json.orig",
    kind: "owner-change",
  };

  it("Rust wire 形状能解析出 kind，并按归属话术原样呈现（不伪装成行级 diff）", () => {
    const parsed = parseWriteConflict(
      new Error(`${WRITE_CONFLICT_PREFIX}${JSON.stringify(ownerConflict)}`),
    );
    expect(parsed?.kind).toBe("owner-change");
    expect(parsed?.rel).toBe(".webcraft-manifest.json");
    expect(formatWriteConflictMessage(parsed!)).toBe(ownerMessage);
    expect(formatWriteConflictMessage(parsed!)).not.toContain("不是本工具生成的同名文件");
  });

  it("普通同名他人文件不带 kind，仍走行级 diff 话术（向后兼容）", () => {
    const plain: WriteConflictDto = {
      ...ownerConflict,
      rel: "index.html",
      kind: undefined,
      diffPreview: "-old\n+new\n",
    };
    const parsed = parseWriteConflict(
      new Error(`${WRITE_CONFLICT_PREFIX}${JSON.stringify(plain)}`),
    );
    expect(parsed?.kind).toBeUndefined();
    expect(formatWriteConflictMessage(parsed!)).toContain("不是本工具生成的同名文件");
  });

  it("归属冲突走既有 diff 确认通道：确认后才带 overwriteConfirmed 重放", async () => {
    const err = new PublishConflictError([ownerConflict]);
    const action = vi
      .fn()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce("written-after-confirm");
    const ask = vi.fn(async (_list: WriteConflictDto[]) => true);
    await expect(runWithConflictGuard(action, ask)).resolves.toBe("written-after-confirm");
    expect(ask.mock.calls[0][0][0].kind).toBe("owner-change");
    expect(action).toHaveBeenNthCalledWith(1, false);
    expect(action).toHaveBeenNthCalledWith(2, true);
  });
});

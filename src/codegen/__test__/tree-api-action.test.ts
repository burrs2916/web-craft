import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

/**
 * 接口模式动作透传 + 重建契约（tree.ts 同族漂移清理）：
 * 此前 8 个有节点动作语义的树里只有 tree/tree-menu 正确，其余 API 模式
 * ① normalize 丢 href/action/target（动作静默失效）；
 * ② tree-icon/badge/rich、tree-table 只挂 root.__tree 从不重渲染（永远空态/初始态）。
 * 本组锁定：透传 + 重建入口两端一致。tree-draggable / tree-async API 模式为深度降级
 * （无拖拽/无懒加载交互），属独立专项，不在本契约内。
 */
const renderApi = (type: string, extra: Record<string, unknown> = {}): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type, name: "n",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      dataMode: "api",
      apiUrl: "/api/nodes",
      data: JSON.stringify([{ label: "A", href: "/a" }]),
      ...extra,
    },
  };
  return getCodegen(type)!(comp, sink as never);
};

describe("接口模式：动作透传与数据到达后重建（8 个可动作树）", () => {
  const PASSTHROUGH_TYPES = [
    "tree", "tree-menu", "tree-icon", "tree-badge", "tree-rich", "tree-search", "tree-multiple",
  ];

  test("① normalize 必须透传节点链接字段（linkType / href / target）", () => {
    for (const t of PASSTHROUGH_TYPES) {
      const html = renderApi(t);
      expect(html, `${t} API normalize 应透传 href`).toContain("raw.href != null");
      expect(html, `${t} API normalize 应透传 linkType`).toContain("raw.linkType != null");
      expect(html, `${t} API normalize 应透传 target`).toContain("raw.target != null");
    }
  });

  test("② tree-table 业务/动作字段随节点透传 + __renderAll 重建入口", () => {
    const html = renderApi("tree-table");
    // 新契约：归一建 node 后拷贝业务字段（href/linkType/target 不在 skip 名单 → 随节点透传）
    expect(html, "table 归一应拷贝业务字段（动作字段随节点透传）").toContain("node[kx] = raw[kx]");
    expect(html, "数据到达应触发重建").toContain("root.__renderAll");
  });

  test("③ tree-icon/badge/rich：__renderAll 重建 + 首渲染展开种子", () => {
    for (const t of ["tree-icon", "tree-badge", "tree-rich"]) {
      const html = renderApi(t);
      expect(html, `${t} 数据到达应触发重建`).toContain("root.__renderAll");
      expect(html, `${t} 首渲染应种子化展开集合`).toContain("seedExpand(TREE, 1, '')");
    }
  });

  test("④ tree-search / tree-multiple：API buildNode 产链接属性 + 点击独占 fire", () => {
    for (const t of ["tree-search", "tree-multiple"]) {
      const html = renderApi(t);
      expect(html, `${t} JS buildNode 应有链接折算（已收口到共享 resolveNodeLink2）`).toContain("function resolveNodeLink2(");
      expect(html, `${t} API 点击应先独占执行动作`).toContain("if (fire(lbl)) return;");
      expect(html, `${t} API buildNode 应烘 linkType 标识属性`).toContain('data-link-type="');
    }
  });

  test("⑤ tree + virtual:true（虚拟滚动下沉后由 tree 承载）：boot 轮询等数据后渲染（既有机制，防回归）", () => {
    const html = renderApi("tree", { virtual: true });
    expect(html, "virtual 应有等数据的 boot 机制").toContain("function boot()");
    expect(html, "boot 应读 root.__tree 渲染").toContain("TREE = root.__tree || []");
  });
});

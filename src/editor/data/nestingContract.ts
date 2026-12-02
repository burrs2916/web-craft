/**
 * 外部 Agent 可见的「这个组件能不能当父容器、子组件怎么建」——**唯一裁决源**
 * （2026-11-16 黑盒复检）。
 *
 * 为什么必须共享：编辑器早就支持 `parentId` 嵌套，但此前有三个互相不知情的口径：
 *   ① 注册表的 `capabilities.embeddable` 决定画布能否把组件拖进去（hitTestContainer）；
 *   ② 发布端只有消费 `ctx.childrenByParent` 的 codegen 才会把子件写进 HTML；
 *   ③ Agent API 的 `component_schema` 既不回 `capabilities` 也不回 `parentId` 用法。
 * 结果是 `component_add {parentId}` 回 `ok:true`，子件却只在编辑区叠加、预览/发布
 * 产物里一个都没有 —— 黑盒里的「假联动」。card 正是这三处同时失语的那一件。
 *
 * 单一真源：`embeddable` 为真 ⟺ 该类型的 codegen 消费 childrenByParent（当前
 * container / grid / columns / tabs / form-container / auth-guard / card 七类）。
 * 不另造第二套白名单；新增容器类型时只要把注册表 embeddable 打开并让 codegen
 * 读 childrenByParent，静态契约与运行期回包自动同口径。
 *
 * 纯函数 leaf：零 React / 零 store / 零编辑器运行时依赖；`codegen` / `canvasops`
 * 反向 import `editor/data/` 是既有口径（同 `cardLink.ts` / `navigationContract.ts`）。
 */

/** 只取裁决所需的最小形状，避免把整个 ComponentDefinition 拖进各消费点。 */
export interface NestCapableDef {
  type?: string;
  capabilities?: { embeddable?: boolean } | null;
}

export interface NestingCreateExample {
  action: "component_add";
  args: {
    type: string;
    parentId: string;
    transform: { x: number; y: number; width: number; height: number };
    config: Record<string, unknown>;
  };
}

export interface NestingFacet {
  /** 能否作为父组件：与注册表 capabilities.embeddable、发布端 codegen 同真假。 */
  canNestChildren: boolean;
  /** 关系键：子件写 parentId，父件 children[] 只决定同胞顺序，引擎用 childrenByParent 归类。 */
  relation: {
    childKey: "parentId";
    parentListKey: "children";
    engineLookup: "childrenByParent";
    /** 子件 transform 的坐标基准 */
    coordinateBase: "父组件内容盒左上角";
  };
  /** 可直接照抄的建子件调用（parentId 换成组件真 id）。 */
  createExample: NestingCreateExample;
  note: string;
}

const CREATE_EXAMPLE: NestingCreateExample = {
  action: "component_add",
  args: {
    type: "link-button",
    parentId: "<父组件 id>",
    transform: { x: 16, y: 280, width: 168, height: 44 },
    config: {
      text: "在商店下载",
      link: "https://apps.microsoft.com/detail/9NN9316C8F8K",
      linkType: "url",
      linkTarget: "_blank",
    },
  },
};

const RELATION: NestingFacet["relation"] = {
  childKey: "parentId",
  parentListKey: "children",
  engineLookup: "childrenByParent",
  coordinateBase: "父组件内容盒左上角",
};

const CONTAINER_NOTE =
  "子件经 component_add 的 parentId 挂到本组件；transform 的 x/y 相对父组件内容盒左上角，" +
  "编辑区（EditorCanvasComponent 递归）与发布端（codegen 由 childrenByParent 递归）都会渲染。" +
  "整卡同时设了 link 时，发布端改用空覆盖层 <a> 承接整卡点击，子件压在其上，避免非法的 <a> 套 <a>。" +
  "父组件 children[] 只用于排同胞顺序，不必手填。";

const NON_CONTAINER_NOTE =
  "该类型不渲染子件：给 component_add 传 parentId 只会让子件在编辑区叠加，" +
  "预览/发布产物里不会出现（闸门会回一条警告）。要嵌套请改用 embeddable=true 的容器类型" +
  "（component_catalog 的 nestable / component_schema 的 nesting.canNestChildren 可筛）。" +
  "component_update 明确拒收 parentId，目前没有重挂父级的动作：只能删了重建或在图层面板手工拖。";

/**
 * 从注册表定义裁决嵌套 facet。
 * 注意：非容器也返回 createExample —— 它是「正确做法的样例」，不是「本组件可用」的承诺；
 * 是否可用一律以 canNestChildren 为准，避免 AI 把样例误读成能力声明。
 */
export function nestingOf(def: NestCapableDef | null | undefined): NestingFacet {
  return {
    canNestChildren: def?.capabilities?.embeddable === true,
    relation: { ...RELATION },
    createExample: {
      action: CREATE_EXAMPLE.action,
      args: {
        ...CREATE_EXAMPLE.args,
        transform: { ...CREATE_EXAMPLE.args.transform },
        config: { ...CREATE_EXAMPLE.args.config },
      },
    },
    note: def?.capabilities?.embeddable === true ? CONTAINER_NOTE : NON_CONTAINER_NOTE,
  };
}

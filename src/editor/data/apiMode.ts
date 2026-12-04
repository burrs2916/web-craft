/**
 * 「本组件是否真的走接口取数」的唯一口径（编辑区 + 发布端同源）。
 *
 * ── 为什么 `dataMode === "api"` 不等于走接口 ──
 * 面板把数据模式切成「接口」只是**意图**，真正的取数入口有三个：
 *   1. `apiUrl`（完整或相对地址）
 *   2. `apiPath`（相对路径，与站点 baseUrl 拼接）
 *   3. `dataSourceId`（绑定全局数据源 —— 地址与静态数据都来自那个数据源）
 * 三者全空时，"接口模式"其实是个空壳：没有地址可请求，面板配置的数据（staticData /
 * tableData / 旧版 headers+rows）才是真实内容。
 *
 * 早期两端各判各的，而且判法相反，直接产出用户可见的分裂：
 *   - 发布端 `codegen/components/table/index.ts` 判 `dataMode === "api" && (apiUrl || apiPath)`
 *     → 无地址时按**静态**渲染，表格照常显示面板数据；
 *   - 编辑区 `TableRenderer` 只判 `dataMode === "api"`
 *     → 无地址时按**接口**渲染，`resolveTableData` 走 API 分支丢掉静态数据，
 *       并且 `apiError = "未配置 API 地址"` 被渲染成一条红字压在表格上。
 * 结果就是「预览里表格好端端有数据，编辑器里却盖着一行『未配置 API 地址』」。
 *
 * 本文件把判定收成一份；编辑区渲染器、发布端 codegen 一律调它，禁止再各自抄字面量。
 */

import i18n from "../../core/i18n";
import { resolveEffectiveDataConfig, type EffectiveSourceShape } from "../../shared/resolveDataConfig";
import { dataSourceIdOf } from "../../shared/dataSourceId";

/** 取非空的字符串形式（历史配置里可能残留数字/布尔/对象） */
function str(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

/**
 * 是否真的走接口取数。
 *
 * 判据：`dataMode === "api"`（意图）**并且** `apiUrl / apiPath` 至少一个有值（可执行）。
 * 空串与纯空白一律视为"没配"（面板清空后写回的是 `""`，不能当有效地址）。
 *
 * 第二个参数 `boundSource` 是**全局数据源绑定通道**：组件带 `dataSourceId` 时，
 * 取数配置整体由 `resolveEffectiveDataConfig` 覆盖（源没写的字段取默认值，不回退组件配置）。
 * 传了它就先覆盖再判 —— 绑定一个 api 型数据源，等价于把服务端地址写进了组件。
 *
 * 为什么判据要能"带上源"：此前 table 两端都漏了这一层（发布端根本没调覆盖解析，
 * 编辑区 `TableRenderer` 的 `isApi` 用的又是未覆盖的 `config`），结果是绑定全局 api 源时
 * 两端都按静态渲染，用户在属性栏选了数据源、组件却纹丝不动 —— 正是"属性栏要与画布联动"
 * 该诉求对应的高频错误场景。
 */
export function isApiActive(c: unknown, boundSource?: EffectiveSourceShape | null): boolean {
  const o = effectiveObject(c, boundSource);
  if (o == null) return false;
  if (o.dataMode !== "api") return false;
  return Boolean(str(o.apiUrl) || str(o.apiPath));
}

/** 覆盖解析后的配置对象（无源、或配置不可读时返回 null） */
function effectiveObject(c: unknown, boundSource?: EffectiveSourceShape | null): Record<string, unknown> | null {
  if (c == null || typeof c !== "object" || Array.isArray(c)) return null;
  const cur = c as Record<string, unknown>;
  if (!boundSource) return cur;
  return resolveEffectiveDataConfig(cur, boundSource) as Record<string, unknown>;
}

/**
 * 「本组件是否走接口取数」的**宽松档**：在 `isApiActive` 的基础上，额外认
 * **`dataSourceId` 非空**这一条 —— 即 `dataMode==="api" && (dsId || apiUrl || apiPath)`。
 *
 * ── 这个"多出来的 dsId"是什么 ──
 * 组件配置了数据源 id、但那个源（或组件本身）没给 `apiUrl/apiPath`：
 * - **严格档 `isApiActive`** → 判"不走接口"，按静态渲染；
 * - **宽松档** → 判"走接口"，于是走 `useApiDataFetch` 的 api 分支（取不到就空态/重定向）。
 *
 * 项目里两套都是活的，且各自**编辑区与发布端自洽**：
 * - 严格档：绑定型 5 个（`metric / progress / form-slider / form-date / form-time`）走
 *   `useBoundDataConfig → bound.isApi`；
 * - 宽松档：`image / audio / video / iframe / form-select / form-label / cascader`。
 *
 * ⚠️ **已知分歧（如实记账，改动属另批）**：在「api 型但地址为空」这条边界上，
 * `describeDataMode` 给的是严格档口径（warn「组件当前按静态数据渲染」），
 * 而宽松档组件实际会走接口分支渲染空态。二者不是同一个答案，改之前先想清楚
 * 要对齐哪一档 —— 强行统一会改变既有页面的渲染结果。
 *
 * 这里只做一件事：把这套判据收成一份，别再让 7 个渲染器 + cascader codegen
 * 各抄一遍字面量（抄过一次就分叉过，见下方 cascader 注释）。
 */
export function isApiActiveWithDsId(c: unknown, boundSource?: EffectiveSourceShape | null): boolean {
  if (isApiActive(c, boundSource)) return true;
  const o = effectiveObject(c, boundSource);
  if (o == null) return false;
  if (o.dataMode !== "api") return false;
  // ⚠️ 口径是**混合**的，照抄时别"顺手统一"：原写法 `dsId` 取自**裸 config**、
  // `apiUrl/apiPath` 取自**覆盖后**的配置。二者不混的场合（源把 dataMode/apiUrl 接管了、
  // 却没接管 dataSourceId）行为会变，所以这里保持混合。
  return dataSourceIdOf(c) !== "";
}

/* ──────────────────────────────────────────────
 * 数据模式「可达性」描述 —— 用户选了动态就必须看得见
 * ────────────────────────────────────────────── */

/**
 * 数据源状态提示（纯函数，供属性栏 `diagnose` 与画布提示条共用）。
 *
 * 背景：面板把数据模式切成「接口读取」只是**意图**，用户此刻最需要知道的是
 * 「我现在的数据到底从哪来、够不够得着」。此前两边都沉默：
 *   - 地址没填 → 组件静默按静态渲染（用户以为接口生效了）；
 *   - 地址填了 → 组件才真的发请求，失败才报错（改错的代价被推迟到运行时）。
 * 这里把「意图」翻译成一句人话，属性栏（diagnose 条）与画布（提示条）读同一份，
 * 免得两处文案各写一遍又漂移。
 *
 * 返回 `null` 表示"无需提示"（静态模式一切正常）—— 不要为了显眼而给正常态乱加红字，
 * 提示只在**会误导**的时候出现。
 *
 * 同样支持 `boundSource`：绑定了数据源时该数据源**决定**取数方式（覆盖语义见 `resolveEffectiveDataConfig`），
 * 所以可达性要按覆盖后的结果判断，否则会提示"接口模式已启用"而实际请求的是一个空壳源。
 */
export function describeDataMode(
  c: unknown,
  boundSource?: EffectiveSourceShape | null,
): { level: "ok" | "warn" | "error" | "info"; text: string; detail?: string } | null {
  const base = effectiveObject(c, boundSource);
  if (base == null) return null;

  // 绑定全局数据源：本组件自带配置整体让位（覆盖后 dataMode 由源决定），可达性按源来判。
  // 不能一刀切给 ok —— 选了个 api 型却没填地址的源，组件实际还在按静态渲染，
  // 提示"一切正常"就是骗人，跟没绑定时"接口模式已启用但地址未配置"该给一样的 warn。
  if (boundSource) {
    const mode = base.dataMode;
    const url = str(base.apiUrl);
    const path = str(base.apiPath);
    if (mode === "api" && (url || path)) {
      return {
        level: "ok",
        text: i18n.t("editor:apiMode.text_1"),
        detail: i18n.t(`editor:apiMode.t_2`, { p0: url || path }),
      };
    }
    if (mode === "api") {
      return {
        level: "warn",
        text: i18n.t("editor:apiMode.text_3"),
        detail: i18n.t("editor:apiMode.detail_4"),
      };
    }
    return {
      level: "ok",
      text: i18n.t("editor:apiMode.text_5"),
      detail: i18n.t("editor:apiMode.detail_6"),
    };
  }

  const o = c as Record<string, unknown>;

  // 仅配置里写了 dataSourceId、但调用方没能解析到那个源（源被删了/未随场景保存）
  if (str(o.dataSourceId)) {
    return {
      level: "ok",
      text: i18n.t("editor:apiMode.text_7"),
      detail: i18n.t("editor:apiMode.detail_8"),
    };
  }

  const mode = o.dataMode;
  if (mode !== "api") return null; // 静态模式：没有可达性问题，不打扰

  const url = str(o.apiUrl);
  const path = str(o.apiPath);
  if (url || path) {
    return {
      level: "ok",
      text: i18n.t("editor:apiMode.text_9"),
      detail: i18n.t(`editor:apiMode.t_10`, { p0: url || path }),
    };
  }
  // 关键缺口：选了接口却没给地址 —— 旧行为是组件静默按静态渲染，用户以为接口生效
  return {
    level: "warn",
    text: i18n.t("editor:apiMode.text_11"),
    detail: i18n.t("editor:apiMode.detail_12"),
  };
}

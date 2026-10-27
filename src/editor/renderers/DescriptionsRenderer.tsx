import { useMemo } from "react";
import Box from "@mui/material/Box";
import type { ComponentRendererProps } from "../../types/editor";
import { useApiDataFetch } from "../hooks/useApiDataFetch";
import { useBoundDataConfig } from "../hooks/useBoundData";
import { padDescriptionItems, resolveDescriptionItems, type DescriptionItem } from "../data/tableData";
import { resolveDescriptionsStyle } from "../data/tableStyle";
import { readAuthEnabled } from "../data/authMode";

/**
 * 描述列表（descriptions）编辑区渲染器 —— 与发布端 `codegen/components/descriptions.ts` 结构同构。
 *
 * 修掉的既有缺陷：
 * 1. **水平布局的网格模板两端不一致（真实可见的排版差异）**：
 *    编辑区写 `repeat(N, 100/N%)`（N 条轨道，于是 1 条记录占满一行），
 *    发布端写 `repeat(N, 1fr 2fr)`（2N 条轨道，于是 N 条记录挤在一行）——
 *    同一份配置"画布上一列一条、发布后一行多条"。现两端统一为
 *    `repeat(N, minmax(0,1fr) minmax(0,2fr))`（可用"标签列宽度"改成固定像素）。
 * 2. **未透传 dataSourceId**：编辑区不消费全局数据源绑定，发布端消费 → 画布无数据。
 * 3. 数据解析（parseItems/toDescItems/默认项）与样式字面量全部收口到 data 层，两端不再各写一份。
 * 4. 新增：标签列宽度 / 标签与值各自对齐 / 隔行变色 / 标题配色字号 / 标签字重。
 */
export function DescriptionsRenderer({ config }: ComponentRendererProps) {
  // 与发布端同一判据（useBoundDataConfig，含全局数据源覆盖解析）。
  const { isApi } = useBoundDataConfig(config);

  const { data: fetched } = useApiDataFetch<unknown>({
    dataMode: isApi ? "api" : "static",
    staticData: config.staticData != null && config.staticData !== "" ? config.staticData : undefined,
    apiPath: (config.apiPath as string) || "",
    apiUrl: (config.apiUrl as string) || "",
    apiMethod: ((config.apiMethod as string) || "GET") as "GET" | "POST",
    apiBody: config.apiBody,
    apiHeaders: config.apiHeaders,
    apiInterval: (config.apiInterval as number) ?? 0,
    apiDataPath: (config.apiDataPath as string) || "",
    authEnabled: readAuthEnabled(config.authEnabled),
    dataSourceId: (config.dataSourceId as string) || "",
  });

  const items = useMemo(() => resolveDescriptionItems({ config, fetched }), [config, fetched]);
  const s = resolveDescriptionsStyle(config);
  const title = String(config.title ?? "");

  const cellBorder = s.borderEnabled ? `1px solid ${s.borderColor}` : "none";
  const cellPad = `${s.padY}px ${s.padX}px`;

  const header = title ? (
    <Box
      component="div"
      sx={{
        fontSize: `${s.titleFontSize}px`,
        fontWeight: 600,
        color: s.titleColor,
        marginBottom: `${s.titleGap}px`,
        // 标题水平内缩跟随单元格左右内边距（padX）：与首格内容对齐；padX=0 时标题贴边（修 B 拖框内容流边距）
        padding: `0 ${s.padX}px`,
      }}
    >
      {title}
    </Box>
  ) : null;

  // 空态：默认 emptyText = "" → 不渲染（老行为）。
  // 只在**确实是空**且配了提示文案时才出，避免和「默认值填充」打架。
  if (items.length === 0 && s.emptyText) {
    return (
      <Box sx={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", overflow: "auto" }}>
        {header}
        <Box
          sx={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: s.emptyColor,
            backgroundColor: s.emptyBg,
            fontSize: `${s.fontSize}px`,
            padding: "16px",
            textAlign: "center",
          }}
        >
          {s.emptyText}
        </Box>
      </Box>
    );
  }

  // 标签文本（可加后缀，如「名称：」）
  const labelText = (label: string) => `${label}${s.labelSuffix}`;
  // 「只显示标签 / 只显示值」：决定某条数据要渲染哪些格子
  const wantLabel = s.show !== "value";
  const wantValue = s.show !== "label";

  if (s.layout === "vertical") {
    return (
      <Box sx={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", overflow: "auto" }}>
        {header}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: `${s.gap}px`, flex: 1, minHeight: 0, alignContent: s.vAlign }}>
          {items.map((item, i) => (
            <Box
              key={i}
              sx={{
                flex: `0 0 calc(${100 / s.columns}% - ${(s.gap * (s.columns - 1)) / s.columns}px)`,
                minWidth: 0,
              }}
            >
              {wantLabel && (
                <Box
                  sx={{
                    padding: cellPad,
                    // 逐条配色（可选）：空串回落全局，老行为不变
                    backgroundColor: item.bg || s.labelBg,
                    color: item.labelColor || s.labelColor,
                    fontSize: `${s.fontSize}px`,
                    fontWeight: s.labelFontWeight,
                    textAlign: s.labelAlign,
                    border: s.borderEnabled ? `1px solid ${s.borderColor}` : "none",
                    borderRadius: `${s.radius}px ${s.radius}px 0 0`,
                  }}
                >
                  {labelText(item.label)}
                </Box>
              )}
              {wantValue && (
                <Box
                  sx={{
                    padding: cellPad,
                    // 逐条配色（可选）：整条 bg 优先，其次逐条值色，最后全局
                    color: item.color || s.valueColor,
                    backgroundColor: item.bg && !wantLabel ? item.bg : "transparent",
                    fontSize: `${s.fontSize}px`,
                    textAlign: s.valueAlign,
                    border: s.borderEnabled ? `1px solid ${s.borderColor}` : "none",
                    // 只显示值时（没有标签格）保留上边圆角；否则与标签格贴合
                    borderTop: wantLabel ? "none" : s.borderEnabled ? `1px solid ${s.borderColor}` : "none",
                    borderRadius: wantLabel
                      ? `0 0 ${s.radius}px ${s.radius}px`
                      : `${s.radius}px`,
                    // 值可换行（valueWrap）：关 = nowrap + 省略号（老行为）
                    ...(s.valueWrap
                      ? { whiteSpace: "pre-wrap" as const, wordBreak: "break-word" as const }
                      : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }),
                  }}
                >
                  {item.value || "—"}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      </Box>
    );
  }

  // ── 水平布局：每条数据展开成「标签格 + 值格」两格 ──
  //
  // ⚠️ 这里必须**先展开成格子**再渲染（2026-10-06 修的既有错位 bug）：
  // 原来直接 `padded.map((item, i) => i % 2 === 0 ? 标签 : 值)`，
  // 可 `padded` 是**每条一个对象**的数组 —— 于是第 2 格显示的是**第 2 条数据的值**，
  // 标签被顶掉：`产品名称 | 文超 | "" | —`（正确应是 `产品名称 | WebCraft | 作者 | 文超`）。
  //
  // 网格是 `repeat(N, 标签列 值列)` = N 组 × 2 轨 → N 条数据正好铺满。
  const padded = padDescriptionItems(items, s.columns);
  // 「只显示标签 / 只显示值」→ 轨道数随之变化，否则只填一半会错位
  const tracksPerItem = (wantLabel ? 1 : 0) + (wantValue ? 1 : 0);
  const labelTrack = s.labelWidth > 0 ? `${s.labelWidth}px` : "minmax(0,1fr)";
  const valueTrack = "minmax(0,2fr)";
  const gridTemplateColumns =
    tracksPerItem === 2
      ? `repeat(${s.columns}, ${labelTrack} ${valueTrack})`
      : tracksPerItem === 1
        // 只剩一列：固定宽度那条轨道单独铺满（否则 minmax(0,1fr) 会让内容挤在 1/3 宽）
        ? `repeat(${s.columns}, ${s.show === "label" ? labelTrack : valueTrack})`
        : labelTrack;

  // 展开：每条 → [标签格?, 值格?]（按 show 开关取舍），末尾补位条目产出空格子
  const cells: Array<{ text: string; isLabel: boolean; rowIndex: number; item: DescriptionItem }> = [];
  padded.forEach((item, i) => {
    const rowIndex = Math.floor(i / s.columns);
    if (wantLabel) cells.push({ text: labelText(item.label), isLabel: true, rowIndex, item });
    if (wantValue) cells.push({ text: item.value || "—", isLabel: false, rowIndex, item });
  });

  return (
    <Box sx={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", overflow: "auto" }}>
      {header}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns,
          // 「间距」在水平布局也生效（垂直布局已在 flexWrap 用 gap；默认 0 → 零回归）
          gap: `${s.gap}px`,
          border: s.borderEnabled ? `1px solid ${s.borderColor}` : "none",
          borderRadius: `${s.radius}px`,
          // 填满外层剩余高度，去除「内容到边框一大截空白」；内容超高时自身滚动
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          // 垂直对齐（vAlign）：默认 flex-start 贴顶，可选 center/flex-end，
          // 修复 #32 给网格加 flex:1 后 align-content 默认 stretch 把少量行拉伸填满整框
          alignContent: s.vAlign,
        }}
      >
        {cells.map((cell, i) => {
          const striped = s.striped && cell.rowIndex % 2 === 1;
          return (
            <Box
              key={i}
              sx={{
                padding: cellPad,
                fontSize: `${s.fontSize}px`,
                // 逐条配色优先于全局；都没配时走原全局/斑马纹逻辑（老行为不变）
                backgroundColor: cell.item.bg
                  ? cell.item.bg
                  : cell.isLabel ? s.labelBg : striped ? "rgba(255,255,255,0.03)" : "transparent",
                color: cell.isLabel
                  ? (cell.item.labelColor || s.labelColor)
                  : (cell.item.color || s.valueColor),
                fontWeight: cell.isLabel ? s.labelFontWeight : 400,
                textAlign: cell.isLabel ? s.labelAlign : s.valueAlign,
                borderBottom: cellBorder,
                // 轨道数随 show 变化 → 右边框判据也跟着变（否则只显示一列时右边框全加）
                borderRight:
                  i % (s.columns * tracksPerItem) < s.columns * tracksPerItem - 1 ? cellBorder : "none",
                // 值可换行（valueWrap）：关 = nowrap + 省略号（老行为）
                ...(s.valueWrap && !cell.isLabel
                  ? { whiteSpace: "pre-wrap" as const, wordBreak: "break-word" as const }
                  : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }),
              }}
            >
              {cell.text}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

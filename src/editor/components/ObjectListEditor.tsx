/**
 * ObjectListEditor — 通用对象数组可视化编辑器
 *
 * 用于 ConfigField.type === "list-editor"，**替代 JSON 文本编辑**。
 * 支持增删、折叠展开、逐字段编辑（text/textarea/number/select/toggle/color/icon-picker/date）。
 *
 * 为什么是「替代 JSON」而不是「JSON 的补充」：目标客户是海外普通用户，
 * 让用户手写 `[{"date":"2026-12-25","label":"Christmas"}]` 等于把功能藏起来。
 * 所以字段类型一旦是 list-editor，schema 里就**不再声明**同名 textarea。
 *
 * 历史配置兼容走两个钩子（`itemNormalize` / `itemSerialize`）：
 * 面板读到的是规范化后的对象数组，写回时再序列化成该组件消费端认的形态
 * （字符串 / 数组 / 对象映射都可以），避免「面板读不出来 → 显示空列表 → 一存就覆盖老数据」。
 */
import i18n from "../../core/i18n";
import { useState, useCallback } from "react";
import {
  Autocomplete,
  Box,
  Button,
  IconButton,
  TextField,
  Select,
  MenuItem,
  FormControl,
  FormControlLabel,
  Switch,
  Typography,
  Collapse,
  Paper,
  Stack,
  InputLabel,
} from "@mui/material";
/* ⚠️ 深路径 import 刻意为之：barrel 具名 import（from "@mui/icons-material"）会执行
   整个 icons barrel —— node 测试环境要解析 7000+ 模块（实测 90s+），
   panel-field-render 的 beforeAll 直接 10s 超时。新增图标一律走深路径。 */
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ArrowUpIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownIcon from "@mui/icons-material/ArrowDownward";
import { IconTriggerRow } from "./IconTriggerRow";
import { resolveSelectValue, selectDisplayValue } from "../data/fieldSelect";
import { apiDataSourceOptions } from "../data/endpointRef";
import { resolveIcon } from "../plugins";
import { useEditorStore } from "../../store/editorStore";
import type { ConfigField } from "../../types/editor";

interface ObjectListEditorProps {
  value: unknown;
  onChange: (value: unknown) => void;
  field: ConfigField;
  /**
   * 组件 config（可选）：供条目字段的 `suggestionsOf` / `onPickSuggestion` 现算候选与回填。
   * 未传（历史调用方 / TreeListEditor 复用路径）→ 候选增强整体不生效，行为与原 text 一致。
   */
  config?: Record<string, unknown>;
}

export function ObjectListEditor({ value, onChange, field, config }: ObjectListEditorProps) {
  const items = readItems(value, field);
  const itemFields = field.itemFields ?? [];
  const maxItems = field.maxItems ?? 0;
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  // 写回：优先走组件自己的序列化口径（决定存字符串还是数组），缺省直接给数组
  const emit = useCallback((next: Record<string, unknown>[]) => {
    onChange(field.itemSerialize ? field.itemSerialize(next) : next);
  }, [onChange, field.itemSerialize]);

  const updateItem = useCallback((index: number, key: string, val: unknown) => {
    const next = items.map((item, i) =>
      i === index ? { ...item, [key]: val } : item
    );
    emit(next);
  }, [items, emit]);

  // 条目级多键补丁（点选候选联动回填用）：一次合并多个键，单次 emit（不打翻用户其它配置）
  const updateItemPatch = useCallback((index: number, patch: Partial<Record<string, unknown>>) => {
    if (!patch || Object.keys(patch).length === 0) return;
    const next = items.map((item, i) =>
      i === index ? { ...item, ...patch } : item
    );
    emit(next);
  }, [items, emit]);

  const addItem = useCallback(() => {
    const newItem: Record<string, unknown> = {};
    itemFields.forEach((f) => {
      newItem[f.key] = f.defaultValue ?? _typeDefault(f);
    });
    // Generate a unique id if the schema has an "id" field
    if (itemFields.some((f) => f.key === "id") && !newItem.id) {
      newItem.id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    }
    emit([...items, newItem]);
    setExpandedIdx(items.length);
  }, [items, itemFields, emit]);

  const deleteItem = useCallback((index: number) => {
    emit(items.filter((_, i) => i !== index));
    setExpandedIdx(null);
  }, [items, emit]);

  const moveItem = useCallback((index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    emit(next);
    setExpandedIdx(target);
  }, [items, emit]);

  const labelKey = field.itemLabelKey ?? itemFields[0]?.key ?? "key";
  const summaryKeys = (field.itemSummaryKeys ?? []).filter((k) => k !== labelKey).slice(0, 3);
  const canAdd = maxItems === 0 || items.length < maxItems;
  // 按 group 把子字段分组渲染（面板只有 200 多 px 宽，10 个字段平铺要滚很久）
  const groups = groupItemFields(itemFields);

  return (
    <Box sx={{ width: "100%" }}>
      <Stack spacing={1}>
        {/* 区块标题：field.label —— 之前漏了，导致同一组里两个 list-editor 只剩
            「添加标记」「自定义一格」两个按钮，用户看不出哪个是哪个。
            判据：标题与「添加」按钮的文案必然不同（同为 label 时下面才不重复渲染），
            所以用 label !== addItemLabel 判无意义时跳过，避免出现两行一样的字。 */}
        {field.label && field.label !== (field.addItemLabel ?? i18n.t("editor:ObjectListEditor.s_1")) && (
          <Typography
            variant="caption"
            sx={{ fontSize: 10, fontWeight: 600, color: "text.secondary", letterSpacing: 0.2 }}
          >
            {field.label}
          </Typography>
        )}
        {items.map((item, idx) => {
          const expanded = expandedIdx === idx;
          const summary = buildSummary(item, labelKey, summaryKeys, itemFields, idx);
          return (
            <Paper key={idx} variant="outlined" sx={{ overflow: "hidden" }}>
              {/* Row header */}
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.5,
                  pr: 0.5,
                  pl: 0.5,
                  minHeight: 36,
                  cursor: "pointer",
                  "&:hover": { bgcolor: "action.hover" },
                }}
                onClick={() => setExpandedIdx(expanded ? null : idx)}
              >
                <IconButton size="small" sx={{ p: 0.25 }}>
                  {expanded ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                </IconButton>
                {(() => {
                  const iconField = itemFields.find((f) => f.type === "icon-picker" && f.key === "icon");
                  if (!iconField) return null;
                  const iconVal = String(item[iconField.key] ?? "");
                  if (!iconVal) return null;
                  return <Box sx={{ display: "inline-flex", flexShrink: 0, mr: 0.5 }}>{resolveIcon(iconVal, undefined, 14)}</Box>;
                })()}
                <Typography
                  variant="body2"
                  sx={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 }}
                >
                  {summary || <span style={{ opacity: 0.5 }}>{i18n.t("editor:ObjectListEditor.s_2")}</span>}
                </Typography>
                <IconButton
                  size="small"
                  sx={{ p: 0.25 }}
                  disabled={idx === 0}
                  onClick={(e) => { e.stopPropagation(); moveItem(idx, -1); }}
                >
                  <ArrowUpIcon fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  sx={{ p: 0.25 }}
                  disabled={idx === items.length - 1}
                  onClick={(e) => { e.stopPropagation(); moveItem(idx, 1); }}
                >
                  <ArrowDownIcon fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  sx={{ p: 0.25, color: "error.main" }}
                  onClick={(e) => { e.stopPropagation(); deleteItem(idx); }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Box>
              {/* Expanded fields */}
              <Collapse in={expanded}>
                <Box sx={{ p: 1, pt: 0.5, borderTop: "1px solid", borderColor: "divider" }}>
                  <Stack spacing={1}>
                    {groups.map((g, gi) => (
                      // ⚠️ key 不能用 `g.name ?? "__default"`：
                      // `groupItemFields` 对「无 group」的字段产出 `name: ""`（空串），
                      // 而 `??` 只兜 null/undefined，**空串不会被兜底** → 整条记录里
                      // 多个无名分组拿到同一个 `key=""`，React 报
                      // 「Encountered two children with the same key, ""」。
                      // 真实触发：日历 cellOverrides 的 10 个字段里 9 个没有 group。
                      // 用下标做兜底 key：有名字的仍按名字（可读、稳定），无名分组按下标（唯一）。
                      <Box key={g.name || `__g${gi}`} sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
                        {g.name && (
                          <Typography sx={{ fontSize: 9, color: "text.disabled", letterSpacing: 0.4 }}>
                            {g.name}
                          </Typography>
                        )}
                        <Box
                          sx={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                            gap: 0.75,
                          }}
                        >
                          {g.fields.map((f) => (
                            <ItemFieldControl
                              key={f.key}
                              f={f}
                              val={item[f.key]}
                              item={item}
                              config={config}
                              onChange={(v) => updateItem(idx, f.key, v)}
                              onItemPatch={(patch) => updateItemPatch(idx, patch)}
                            />
                          ))}
                        </Box>
                      </Box>
                    ))}
                  </Stack>
                </Box>
              </Collapse>
            </Paper>
          );
        })}

        {items.length === 0 && (
          <Typography variant="body2" sx={{ color: "text.disabled", fontStyle: "italic", fontSize: 12, py: 1 }}>
            {i18n.t(`editor:ObjectListEditor.t_6`)}
          </Typography>
        )}

        {canAdd && (
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={addItem}
            variant="outlined"
            sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 12 }}
          >
            {field.addItemLabel ?? i18n.t("editor:ObjectListEditor.s_3")}
          </Button>
        )}
      </Stack>
    </Box>
  );
}

/** 单个子字段控件（从原内联 JSX 抽出来：分组网格化后每格要能独立收缩） */
/**
 * 单个字段的渲染控件 —— **供TreeListEditor 复用**。
 *
 * 导出原因：树编辑器的「节点字段」与列表编辑器的「条目字段」是同一套控件
 * （text/textarea/number/select/toggle/color/icon-picker/date + 逐条 hidden 判据）。
 * 不导出会迫使树编辑器再写一份 8 种字段的实现 —— 那是必然的漂移源。
 */
export function ItemFieldControl({
  f,
  val,
  item,
  config,
  onChange,
  onItemPatch,
  hideLabel,
}: {
  f: ConfigField;
  val: unknown;
  item: Record<string, unknown>;
  /**
   * 组件 config（可选）：配合 `f.suggestionsOf` 现算候选。
   * 未传 → text 字段回落原 TextField，零回归（TreeListEditor 复用路径不受影响）。
   */
  config?: Record<string, unknown>;
  onChange: (v: unknown) => void;
  /**
   * 条目级多键补丁（可选）：点选候选时由 `f.onPickSuggestion` 产出补丁（如自动带出 type/align）。
   * 未传 → 点选候选仅回填当前字段，不带出其它键。
   */
  onItemPatch?: (patch: Partial<Record<string, unknown>>) => void;
  /**
   * 不渲染控件自带的 label（悬浮标题）。
   * 用途：TreeListEditor 展开区用「左标签行」（FormLabel + 控件同行）呈现字段名，
   * 悬浮标题在窄容器里 notch 缺口横穿整个上边框，视觉割裂 —— 树编辑器全部字段走 hideLabel。
   * ObjectListEditor 不传（默认 undefined），条目网格保持原形态，零行为变化。
   */
  hideLabel?: boolean;
}) {
  // optionsSource=apiDataSources：本站「接口定义」作为选项真源（不手抄，随定义增删自动刷新）
  const apiDataSources = useEditorStore((s) => s.dataSources);

  // 子字段级显隐：把「当前这条记录」当 config 传给 hidden —— 用途是
  // 「控件类型 = 下拉/多选时才要填候选值」这类**逐条不同**的条件。
  // （顶层字段的 hidden 收的是组件 config，语义不同，别混用。）
  if (f.hidden?.(item)) return null;

  // 复合列表编辑器（2026-10-26）：树编辑器的节点字段需要编辑**数组值**（如 tree-rich
  // 节点的 descs 描述项）——直接复用本文件的 ObjectListEditor，条目结构由 f.itemFields 定义。
  // onChange 单参天然对齐（ObjectListEditor emit → onChange(序列化值)）；config 兜底传
  // 当前条目（itemFields 的 hidden 判据收「当前记录」，与上方子字段级显隐同语义）。
  if (f.type === "list-editor") {
    return (
      <ObjectListEditor
        value={val}
        onChange={(v) => onChange(v)}
        field={f}
        config={config ?? item}
      />
    );
  }

  if (f.type === "toggle") {
    const sw = <Switch size="small" checked={Boolean(val)} onChange={(e) => onChange(e.target.checked)} />;
    if (hideLabel) return <Box sx={{ display: "flex", alignItems: "center" }}>{sw}</Box>;
    return (
      <FormControlLabel
        label={f.label}
        labelPlacement="start"
        sx={{ margin: 0, "& .MuiFormControlLabel-label": { fontSize: 12 } }}
        control={sw}
      />
    );
  }

  if (f.type === "number") {
    return (
      <TextField
        label={hideLabel ? undefined : f.label}
        type="number"
        value={val == null ? "" : String(val)}
        size="small"
        placeholder={f.placeholder}
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: {
            step: f.step ?? 1,
            ...(f.min != null ? { min: f.min } : {}),
            ...(f.max != null ? { max: f.max } : {}),
          },
        }}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "") return onChange(undefined);
          const num = Number(raw);
          onChange(Number.isNaN(num) ? undefined : num);
        }}
        sx={{ minWidth: 0, "& .MuiInputBase-input": { fontSize: 12 } }}
      />
    );
  }

  // 原生日期选择器：让用户点日历而不是手打 YYYY-MM-DD
  if (f.type === "date") {
    return (
      <TextField
        label={hideLabel ? undefined : f.label}
        type="date"
        value={val == null ? "" : String(val)}
        size="small"
        placeholder={f.placeholder}
        disabled={f.readOnly}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: f.max as string | undefined } }}
        onChange={(e) => onChange(e.target.value)}
        sx={{ minWidth: 0, "& .MuiInputBase-input": { fontSize: 12 } }}
      />
    );
  }

  if (f.type === "textarea") {
    // ⚠️ 不渲染 help ⓘ（2026-10-16，与 SchemaFieldRow 同规则）：条目网格里的绝对定位 ⓘ
    // 只有 hover tooltip、没有实际作用，还可能压住同行控件；help 文案留在 schema 里
    // （信息不丢）。图标字段的行内 ⓘ（IconTriggerRow）是唯一保留形态。
    return (
      <Box sx={{ gridColumn: "1 / -1", minWidth: 0 }}>
        <TextField
          label={hideLabel ? undefined : f.label}
          value={val == null ? "" : Array.isArray(val) ? val.join("\n") : String(val)}
          size="small"
          fullWidth
          multiline
          minRows={2}
          placeholder={f.placeholder}
          slotProps={{ inputLabel: { shrink: true } }}
          onChange={(e) => {
            const raw = e.target.value;
            // 数组值（如下拉候选值）用「每行一条」的文本形态编辑：
            // 用户不该为了填三个候选值去写 ["a","b","c"]。
            if (Array.isArray(val)) {
              onChange(raw.split("\n").map((s) => s.trim()).filter(Boolean));
              return;
            }
            onChange(raw);
          }}
          sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
        />
      </Box>
    );
  }

  if (f.type === "icon-picker") {
    // 形态 = 全仓统一的「折叠式图标行」（IconTriggerRow），参考垂直/水平导航栏的菜单项图标
    // （MenuItemsEditor：图标区就是这么做成的）。编辑态只占一行，点箭头才展开网格。
    //
    // 组件给了 options = 图标白名单（如日历只认发布端几何表收录的那些）：
    // 限定候选，让用户从「一定生效」的名单里挑，比自由填名再靠 diagnose 事后报诚实得多。
    // ⚠️ 不要再退回成 `<Select>`：200+ 图标名塞进下拉，折叠态只显示
    // `material:celebration` 原始字符串，认不出形状还得横向滚。
    // help ⓘ 由 IconTriggerRow 行内渲染（help prop）：
    // 旧实现在本分支外层 `position:absolute; top:2; right:0` 摆 ⓘ，hideLabel 场景
    // （树节点属性区，TreeListEditor 传 hideLabel）下 wrapper 顶部就是行首 → ⓘ 精准压住
    // 行尾展开箭头（2026-10-13 用户实测冲突 bug）。行内渲染后两者同处一行各有其位。
    return (
      <Box sx={{ minWidth: 0 }}>
        <IconTriggerRow
          label={hideLabel ? undefined : f.label}
          help={f.help}
          value={typeof val === "string" ? val : ""}
          onChange={(v) => onChange(v || "")}
          {...(f.options && f.options.length > 0 ? { options: f.options } : {})}
        />
      </Box>
    );
  }

  if (f.type === "color") {
    return (
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
        <Box
          sx={{
            position: "relative",
            width: 26,
            height: 26,
            borderRadius: 0.75,
            border: "1px solid",
            borderColor: "divider",
            overflow: "hidden",
            flexShrink: 0,
          }}
        >
          <input
            type="color"
            value={typeof val === "string" && /^#[0-9a-fA-F]{3,8}$/.test(val) ? val : "#000000"}
            onInput={(e) => onChange((e.target as HTMLInputElement).value)}
            onChange={(e) => onChange(e.target.value)}
            style={{
              position: "absolute",
              inset: -4,
              width: "calc(100% + 8px)",
              height: "calc(100% + 8px)",
              cursor: "pointer",
              border: "none",
              padding: 0,
            }}
          />
        </Box>
        <TextField
          label={hideLabel ? undefined : f.label}
          value={val == null ? "" : String(val)}
          size="small"
          placeholder={f.placeholder ?? "#000000"}
          slotProps={{ inputLabel: { shrink: true } }}
          onChange={(e) => onChange(e.target.value)}
          sx={{ flex: 1, minWidth: 0, "& .MuiInputBase-input": { fontSize: 12, fontFamily: "monospace" } }}
        />
      </Box>
    );
  }

  if (f.type === "select") {
    // optionsSource=apiDataSources：选项来自本站「接口定义」（首项 = 不引用，手填路径兜底）
    const options = f.optionsSource === "apiDataSources"
      ? [{ label: i18n.t("editor:ObjectListEditor.label_4"), value: "" }, ...apiDataSourceOptions(apiDataSources)]
      : f.options;
    return (
      <FormControl size="small" sx={{ minWidth: 0 }}>
        {hideLabel ? null : <InputLabel sx={{ fontSize: 12 }}>{f.label}</InputLabel>}
        <Select
          value={selectDisplayValue(f, val)}
          label={hideLabel ? undefined : f.label}
          onChange={(e) => onChange(resolveSelectValue(f, e.target.value))}
          sx={{ fontSize: 12 }}
        >
          {options?.map((opt) => (
            <MenuItem key={String(opt.value)} value={String(opt.value)} sx={{ fontSize: 12 }}>
              {opt.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    );
  }

  // 数据感知 text 字段（freeSolo 下拉）：schema 声明了 suggestionsOf 且拿到组件 config 时启用。
  // 手打 = 原文本编辑（freeSolo 不限制输入，mergeColumnDefs 的「面板有 API 没有→保留」语义不变）；
  // 点选候选才触发 onPickSuggestion 联动回填（如自动带出 type/align），手打不带出。
  // 未配置 suggestionsOf → 走下方原 TextField，零回归。
  if (f.suggestionsOf && config) {
    const options = f.suggestionsOf({ item, config });
    return (
      <Autocomplete
        freeSolo
        size="small"
        disableClearable
        options={options}
        value={val == null ? "" : String(val)}
        onInputChange={(_e, v, reason) => {
          // 只在真实键入时回写；点选候选走 onChange（reason=reset 会以同值重复触发，跳过）
          if (reason === "input") onChange(v);
        }}
        onChange={(_e, v, reason) => {
          if (reason !== "selectOption") return;
          const picked = v == null ? "" : String(v);
          onChange(picked);
          onItemPatch?.(f.onPickSuggestion?.(picked, { item, config }) ?? {});
        }}
        disabled={f.readOnly}
        renderInput={(params) => (
          <TextField
            {...params}
            label={hideLabel ? undefined : f.label}
            placeholder={f.placeholder}
            // ⚠️ 合并 params.slotProps 再覆盖 inputLabel：直接写 slotProps 会整个覆盖
            // params 带进来的 slotProps（内含 Autocomplete 挂 input ref 的 htmlInput 绑定），
            // 覆盖后 ref 丢失 → Autocomplete 拿不到 input 元素、键盘/下拉事件全失效。
            slotProps={{
              ...params.slotProps,
              inputLabel: { ...(params.slotProps?.inputLabel ?? {}), shrink: true },
            }}
            sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
          />
        )}
        sx={{ minWidth: 0 }}
      />
    );
  }

  // ⚠️ 不渲染 help ⓘ（2026-10-16，与 SchemaFieldRow / textarea 分支同规则）。
  // 旧实现除了「hover-only 无用」还有个结构 bug：外层 Box 没有 position:relative，
  // 绝对定位的 ⓘ 会一路飘到某个远亲定位容器上（面板角落），属于「页面有问题」本问题——
  // 用户原话：「如果这个按钮没有什么用处的话我们就把它删掉，不然会导致页面有问题」。
  return (
    <Box sx={{ minWidth: 0 }}>
      <TextField
        label={hideLabel ? undefined : f.label}
        value={String(val ?? "")}
        size="small"
        fullWidth
        placeholder={f.placeholder}
        disabled={f.readOnly}
        slotProps={{ inputLabel: { shrink: true } }}
        onChange={(e) => onChange(e.target.value)}
        sx={{ "& .MuiInputBase-input": { fontSize: 12 } }}
      />
    </Box>
  );
}

/** 折叠头摘要：`标题字段 · 摘要字段1 · 摘要字段2`（空值跳过，全空才回落「条目 N」） */
function buildSummary(
  item: Record<string, unknown>,
  labelKey: string,
  summaryKeys: string[],
  itemFields: ConfigField[],
  idx: number,
): string {
  const parts: string[] = [];
  const push = (k: string) => {
    const v = item[k];
    if (v == null || String(v).trim() === "") return;
    // 颜色/图标这类"值本身不是文字"的字段不进摘要（#fff / material:x 读了没信息量）
    const f = itemFields.find((x) => x.key === k);
    if (f && (f.type === "color" || f.type === "icon-picker")) return;
    parts.push(String(v));
  };
  push(labelKey);
  summaryKeys.forEach(push);
  return parts.length > 0 ? parts.join(" · ") : i18n.t(`editor:ObjectListEditor.t_5`, { p0: idx + 1 });
}

/** 按子字段的 group 切段；没有 group 的归到首段（无标题） */
function groupItemFields(fields: ConfigField[]): Array<{ name: string; fields: ConfigField[] }> {
  const out: Array<{ name: string; fields: ConfigField[] }> = [];
  for (const f of fields) {
    const g = String(f.group ?? "");
    if (g && out.length > 0 && out[out.length - 1].name === g) {
      out[out.length - 1].fields.push(f);
      continue;
    }
    out.push({ name: g, fields: [f] });
  }
  return out;
}

/** 读条目：优先走组件自己的归一口径（多写法兼容），否则数组 / JSON 字符串 */
function readItems(value: unknown, field: ConfigField): Record<string, unknown>[] {
  if (field.itemNormalize) {
    try {
      const list = field.itemNormalize(value);
      if (Array.isArray(list)) return list;
    } catch {
      return [];
    }
    return [];
  }
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  if (typeof value === "string") return _tryParseArray(value);
  return [];
}

// 兼容历史数据：部分字段以 JSON 字符串形式存储对象数组（如骨架屏 rows）
function _tryParseArray(s: string): Record<string, unknown>[] {
  try {
    const parsed = JSON.parse(s.trim());
    if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
  } catch { /* ignore */ }
  return [];
}

function _typeDefault(f: ConfigField): unknown {
  switch (f.type) {
    case "toggle": return false;
    case "number": return f.defaultValue ?? 0;
    case "select": return f.defaultValue ?? (f.options?.[0]?.value ?? "");
    case "date": return f.defaultValue ?? _todayKey();
    default: return f.defaultValue ?? "";
  }
}

function _todayKey(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

import i18n from "../../core/i18n";
import { useCallback, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import RemoveIcon from "@mui/icons-material/Remove";
import {
  initMapEditorState,
  mapEditorReduce,
  rowsToObject,
  syncExternalValue,
  type MapEditorAction,
} from "./mapEditorRows";

interface MapEditorProps {
  value?: unknown;
  onChange: (next: Record<string, string>) => void;
  label?: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}

/**
 * MapEditor - 可视化键值对编辑器（替代手写 JSON）
 * 用于请求头 / 请求体等扁平对象字段：逐行填键名 + 值，自动组装为对象。
 *
 * ⚠️ 行状态**本地化**（2026-10-16 修「点击添加项无效」）：
 * 旧实现是完全受控（rows 每 render 从 value 经 toRows 派生）+ emit 丢空键行
 * → 点添加项 emit `{}` → config 写回 → toRows({}) 回落一行空行 → 新行被 round-trip 吃掉。
 * 现：本地行状态保留空行；外部 value 变化才重同步，且回声抑制（自己 emit 回来的不重同步）。
 * 附带收益：全局数据源面板 `silent` 更新不重渲染时，打字也不再丢字符。
 */
export function MapEditor({ value, onChange, label, keyPlaceholder = i18n.t("editor:MapEditor.s_1"), valuePlaceholder = i18n.t("editor:MapEditor.s_2") }: MapEditorProps) {
  const [state, setState] = useState(() => initMapEditorState(value));

  // 外部 value 变化才重同步（回声抑制在 syncExternalValue 内部；setState 同引用时 React 自动 bail out）
  useEffect(() => {
    setState((prev) => syncExternalValue(prev, value));
  }, [value]);

  // 事件处理器内 state 必为最新 → 先算下一状态再 emit（副作用不放 updater，防 StrictMode 双调）
  const commit = useCallback(
    (action: MapEditorAction) => {
      const next = mapEditorReduce(state, action);
      setState(next);
      onChange(rowsToObject(next.rows));
    },
    [state, onChange],
  );

  const rows = state.rows;

  return (
    <Box>
      {label && (
        <Typography variant="caption" sx={{ fontSize: 11, color: "text.secondary", display: "block", mb: 0.5 }}>
          {label}
        </Typography>
      )}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        {rows.map((row, i) => (
          <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            <TextField
              size="small"
              placeholder={keyPlaceholder}
              value={row.key}
              onChange={(e) => commit({ type: "setRow", index: i, patch: { key: e.target.value } })}
              sx={{
                flex: 1,
                '& .MuiInputBase-input': { fontSize: 11.5 },
                '& .MuiOutlinedInput-root': { borderRadius: 0.75 },
                '& .MuiOutlinedInput-root:not(.MuiInputBase-multiline)': { height: 32 },
              }}
            />
            <TextField
              size="small"
              placeholder={valuePlaceholder}
              value={row.value}
              onChange={(e) => commit({ type: "setRow", index: i, patch: { value: e.target.value } })}
              sx={{
                flex: 1,
                '& .MuiInputBase-input': { fontSize: 11.5 },
                '& .MuiOutlinedInput-root': { borderRadius: 0.75 },
                '& .MuiOutlinedInput-root:not(.MuiInputBase-multiline)': { height: 32 },
              }}
            />
            <IconButton
              size="small"
              onClick={() => commit({ type: "remove", index: i })}
              sx={{ color: "text.disabled", p: 0.5, "&:hover": { color: "error.main" } }}
            >
              <RemoveIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Box>
        ))}
      </Box>
      <Button
        size="small"
        startIcon={<AddIcon sx={{ fontSize: 14 }} />}
        onClick={() => commit({ type: "add" })}
        sx={{ mt: 0.75, fontSize: 11, textTransform: "none", minWidth: "auto", p: 0.25 }}
      >
        {i18n.t(`editor:MapEditor.t_3`)}
      </Button>
    </Box>
  );
}

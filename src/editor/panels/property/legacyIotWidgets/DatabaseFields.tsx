/**
 * 数据库相关字段：数据表选择、数据列选择。
 * 从 legacyIotWidgets.tsx 迁出，仅做代码搬迁。
 *
 * SQL 数据库查询通道（databaseApi → Rust db_* command）已下线：
 * 表名/列名不再自动枚举，退化为手动输入（value 原样保存，不影响既有场景数据）。
 */
import i18n from "../../../../core/i18n";
import TextField from '@mui/material/TextField';
import { useDataSourceStore } from '../../../../store/datasourceStore';
import type { ConfigField } from '../../../../types/editor';
import { fieldSx, floatedLabelProps } from '../sharedStyles';

export function DbTableSelectField({
  field,
  value,
  onChange,
  config,
}: {
  field: ConfigField;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
  config: Record<string, unknown>;
}) {
  const dataSourceId = config.dataSourceId as string | undefined;
  const dataSources = useDataSourceStore((s) => s.dataSources);
  const ds = dataSources.find((d) => d.id === dataSourceId);
  const dbConfig = ds?.connection?.database;

  if (!dataSourceId || !dbConfig) {
    return (
      <TextField
        label={field.label}
        value={value ?? ''}
        size="small"
        fullWidth
        placeholder={i18n.t("editor:DatabaseFields.s_1")}
        slotProps={{ ...floatedLabelProps }}
        sx={fieldSx}
        disabled
      />
    );
  }

  return (
    <TextField
      label={field.label}
      value={String(value ?? '')}
      size="small"
      fullWidth
      slotProps={{ ...floatedLabelProps }}
      onChange={(e) => onChange(field.key, e.target.value || undefined)}
      sx={fieldSx}
      helperText={i18n.t(`editor:DatabaseFields.manual_hint`)}
    />
  );
}

/** 数据库字段选择字段 — 选择表后自动列出所有字段 */
export function DbColumnSelectField({
  field,
  value,
  onChange,
  config,
}: {
  field: ConfigField;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
  config: Record<string, unknown>;
}) {
  const tableName = config.dbTable as string | undefined;

  if (!tableName) {
    return (
      <TextField
        label={field.label}
        value={value ?? ''}
        size="small"
        fullWidth
        placeholder={i18n.t("editor:DatabaseFields.s_6")}
        slotProps={{ ...floatedLabelProps }}
        sx={fieldSx}
        disabled
      />
    );
  }

  return (
    <TextField
      label={field.label}
      value={String(value ?? '')}
      size="small"
      fullWidth
      slotProps={{ ...floatedLabelProps }}
      onChange={(e) => onChange(field.key, e.target.value || undefined)}
      sx={fieldSx}
      helperText={i18n.t(`editor:DatabaseFields.manual_hint`)}
    />
  );
}

// ─── 滚动状态表格专用：3 个新字段类型组件 ────────────────────────

/**
 * action 字段：点击按钮触发一个动作
 *  - field.action: 动作名（在 actionHandlers 注册的 key）
 *  - 通用实现：调用 useEditorStore 提供的 actionHandlers
 *  - 用途：点击"刷新设备"按钮调 GET /api/devices/
 */

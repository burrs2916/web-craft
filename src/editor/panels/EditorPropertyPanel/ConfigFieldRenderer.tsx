import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import Switch from '@mui/material/Switch';
import IconButton from '@mui/material/IconButton';

import type { ConfigField } from '../../../types/editor';
import i18n from '../../../core/i18n';
import { useEditorStore } from '../../../store/editorStore';
import { apiDataSourceOptions } from '../../data/endpointRef';
import { FormFieldsEditor } from '../../fields/FormFieldsEditor';
import { GlobalDataSourceSelect } from '../../fields/GlobalDataSourceSelect';
import { ButtonActionEditor } from '../../fields/ButtonActionEditor';
import { MenuItemsEditor } from '../../components/MenuItemsEditor';
import { PaneEditor } from '../../components/PaneEditor';
import { TabEditor } from '../../components/TabEditor';
import { IconPicker } from '../../../components/component';
import { MetricIconPicker } from '../../components/MetricIconPicker';
import { StaticDataEditor } from '../../components/StaticDataEditor';
import { TableDataEditor } from '../../components/TableDataEditor';
import { ApiColumnsPickerField } from './ApiColumnsPicker';
import { TreeApiColumnsPickerField } from './TreeApiColumnsPicker';
import { RowFiltersEditorField } from './RowFiltersEditor';
import { MapEditor } from '../../components/MapEditor';
import { ObjectListEditor } from '../../components/ObjectListEditor';
import { TreeListEditor } from '../../components/TreeListEditor';
import { CascaderOptionsEditor } from '../../components/CascaderOptionsEditor';
import { resolveSelectValue, selectDisplayValue } from '../../data/fieldSelect';
import { diagnoseColorValue, diagnoseDynamicOptionsEmpty } from '../../data/fieldDiagnose';
import { fieldSx, floatedLabelProps, autocompleteSlotProps } from '../property/sharedStyles';
import { DiagLine } from './DiagLine';
import { NumberConfigField, MapLibrarySelectField, FileField, EditableSelectInput } from './inputs';
import { ApiFieldPickerField } from './ApiFieldPicker';
import { ChartApiMapperField } from './ChartApiMapper';
import { TagMultiSelectField } from './TagMultiSelectField';
import { CalendarDayEditor } from './fields/CalendarDayEditor';
import { CalendarColorEditor } from './fields/CalendarColorEditor';
import { CalendarGridEditor } from './fields/CalendarGridEditor';
import { CalendarBasicEditor } from './fields/CalendarBasicEditor';
import { CategoryValuesEditor } from './fields/CategoryValuesEditor';
import { SeriesValuesEditor } from './fields/SeriesValuesEditor';
import { MatrixValuesEditor } from './fields/MatrixValuesEditor';
import { DatasetTransformEditor } from './fields/DatasetTransformEditor';
import type { FieldRendererProps } from './shared';

export function SchemaFieldRow({
  field,
  value,
  onChange,
  config,
  allComponents,
  componentId,
}: {
  field: ConfigField;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
  config: Record<string, unknown>;
  allComponents?: Array<{ id: string; type: string; name?: string }>;
  componentId?: string;
}) {
  // 与 ConfigFieldRenderer 的 hidden 判定一致：隐藏字段整行（含帮助/诊断）都不渲染
  if (field.hidden?.(config)) return null;
  const diag = field.diagnose?.(config) ?? null;
  // help ⓘ 已全量下线（2026-11-16 用户定调）：属性栏任何字段都不再渲染右上角信息图标。
  // 演进：先逐类删（number / toggle / 带 placeholder 的 text / 复合编辑器 / slider），
  // 最后连「简单内联控件」白名单（text 无 placeholder / select / color）也一并清除——
  // 用户实测该图标只有 hover 提示、没有实际操作价值，还占右上角视觉。
  // schema 里的 help 字段本身保留不删：table-editor / json-data / static-data 等编辑器
  // 仍通过 props 把 help 渲染成内部 caption（见下方 ConfigFieldRenderer 分支），信息不丢。
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <ConfigFieldRenderer
        field={field}
        value={value}
        onChange={onChange}
        config={config}
        allComponents={allComponents}
        componentId={componentId}
      />
      <DiagLine diag={diag} />
    </Box>
  );
}

/**
 * 普通下拉（非 editable / 非 dynamicOptions 的 select 分支）。
 *
 * ConfigFieldRenderer 是普通函数调用、case 内不能挂 hook，故抽成组件：
 * - `optionsSource:"apiDataSources"`：选项以 store 的接口定义列表为真源
 *   （与 ObjectListEditor 条目下拉同一 `apiDataSourceOptions` 口径），并前置
 *   「不引用（手填地址）」空选项 —— 引用与手填双轨并存，codegen 引用优先；
 * - 无 optionsSource：维持 `field.options` 静态候选，行为不变。
 */
function PlainSelectConfigField({
  field,
  value,
  onChange,
}: {
  field: ConfigField;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
}) {
  const dataSources = useEditorStore((s) => s.dataSources);
  const staticOpts = field.options ?? [];
  const opts = field.optionsSource === "apiDataSources"
    ? [{ label: i18n.t('editor:fieldRenderer.noRef'), value: '' }, ...apiDataSourceOptions(dataSources)]
    : staticOpts;
  return (
    <TextField
      label={field.label}
      value={selectDisplayValue(field, value, opts)}
      size="small"
      fullWidth
      select
      slotProps={{ ...floatedLabelProps }}
      onChange={(e) => onChange(field.key, resolveSelectValue(field, e.target.value, opts))}
      sx={fieldSx}
    >
      {opts.map((opt) => (
        <MenuItem key={String(opt.value)} value={String(opt.value)} sx={{ fontSize: 11 }}>
          {opt.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function ConfigFieldRenderer({
  field,
  value,
  onChange,
  config,
  allComponents,
  componentId,
}: FieldRendererProps) {
  // 树节点联动：当前选中的节点路径（label 路径）。所有字段都订阅，但选择器返回原始字符串，
  // 仅在路径变化时重渲染，非树字段恒为 "" 不触发额外刷新。
  const treeSelectedPath = useEditorStore((s) =>
    componentId ? (s.selectedTreeNodes?.[componentId] ?? "") : "",
  );
  const selectTreeNodeAction = useEditorStore((s) => s.selectTreeNode);

  if (field.hidden?.(config)) return null;

  switch (field.type) {
    // 分组标题（`dataConfigMixin` 的 `__dataGroupTitle`）。
    // 注意：当前「数据源」整组在字段列表阶段就被过滤掉了（遍历处的 `field.group === '数据源'`），
    // 所以这个分支现在**到不了**。保留它是为了让 `ConfigField.type` 的联合与 switch 严格一致
    // （否则 assertAllFieldTypesHandled 在编译期就会红），也让这段声明将来若被放出来时
    // 能正确渲染成标题、而不是静默消失。
    case 'group':
      return (
        <Box sx={{ pt: 0.75, mt: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
          <Typography sx={{ fontSize: 10, fontWeight: 500, color: 'text.secondary' }}>{field.label}</Typography>
        </Box>
      );
    case 'button-action':
      return <ButtonActionEditor componentId={componentId} />;
    case 'text':
      return (
        <TextField
          label={field.label}
          value={value ?? field.defaultValue ?? ''}
          size="small"
          fullWidth
          placeholder={field.placeholder}
          slotProps={{ ...floatedLabelProps }}
          onChange={(e) => onChange(field.key, e.target.value)}
          disabled={field.readOnly}
          // readOnly: 灰色背景，提示用户这是固定值
          sx={{
            ...fieldSx,
            ...(field.readOnly && {
              '& .MuiInputBase-input': {
                color: 'text.disabled',
                fontStyle: 'italic',
                cursor: 'not-allowed',
              },
              '& .MuiOutlinedInput-root': {
                bgcolor: 'action.disabledBackground',
              },
            }),
          }}
        />
      );

    case 'number':
      // 数字字段抽成组件：草稿态需要 useState（ConfigFieldRenderer 是普通函数调用，case 内不能挂 hook）
      return <NumberConfigField field={field} value={value} onChange={onChange} />;

    case 'select':
      // 动态选项：选项由组件自身 config 计算（如内容面板的激活面板联动 panes 列表）
      // 回调返回 undefined 时该字段不渲染（无可选项）
      if (field.dynamicOptions) {
        const dynOpts = field.dynamicOptions(config);
        // editable：候选为空也要保留输入框（数据未填 / 接口模式全靠手输）；
        // 非 editable 时维持原行为「无可选项就不渲染该字段」
        if (field.editable) {
          return (
            <EditableSelectInput
              field={field}
              value={value}
              onChange={onChange}
              options={dynOpts ?? []}
            />
          );
        }
        if (!dynOpts || dynOpts.length === 0) {
          // 候选算不出来时不再整条静默消失。只在「字段已有值」时才出声 ——
          // 那种情况等于面板对一个**正在生效**的配置失明（看不到、改不了，值却还在产物里）；
          // 值本身为空则保持安静（该字段在当前配置下本就无意义）。
          const emptyDiag = diagnoseDynamicOptionsEmpty(value, field.label);
          if (!emptyDiag) return null;
          return (
            <Box>
              <Typography sx={{ fontSize: 10, color: 'text.secondary', mb: 0.25, fontWeight: 500 }}>
                {field.label}
              </Typography>
              <DiagLine diag={emptyDiag} />
            </Box>
          );
        }
        return (
          <TextField
            label={field.label}
            value={selectDisplayValue(field, value, dynOpts)}
            size="small"
            fullWidth
            select
            slotProps={{ ...floatedLabelProps }}
            onChange={(e) => onChange(field.key, resolveSelectValue(field, e.target.value, dynOpts))}
            sx={fieldSx}
          >
            {dynOpts.map((opt) => (
              <MenuItem key={String(opt.value)} value={String(opt.value)} sx={{ fontSize: 11 }}>
                {opt.label}
              </MenuItem>
            ))}
          </TextField>
        );
      }
      // P2-10: loginFormId 字段动态生成页面上所有 LoginForm 组件作为选项
      if (field.key === 'loginFormId' && allComponents) {
        const loginForms = allComponents.filter((c) => c.type === 'auth-login-form');
        const opts = loginForms.map((c) => ({ label: c.name ? `${c.name} (${c.id})` : c.id, value: c.id }));
        const currentVal = String(value ?? field.defaultValue ?? '');
        const matched = opts.find(o => String(o.value) === currentVal);
        return (
          <Autocomplete
            size="small"
            fullWidth
            freeSolo
            value={matched ? { label: matched.label, value: String(matched.value) } : { label: currentVal, value: currentVal }}
            options={opts}
            getOptionLabel={(opt) => typeof opt === 'string' ? opt : opt.label}
            isOptionEqualToValue={(a, b) => {
              const av = typeof a === 'string' ? a : a.value;
              const bv = typeof b === 'string' ? b : b.value;
              return av === bv;
            }}
            onChange={(_, newVal) => {
              if (newVal && typeof newVal === 'object' && 'value' in newVal) {
                onChange(field.key, newVal.value);
              } else if (typeof newVal === 'string' && newVal) {
                onChange(field.key, newVal);
              }
            }}
            blurOnSelect
            renderInput={(params) => (
              <TextField {...params} label={field.label} size="small" sx={fieldSx} placeholder={field.placeholder ?? i18n.t('editor:fieldRenderer.loginFormPlaceholder')} slotProps={autocompleteSlotProps(params)} />
            )}
            sx={fieldSx}
          />
        );
      }
      if (field.editable) {
        const opts = field.options ?? [];
        const currentVal = String(value ?? field.defaultValue ?? '');
        const matched = opts.find(o => String(o.value) === currentVal);
        return (
          <Autocomplete
            size="small"
            fullWidth
            freeSolo
            value={matched ? { label: matched.label, value: String(matched.value) } : { label: currentVal, value: currentVal }}
            options={opts.map(o => ({ label: o.label, value: String(o.value) }))}
            getOptionLabel={(opt) => typeof opt === 'string' ? opt : opt.label}
            isOptionEqualToValue={(a, b) => {
              const av = typeof a === 'string' ? a : a.value;
              const bv = typeof b === 'string' ? b : b.value;
              return av === bv;
            }}
            onChange={(_, newVal) => {
              if (newVal && typeof newVal === 'object' && 'value' in newVal) {
                onChange(field.key, newVal.value);
              } else if (typeof newVal === 'string' && newVal) {
                onChange(field.key, newVal);
              }
            }}
            blurOnSelect
            renderInput={(params) => (
              <TextField {...params} label={field.label} size="small" sx={fieldSx} placeholder={field.placeholder} slotProps={autocompleteSlotProps(params)} />
            )}
            sx={fieldSx}
          />
        );
      }
      // 普通下拉抽成组件（ConfigFieldRenderer 是普通函数调用，case 内不能挂 hook）：
      // optionsSource 声明时以 store 为选项真源（接口定义引用），与 ObjectListEditor 条目下拉同一口径
      return <PlainSelectConfigField field={field} value={value} onChange={onChange} />;

    case 'color': {
      // 类型级内建诊断：非法颜色（拼错的 #12345 之类）/ 含透明度（取色器改色会丢 alpha）。
      // 命名色、transparent、渐变等无法可靠判定的写法一律静默 —— 宁可漏报也不误报。
      const colorDiag = diagnoseColorValue(value, field.label);
      return (
        <Box>
          <Typography sx={{ fontSize: 10, color: 'text.secondary', mb: 0.25, fontWeight: 500 }}>
            {field.label}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box
              sx={{
                position: 'relative',
                width: 24,
                height: 24,
                borderRadius: 0.75,
                border: 1,
                borderColor: 'divider',
                overflow: 'hidden',
                flexShrink: 0,
                cursor: 'pointer',
                '&:hover': { borderColor: 'primary.main' },
              }}
            >
              <input
                type="color"
                value={String(value ?? field.defaultValue ?? '#000000')}
                onInput={(e) => onChange(field.key, (e.target as HTMLInputElement).value)}
                onChange={(e) => onChange(field.key, e.target.value)}
                style={{
                  position: 'absolute',
                  inset: -4,
                  width: 'calc(100% + 8px)',
                  height: 'calc(100% + 8px)',
                  cursor: 'pointer',
                  border: 'none',
                  padding: 0,
                }}
              />
            </Box>
            <TextField
              value={value ?? field.defaultValue ?? ''}
              size="small"
              fullWidth
              onChange={(e) => onChange(field.key, e.target.value)}
              sx={{
                ...fieldSx,
                '& .MuiInputBase-input': { fontSize: 10.5, fontFamily: 'monospace' },
              }}
              placeholder="#000000"
            />
          </Box>
          <DiagLine diag={colorDiag} />
        </Box>
      );
    }

    case 'toggle':
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 0.25 }}>
          <Typography sx={{ fontSize: 11, color: 'text.primary' }}>{field.label}</Typography>
          <Switch
            checked={Boolean(value ?? field.defaultValue ?? false)}
            onChange={(e) => onChange(field.key, e.target.checked)}
            size="small"
          />
        </Box>
      );

    case 'slider': {
      const sliderVal = Number(value ?? field.defaultValue ?? 0);
      const sliderMin = field.min ?? 0;
      const sliderMax = field.max ?? 100;
      const sliderStep = field.step ?? 1;
      return (
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.25 }}>
            <Typography sx={{ fontSize: 10, color: 'text.secondary', fontWeight: 500 }}>{field.label}</Typography>
            <Typography sx={{ fontSize: 10, color: 'text.primary', fontFamily: 'monospace', fontWeight: 500 }}>
              {String(sliderVal)}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <IconButton
              size="small"
              onClick={() => {
                const next = Math.max(sliderMin, sliderVal - sliderStep);
                onChange(field.key, next);
              }}
              sx={{ width: 22, height: 22, p: 0, borderRadius: 1, border: '1px solid', borderColor: 'divider' }}
            >
              <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1 }}>-</Typography>
            </IconButton>
            <Slider
              size="small"
              value={sliderVal}
              min={sliderMin}
              max={sliderMax}
              step={sliderStep}
              onChange={(_, v) => onChange(field.key, v)}
              sx={{ flex: 1, py: 0.25 }}
            />
            <IconButton
              size="small"
              onClick={() => {
                const next = Math.min(sliderMax, sliderVal + sliderStep);
                onChange(field.key, next);
              }}
              sx={{ width: 22, height: 22, p: 0, borderRadius: 1, border: '1px solid', borderColor: 'divider' }}
            >
              <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1 }}>+</Typography>
            </IconButton>
          </Box>
        </Box>
      );
    }

    case 'textarea':
      return (
        <TextField
          label={field.label}
          value={typeof value === 'string'
            ? value
            : value != null
              ? JSON.stringify(value, null, 2)
              : (field.defaultValue != null && typeof field.defaultValue !== 'string'
                  ? JSON.stringify(field.defaultValue, null, 2)
                  : (field.defaultValue as string | undefined) ?? '')}
          size="small"
          fullWidth
          multiline
          rows={3}
          placeholder={field.placeholder}
          slotProps={{ ...floatedLabelProps }}
          onChange={(e) => onChange(field.key, e.target.value)}
          sx={fieldSx}
        />
      );

    case 'date':
      return (
        <TextField
          label={field.label}
          type="date"
          value={value == null ? '' : String(value)}
          size="small"
          fullWidth
          slotProps={{ ...floatedLabelProps, inputLabel: { shrink: true } }}
          onChange={(e) => onChange(field.key, e.target.value)}
          sx={fieldSx}
        />
      );

    case 'menu-items':
      return (
        <MenuItemsEditor
          value={typeof value === 'string' ? value : ''}
          onChange={(v) => onChange(field.key, v)}
          activeKey={typeof config.activeKey === 'string' ? config.activeKey : undefined}
          onActiveKeyChange={(k) => onChange('activeKey', k)}
          nested={field.nested !== false}
        />
      );

    case 'pane-editor':
      return (
        <PaneEditor
          value={typeof value === 'string' ? value : ''}
          onChange={(v) => onChange(field.key, v)}
          activePaneId={typeof config.activePaneId === 'string' ? config.activePaneId : undefined}
          onActivePaneChange={(id) => onChange('activePaneId', id)}
        />
      );

    case 'tab-editor':
      return (
        <TabEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
          activeTabId={typeof config.activeTabId === 'string' ? config.activeTabId : undefined}
          onActiveTabIdChange={(id) => onChange('activeTabId', id)}
          parentConfig={config}
        />
      );

    case 'icon-picker':
      return (
        <IconPicker
          value={typeof value === 'string' ? value : ''}
          defaultValue="folder"
          onChange={(v) => onChange(field.key, v || '')}
        />
      );

    case 'metric-icon-picker':
      return (
        <MetricIconPicker
          value={typeof value === 'string' ? value : ''}
          onChange={(v) => onChange(field.key, v)}
        />
      );

    case 'map-editor':
      return (
        <MapEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
          label={field.label}
          keyPlaceholder={field.placeholder || i18n.t('editor:fieldRenderer.fieldKeyPlaceholder')}
        />
      );

    case 'json':
      return (
        <TextField
          label={field.label}
          value={typeof value === 'object' && value !== null ? JSON.stringify(value, null, 2) : String(value ?? '')}
          size="small"
          fullWidth
          multiline
          rows={4}
          placeholder={field.placeholder || i18n.t('editor:fieldRenderer.jsonPlaceholder')}
          slotProps={{ ...floatedLabelProps }}
          onChange={(e) => {
            try {
              const parsed = JSON.parse(e.target.value);
              onChange(field.key, parsed);
            } catch {
              onChange(field.key, e.target.value);
            }
          }}
          sx={fieldSx}
        />
      );

    case 'json-data': {
      // 表格数据字段：从当前组件的 columnDefs 提取字段名，作为数据编辑器的预置列
      let suggestedColumns: string[] | undefined;
      if (field.key === 'data' && config.columnDefs) {
        try {
          const defs = Array.isArray(config.columnDefs) ? config.columnDefs : [];
          suggestedColumns = defs
            .map((c: unknown) => {
              if (c && typeof c === 'object' && !Array.isArray(c)) {
                return String((c as Record<string, unknown>).field ?? '');
              }
              return '';
            })
            .filter(Boolean);
        } catch { /* ignore */ }
      }
      return (
        <StaticDataEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
          help={field.help}
          suggestedColumns={suggestedColumns}
        />
      );
    }

    case 'table-editor':
      return (
        <TableDataEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
          help={field.help}
          hideRows={config.dataMode === "api"}
        />
      );

    case 'api-columns-picker':
      return <ApiColumnsPickerField config={config} onChange={onChange} />;

    case 'tree-api-columns-picker':
      return <TreeApiColumnsPickerField config={config} onChange={onChange} />;

    case 'row-filters':
      return <RowFiltersEditorField config={config} onChange={onChange} />;

    case 'file':
      return <FileField field={field} value={value} onChange={onChange} />;

    case 'api-field-picker':
      return <ApiFieldPickerField config={config} onChange={onChange} />;
    case 'chart-api-mapper':
      // field 一并透传：映射形状声明在该图 configSchema 的这个字段上（mapShape），
      // 面板按它决定「要问用户哪几列」，不让面板自己猜组件类型。
      return <ChartApiMapperField config={config} onChange={onChange} field={field} />;

    case 'list-editor':
      return (
        <ObjectListEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
          field={field}
          config={config}
        />
      );

    case 'category-values': {
      // 类目/数值成对编辑器（柱状图 2026-10-26 去 JSON 化）：
      // 一个字段声明、两个 config key（field.pairKeys），写回走两次单 key patch ——
      // handleChange 是 merge 语义（editorStore actions/components.ts:187），两次互不覆盖。
      return (
        <Box>
          <Typography sx={{ fontSize: 10, color: 'text.secondary', mb: 0.25, fontWeight: 500 }}>
            {field.label}
          </Typography>
          <CategoryValuesEditor field={field} config={config} onChange={onChange} />
        </Box>
      );
    }

    case 'series-values': {
      // 多系列数据集编辑器（柱状图 2026-10-27）：一个字段声明、三个 config key
      // （field.seriesKeys：categories / values(number[][]) / seriesName(string[])），
      // 写回走三次单 key patch（handleChange 是 merge 语义，互不覆盖）。
      return (
        <Box>
          <Typography sx={{ fontSize: 10, color: 'text.secondary', mb: 0.25, fontWeight: 500 }}>
            {field.label}
          </Typography>
          <SeriesValuesEditor field={field} config={config} onChange={onChange} />
        </Box>
      );
    }

    case 'matrix-values': {
      // 矩阵/网格数据编辑器（图表族 2026-10-29 去 JSON 化）：一个字段声明、多个 config key
      //（field.matrixKeys：rows = labels+values / grid = cols+rowLabels+cells / points = names+values）。
      // 与 series-values 同款走「多次单 key patch」—— handleChange 是 merge 语义，互不覆盖。
      return (
        <Box>
          <Typography sx={{ fontSize: 10, color: 'text.secondary', mb: 0.25, fontWeight: 500 }}>
            {field.label}
          </Typography>
          <MatrixValuesEditor field={field} config={config} onChange={onChange} />
        </Box>
      );
    }

    case 'dataset-transform': {
      // 数据转换步骤编辑器（数据集折线图 2026-10-30 去 JSON 化收尾）：单键字段 ——
      // 行模型序列化后整包写回 datasetTransform（ECharts 原生形态），消费端是两端孪生
      // chartDatasetTransform（编辑区 builder 预应用 ↔ codegen 运行时同判据）。
      return (
        <Box>
          <Typography sx={{ fontSize: 10, color: 'text.secondary', mb: 0.25, fontWeight: 500 }}>
            {field.label}
          </Typography>
          <DatasetTransformEditor field={field} config={config} onChange={onChange} />
        </Box>
      );
    }

    case 'tree-editor':
      return (
        <TreeListEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
          field={field}
          componentId={componentId}
          componentConfig={config}
          selectedNodePath={treeSelectedPath}
          onSelectNode={componentId ? (p) => selectTreeNodeAction(componentId, p) : undefined}
        />
      );

    case 'cascader-options':
      return (
        <CascaderOptionsEditor
          value={value}
          onChange={(v) => onChange(field.key, v)}
        />
      );

    case 'form-fields':
      return <FormFieldsEditor />;

    case 'global-datasource':
      return (
        <GlobalDataSourceSelect
          value={String(value ?? '')}
          onChange={(v) => onChange(field.key, v)}
        />
      );

    case 'mapLibrary':
      return <MapLibrarySelectField field={field} value={value} onChange={onChange} />;

    case 'dataSourceInfo':
    case 'datasource':
    case 'datafield':
    case 'dbTable':
    case 'dbColumn':
    case 'deviceSelect':
    case 'action':
    case 'deviceMultiSelect':
    case 'keyValueMapping':
      return (
        <Box sx={{ p: 1, fontSize: 11, color: "text.disabled", fontStyle: "italic" }}>
          {i18n.t('editor:fieldRenderer.typeUnavailable', { type: field.type })}
        </Box>
      );

    case 'calendar-day-editor':
      return (
        <CalendarDayEditor
          value={value}
          config={config}
          componentId={componentId}
          onChange={onChange}
        />
      );

    case 'calendar-color-editor':
      return (
        <CalendarColorEditor
          config={config}
          onChange={onChange}
        />
      );

    case 'calendar-grid-editor':
      return (
        <CalendarGridEditor
          config={config}
          onChange={onChange}
        />
      );

    case 'calendar-basic-editor':
      return (
        <CalendarBasicEditor
          config={config}
          onChange={onChange}
        />
      );

    case 'tagMultiSelect':
      return <TagMultiSelectField field={field} value={value} onChange={onChange} config={config} />;

    default:
      // ⚠️ 绝不静默 `return null`。
      // 面板「凭空少一行」是最难定位的一类问题：用户以为字段不存在、开发者以为组件没声明它，
      // 真实原因往往只是 type 拼错、或往 `ConfigField.type` 联合里加了成员却忘了补 case。
      // 这里渲染一条显性占位（把类型名与 key 都写出来），并在编译期由 assertAllFieldTypesHandled 拦住新增类型。
      return (
        <Box sx={{ border: '1px dashed', borderColor: 'error.main', borderRadius: 0.75, px: 0.75, py: 0.5 }}>
          <Typography
            sx={{ fontSize: 9, lineHeight: 1.5, color: 'error.main', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
          >
            {i18n.t('editor:fieldRenderer.unsupportedType', { type: String(field.type ?? i18n.t('editor:fieldRenderer.missing')), key: field.key })}
          </Typography>
        </Box>
      );
  }
}
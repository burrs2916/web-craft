import { memo, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import type { ConfigField, SceneComponent } from '../../../types/editor';
import { useEditorStore } from '../../../store/editorStore';
import { useDeviceStore } from '../../../store/deviceStore';
import { componentRegistry } from '../../registry';
import { CollapsibleSection } from '../property/CollapsibleSection';
import { SensorSprayConfigSection } from '../property/SensorSprayConfigSection';
import { SchemaFieldRow } from './ConfigFieldRenderer';
import { resolveConfigFieldValue } from './shared';
import { resolveComponentConfigForDefinition } from '../../data/resolveComponentConfig';
import i18n from '../../../core/i18n';

/**
 * 属性栏要不要渲染这个字段 —— 数据源类的字段一律不给，结构内容编辑器例外。
 *
 * 抽成导出纯函数是因为测试要复用同一份口径：在测试里手抄一遍 `group === '数据源'` 的
 * 过滤条件，面板改了测试照样绿（这种假绿在别处已经踩过），所以这里必须是**唯一的真源**。
 *
 * 「数据源」组里混着两类东西：
 *   ① 数据源配置（dataMode / api* / dataSourceId …）→ 产品决策：网站编辑器不提供，
 *      统一由系统设置（GlobalDataSourcePanel）管理；
 *   ② 结构内容编辑器（type `list-editor` 的 list.items / carousel.slides / steps.steps /
 *      timeline.items）→ 它**不是数据源配置，是用户要填的内容本身**。
 *
 * 曾经的 bug：这里无差别整组过滤，把 ② 一起丢了 —— 结果 list / steps / carousel / timeline
 * 拖进画布后**属性栏一个控件都没有**（list、steps 的 schema 里本来就只有那一个字段），
 * 成了填不了数据的空壳。放宽面实测 = 只多出这 4 个字段（5 条，steps / steps-vertical
 * 共用同一份 schema），其余 250+ 个数据源配置字段行为不变。
 */
const WEBSITE_UNAVAILABLE_FIELD_TYPES = new Set([
  'dataSourceInfo',
  'datasource',
  'datafield',
  'dbTable',
  'dbColumn',
  'deviceSelect',
  'deviceMultiSelect',
  'keyValueMapping',
  'action',
  'global-datasource',
]);


// 分组名已词条化（随语言变化），判断必须中英双语覆盖，否则英文态分支失效
const DATA_SOURCE_GROUP_NAMES = new Set(['数据源', 'Data Source']);
const COORD_SYSTEM_GROUP_NAMES = new Set(['坐标系', 'Coordinate System']);

export function shouldHidePropertyField(field: ConfigField): boolean {
  if (field.type && WEBSITE_UNAVAILABLE_FIELD_TYPES.has(field.type)) return true;
  return DATA_SOURCE_GROUP_NAMES.has(field.group ?? '') && field.type !== 'list-editor';
}


/* ━━━ 坐标系组专用布局（2026-10-28）━━━
 * 槽位属性（X 恒底部横轴 / Y 恒左侧纵轴）子节固定；数据属性（类目/数值）随 orientation
 * 换子节（纵向：类目=X 节、数值=Y 节；横向反之）—— 与两端渲染层 commonXAxis/commonYAxis
 * 同口径，字段永远落在「它真正作用的轴」那一节。未知键兜底追加在最后，
 * 防止未来 schema 往该组加字段时被静默吞掉。 */
const AXIS_SLOT_X_KEYS = ['showXAxis', 'xAxisName'];
const AXIS_SLOT_Y_KEYS = ['showYAxis', 'yAxisName'];
const AXIS_CAT_KEYS = ['axisLabelRotate', 'catLabelColor'];
const AXIS_VAL_KEYS = ['valueLabelColor', 'yAxisMin', 'yAxisMax', 'showSplitLine'];
// 双数值轴（涟漪散点/散点）与双类目轴（热力图）的专属键：这两类图表没有「类目↔数值」换槽
// 概念，X/Y 是同一种轴，因此各节挂各自的量程与标签色，不能套柱状图那一套（否则子节标题
// 会说「当前：类目」而实际上是数值轴 = 面板说了假话）。
const AXIS_DUAL_VALUE_X_KEYS = ['xAxisMin', 'xAxisMax', 'xAxisLabelColor', 'axisLabelRotate'];
const AXIS_DUAL_VALUE_Y_KEYS = ['yAxisMin', 'yAxisMax', 'yAxisLabelColor'];
const AXIS_DUAL_CAT_KEYS = ['axisLabelRotate', 'catLabelColor', 'showSplitLine'];

/** 该图表坐标系组的轴形态：从**声明出来的字段**推，不另立配置（少一个能写错的口子） */
function axisFormOf(fields: ConfigField[]): 'cat-value' | 'dual-cat' | 'dual-value' {
  const keys = new Set(fields.map((f) => String(f.key)));
  if (keys.has('xAxisMin') || keys.has('xAxisLabelColor')) return 'dual-value';
  if (!keys.has('yAxisMin') && !keys.has('valueLabelColor')) return 'dual-cat';
  return 'cat-value';
}

/** 子节标题：颜色与示意图轴线一一对应（X 蓝 / Y 绿 / 通用灰） */
function AxisSectionHead({ color, text }: { color: string; text: string }) {
  return (
    <Typography sx={{ fontSize: 11, fontWeight: 600, color, pb: 0.25, mt: 0.5,
      borderBottom: '1px dashed', borderColor: 'divider' }}>
      {text}
    </Typography>
  );
}

/**
 * 坐标系组 · 活的迷你坐标系预览（2026-10-28）。
 * 此前是静态示意图，与配置脱节 —— 切「横向」后示意图与真实图表正好相反，反而误导。
 * 现随配置实时重绘：方向 / 两轴显隐 / 分隔线 / 轴名 / 轴标签颜色 全部反映。
 * 注意：xAxis/yAxis 是「槽位」（X 恒为底部横轴、Y 恒为左侧纵轴），类目/数值数据随
 * orientation 换槽 —— 标签文案跟着换，与两端渲染层（commonXAxis/commonYAxis）同口径。
 * 纯示意组件，不消费任何数据、不影响真实渲染。
 */
function CoordinateSystemPreview({ config, form = 'cat-value' }: { config: Record<string, unknown>; form?: 'cat-value' | 'dual-cat' | 'dual-value' }) {
  const horizontal = form === 'cat-value' && config.orientation === 'horizontal';
  const showX = config.showXAxis !== false;
  const showY = config.showYAxis !== false;
  const showSplit = config.showSplitLine !== false;
  const legacyShared = typeof config.axisLabelColor === 'string' && config.axisLabelColor ? config.axisLabelColor : '';
  const catColor = (typeof config.catLabelColor === 'string' && config.catLabelColor) || legacyShared || '#5F5E5A';
  const valColor = (typeof config.valueLabelColor === 'string' && config.valueLabelColor) || legacyShared || '#5F5E5A';
  const xName = typeof config.xAxisName === 'string' ? config.xAxisName : '';
  const yName = typeof config.yAxisName === 'string' ? config.yAxisName : '';
  const X_C = '#185FA5';
  const Y_C = '#3B6D11';
  const BAR = '#378ADD';
  const SPLIT = '#B4B2A9';

  const xFallback = horizontal ? i18n.t('editor:configPanel.xValH')
    : form === 'dual-value' ? i18n.t('editor:configPanel.xValAxis') : form === 'dual-cat' ? i18n.t('editor:configPanel.xCatAxis') : i18n.t('editor:configPanel.xCatV');
  const yFallback = horizontal ? i18n.t('editor:configPanel.yCatH')
    : form === 'dual-value' ? i18n.t('editor:configPanel.yValAxis') : form === 'dual-cat' ? i18n.t('editor:configPanel.yCatAxis') : i18n.t('editor:configPanel.yValV');
  const xLabel = xName ? `X · ${xName}` : xFallback;
  const yLabel = yName ? `Y · ${yName}` : yFallback;

  const bars = horizontal
    ? [70, 110, 150].map((w, i) => (
        <rect key={`b${i}`} x={40} y={34 + i * 32} width={w} height={18} fill={BAR} />
      ))
    : [50, 82, 36, 96].map((h, i) => (
        <rect key={`b${i}`} x={60 + i * 44} y={120 - h} width={24} height={h} fill={BAR} />
      ));

  // 分隔线画在数值轴上（垂直模式 = 横线；横向模式 = 竖线），与两端渲染层同口径
  const splitLines = horizontal
    ? [90, 140, 190, 240].map((x) => (
        <line key={`s${x}`} x1={x} y1={24} x2={x} y2={126} stroke={SPLIT} strokeWidth={0.6} strokeDasharray="3 3" />
      ))
    : [30, 60, 90].map((y) => (
        <line key={`s${y}`} x1={34} y1={y} x2={264} y2={y} stroke={SPLIT} strokeWidth={0.6} strokeDasharray="3 3" />
      ));

  return (
    <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1, p: 0.75, bgcolor: 'action.hover' }}>
      <svg width="100%" height="150" viewBox="0 0 300 150" role="img" aria-label={i18n.t('editor:configPanel.axisPreviewAria')}>
        {showSplit && splitLines}
        {bars}
        {horizontal ? (
          <>
            {showY && <line x1={40} y1={24} x2={40} y2={126} stroke={Y_C} strokeWidth={1.5} />}
            {showX && <line x1={40} y1={126} x2={270} y2={126} stroke={X_C} strokeWidth={1.5} />}
            {showY && <text x={16} y={75} fontSize={10} fill={catColor} textAnchor="middle" transform="rotate(-90 16 75)">{yLabel}</text>}
            {showX && <text x={155} y={141} fontSize={10} fill={valColor} textAnchor="middle">{xLabel}</text>}
          </>
        ) : (
          <>
            {showX && <line x1={34} y1={120} x2={264} y2={120} stroke={X_C} strokeWidth={1.5} />}
            {showY && <line x1={34} y1={14} x2={34} y2={120} stroke={Y_C} strokeWidth={1.5} />}
            {showX && <text x={149} y={135} fontSize={10} fill={catColor} textAnchor="middle">{xLabel}</text>}
            {showY && <text x={16} y={67} fontSize={10} fill={valColor} textAnchor="middle" transform="rotate(-90 16 67)">{yLabel}</text>}
          </>
        )}
        {!showX && !showY && (
          <text x={150} y={70} fontSize={11} fill="#A32D2D" textAnchor="middle">{i18n.t('editor:configPanel.bothAxesHidden')}</text>
        )}
      </svg>
    </Box>
  );
}

/** 坐标系组专用布局：活示意图 + X 轴 / Y 轴 两子节。
 *  子节标题带「当前：类目/数值」动态后缀；数据属性（旋转/标签色/最值/分隔线）
 *  随 orientation 动态归属到它真正作用的轴那一节。 */
function CoordinateAxisSection({ config, fields, renderField }: {
  config: Record<string, unknown>;
  fields: ConfigField[];
  renderField: (field: ConfigField) => ReactNode;
}) {
  const form = axisFormOf(fields);
  const horizontal = form === 'cat-value' && config.orientation === 'horizontal';
  const byKey = (key: string) => fields.find((f) => f.key === key);
  const xKeys = form === 'dual-value' ? [...AXIS_SLOT_X_KEYS, ...AXIS_DUAL_VALUE_X_KEYS]
    : form === 'dual-cat' ? [...AXIS_SLOT_X_KEYS, ...AXIS_DUAL_CAT_KEYS]
    : horizontal ? [...AXIS_SLOT_X_KEYS, ...AXIS_VAL_KEYS] : [...AXIS_SLOT_X_KEYS, ...AXIS_CAT_KEYS];
  const yKeys = form === 'dual-value' ? [...AXIS_SLOT_Y_KEYS, ...AXIS_DUAL_VALUE_Y_KEYS]
    : form === 'dual-cat' ? [...AXIS_SLOT_Y_KEYS]
    : horizontal ? [...AXIS_SLOT_Y_KEYS, ...AXIS_CAT_KEYS] : [...AXIS_SLOT_Y_KEYS, ...AXIS_VAL_KEYS];
  const covered = [...xKeys, ...yKeys];
  const leftover = fields.filter((f) => !covered.includes(f.key));
  const renderKeys = (keys: string[]) => keys.map((k) => {
    const f = byKey(k);
    return f ? renderField(f) : null;
  });
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pt: 0.5, px: 0.25 }}>
      <CoordinateSystemPreview config={config} form={form} />
      <AxisSectionHead color="#185FA5" text={i18n.t('editor:configPanel.xAxisHead', { kind: i18n.t(form === 'dual-value' || horizontal ? 'editor:configPanel.kindValue' : 'editor:configPanel.kindCategory') })} />
      {renderKeys(xKeys)}
      <AxisSectionHead color="#3B6D11" text={i18n.t('editor:configPanel.yAxisHead', { kind: i18n.t(form === 'dual-cat' || horizontal ? 'editor:configPanel.kindCategory' : 'editor:configPanel.kindValue') })} />
      {renderKeys(yKeys)}
      {leftover.map(renderField)}
    </Box>
  );
}


export const ComponentConfigPanel = memo(function ComponentConfigPanel({ component }: { component: SceneComponent }) {
  const updateComponentConfig = useEditorStore((s) => s.updateComponentConfig);
  const updateComponent = useEditorStore((s) => s.updateComponent);
  const updateComponentTransform = useEditorStore((s) => s.updateComponentTransform);
  const allComponents = useEditorStore((s) => s.components);
  const definition = componentRegistry.get(component.type);
  // 属性栏必须显示“实际生效值”，不是稀疏 raw config。写入仍只 patch 用户改的键，
  // 保留“清空 = 跟随默认”；读取经统一 resolver 看得到 defaultConfig/legacy/类型归一。
  const resolvedConfig = useMemo(
    () => resolveComponentConfigForDefinition(definition, component.config),
    [definition, component.config],
  );

  const handleChange = useCallback(
    (key: string, value: unknown) => {
      const patch: Record<string, unknown> = { [key]: value };

      // productCode 变更联动：清除旧 deviceId，更新组件名称
      if (key === 'productCode' && value !== component.config.productCode) {
        patch.deviceId = '';
        const product = useDeviceStore.getState().getProduct(value as string);
        if (product) {
          updateComponent(component.id, { name: product.productName });
        }
      }

      // progress 切到圆形联动改框：线性默认框 280×20 会把圆压扁（factor=min(w/80,h/80)=0.25→20px）。
      // 框改成方形，边长 = clamp(max(w,h), circleSize, circleSize×2)：缩放系数恰落在 [1,2]
      // （progressCircleFit 的 max），圆正好铺满方框、无多余留白。圆环直径范围 40~200（面板同款夹取）。
      if (component.type === 'progress' && key === 'shape' && value === 'circle' && component.config.shape !== 'circle') {
        const t = component.transform;
        const circleSize = Math.min(Math.max(Number(component.config.circleSize ?? 80), 40), 200);
        const side = Math.round(Math.min(Math.max(Math.max(t.width, t.height), circleSize), circleSize * 2));
        if (Math.round(t.width) !== side || Math.round(t.height) !== side) {
          updateComponentTransform(component.id, { width: side, height: side });
        }
      }

      updateComponentConfig(component.id, patch);
    },
    [component.id, component.type, component.config, component.transform, updateComponentConfig, updateComponent, updateComponentTransform],
  );

  const schema = definition?.configSchema || [];

  // 网站编辑器不再提供数据源相关字段（含"全局数据源"下拉、"数据模式/静态数据/接口读取"等），
  // 直接过滤，属性面板不再出现"数据源"分组/字段，界面更简洁。数据源改由系统设置统一管理。
  //
  // ⚠️ 但这条"整组过滤"误伤过内容字段：「数据源」组里混着两类完全不同的东西 ——
  // ⚠️ 判据单独抽成一个导出纯函数，属性栏与契约测试共用同一份 —— 测试里手抄一份口径
  //    的话，面板改了、测试照样绿（这种假绿在别处已经踩过）。
  // ① 数据源配置（dataMode / api* / dataSourceId …）→ 按上面的决策，网站编辑器一律不提供；
  // ② 结构内容编辑器（type `list-editor` 的 list.items / carousel.slides / steps.steps /
  //    timeline.items）→ 它**不是数据源配置，是用户要填的内容本身**，itemFields 里的文本/图标
  //    全是内容。整组过滤的结果是这 4 个组件拖出来后属性栏一个控件都没有（list / steps 的
  //    schema 里就只有这一个字段），成了填不了数据的空壳。
  // 所以只放行 `list-editor` 这一种，① 一个不放。改动面实测 = 多出 4 个字段，
  // 全仓库 group=「数据源」的其余 250+ 个字段行为不变。
  const groups = new Map<string, ConfigField[]>();
  schema.forEach((field) => {
    // 「数据源」组整组过滤，但**结构内容编辑器例外**（见上方注释）——
    // 它是内容不是数据源配置，被一起滤掉等于组件没法填数据。
    if (shouldHidePropertyField(field)) return; // 判据唯一真源：文件顶部的纯函数
    const group = field.group || i18n.t('editor:configPanel.generalGroup');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(field);
  });

  if (schema.length === 0) return null;

  // 核心分组默认展开（组数 >3 时仅展开这些，其余折叠）
  const PRIORITY_GROUPS = new Set([
    '内容', '排版', '颜色', '动画',  // 基础分组
    '面板', '数据源', '面板样式',  // 内容面板核心分组
    '类型选择',  // 折线图预设类型选择器（最重要）
    '基础', '线条样式', '数据点', '轴配置', '交互', '主题',  // 折线图核心分组
    // 图表（柱状图等直角坐标图）按「图表认知模型」分组：数据 / 坐标系 / 系列与对比 / 视觉样式 / 辅助元素 / 主题与动效
    '数据', '坐标系', '坐标轴', '系列与对比', '视觉样式', '辅助元素', '主题与动效',
    '数据源', '样式',  // 其他图表常用分组
    // 图表「形态类」分组（2026-10-29 补）：这几组装的是该图表区别于其它图的独有几何/语义
    // （饼图内外半径与玫瑰图、散点符号、雷达网格、折线极坐标与 Dataset…），
    // 不在白名单就会被默认折叠 —— 面板「加了但用户永远看不到」等于没加。
    '形态', '符号', '网格与轴名', '系列样式', '极坐标', 'Dataset', 'Sparkline',
    'API 配置', '表单字段', 'UI 样式', '注册后行为',  // 认证表单基础分组
    'SSO 配置', 'Token 交换', '认证联动', '登录后行为', 'OAuth 配置',  // SSO/OAuth 基础分组
    'API Key 配置', '基本配置', '行为',  // API Key / LogoutButton 基础分组
    '未登录内容', '门禁行为', '认证校验', '联动配置',  // AuthGuard 分组
    '高级配置', '端点配置', '响应字段映射', 'Token 存储配置', 'Token 刷新配置',  // LoginForm 高级分组
    '自定义请求头（多租户等）', '动态表单参数',  // LoginForm 高级分组
    '快速开始', '表单配置', '高级选项',  // RegisterForm 分组
    '显示选项', '动态展示配置（从缓存键映射）',  // UserProfile 分组
    '分页',  // 表格：分页是表格的启动项，分页开关 + 每页条数 + 分页栏外观都在这组
    // 日历：只默认展开「单元格」—— 那是「点画布某天 → 配这一天」的联动核心，
    // 内容/网格/日期配色是低频调整项，折叠起来面板才看得完（2026-10-06）
    '单元格',
  ]);
  // 分组名已词条化（group 随语言返回译文），白名单必须同时覆盖英文值，否则英文态全部默认折叠
  const PRIORITY_GROUPS_EN = new Set([
    'Content', 'Typography', 'Color', 'Animation', 'Panel', 'Data Source', 'Panel Style',
    'Type Selection', 'Basic', 'Line Style', 'Data Points', 'Axis Config', 'Interaction', 'Theme',
    'Data', 'Coordinate System', 'Axes', 'Series & Comparison', 'Visual Style', 'Auxiliary Elements',
    'Theme & Motion', 'Style', 'Shape', 'Symbol', 'Grid & Axis Names', 'Series Style', 'Polar',
    'Dataset', 'Sparkline', 'API Configuration', 'Form Fields', 'UI Style', 'Post-Registration Behavior',
    'SSO Configuration', 'Token Exchange', 'Authentication Linkage', 'Post-Login Behavior',
    'OAuth Configuration', 'API Key Configuration', 'Basic Settings', 'Behavior',
    'Not Logged In Content', 'Gate Behavior', 'Authentication Verification', 'Linkage Configuration',
    'Advanced Configuration', 'Endpoint Config', 'Response Field Mapping', 'Token Storage Config',
    'Token Refresh Config', 'Custom headers (multi-tenant etc.)', 'Dynamic Form Params',
    'Quick Start', 'Form Configuration', 'Advanced Options', 'Show Options',
    'Dynamic display configuration (mapped from a cache key)', 'Pagination', 'Cells',
  ]);

  const renderField = (field: ConfigField) => (
    <SchemaFieldRow
      key={field.key}
      field={field}
      value={resolveConfigFieldValue(resolvedConfig, field)}
      onChange={handleChange}
      config={resolvedConfig}
      allComponents={allComponents}
      componentId={component.id}
    />
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      {Array.from(groups.entries()).map(([group, fields]) => (
        <CollapsibleSection key={group} title={group} defaultExpanded={groups.size <= 3 || PRIORITY_GROUPS.has(group) || PRIORITY_GROUPS_EN.has(group)}>
          {COORD_SYSTEM_GROUP_NAMES.has(group) ? (
            <CoordinateAxisSection
              config={component.config}
              fields={fields}
              renderField={renderField}
            />
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, pt: 0.5, px: 0.25 }}>
              {fields.map(renderField)}
            </Box>
          )}
        </CollapsibleSection>
      ))}

      {/* ━━━ 喷雾控制工具栏专属：动态传感器喷雾参数配置面板（协议0614） ━━━ */}
      {component.type === 'industrial-spray-control-toolbar' && (
        <SensorSprayConfigSection
          mainControllerIds={(component.config.selectedDeviceIds as string[]) ?? []}
          config={component.config}
          onChange={handleChange}
        />
      )}
    </Box>
  );
});
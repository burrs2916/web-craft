import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { DATAV_DECO_META, datavTypeOf, datavStrokeWidthSupported } from "../data/datavDecor";

/** 注册 datav 装饰组件（元数据唯一来源：editor/data/datavDecor.ts）。 */
export function registerDatavDecorations(): void {
  for (const meta of DATAV_DECO_META) {
      const colorSchema: any[] = [
        { key: "color1", label: i18n.t("editor:datavDecorations.label_主色_1"), type: "color", group: i18n.t("editor:datavDecorations.group_样式_10") },
        /* 装饰 8（缠枝纹饰带 CurlingBranchBand）与 10（雕花边框 CarvedFrameDeco10）
           渲染端只消费 color1 —— 不再暴露改不动画面的「副色」假字段（诚实性扫描实证） */
        ...(meta.idx === 8 || meta.idx === 10
          ? []
          : [{ key: "color2", label: i18n.t("editor:datavDecorations.label_副色_2"), type: "color", group: i18n.t("editor:datavDecorations.group_样式_11") }]),
      ];
    const schema: any[] = [
      ...colorSchema,
      { key: "opacity", label: i18n.t("editor:datavDecorations.label_透明度_3"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:datavDecorations.group_样式_12") },
    ];
    if (datavStrokeWidthSupported("decoration", meta.idx)) {
      schema.push({ key: "strokeWidth", label: i18n.t("editor:datavDecorations.label_线条粗细_4"), type: "slider", min: 0.5, max: 100, step: 2, group: i18n.t("editor:datavDecorations.group_样式_13") });
    }
    if (meta.hasReverse) schema.push({ key: "reverse", label: i18n.t("editor:datavDecorations.label_反转方向_5"), type: "toggle", group: i18n.t("editor:datavDecorations.group_布局_14") });
    if (meta.hasDur) schema.push({ key: "dur", label: i18n.t("editor:datavDecorations.label_动画时长_秒_6"), type: "number", min: 0.5, step: 0.5, group: i18n.t("editor:datavDecorations.group_动画_15") });
    if (meta.hasScanDur) {
      schema.push({ key: "scanDur", label: i18n.t("editor:datavDecorations.label_扫描时长_秒_7"), type: "number", min: 0.5, step: 0.5, group: i18n.t("editor:datavDecorations.group_动画_16") });
      schema.push({ key: "haloDur", label: i18n.t("editor:datavDecorations.label_光晕时长_秒_8"), type: "number", min: 0.5, step: 0.5, group: i18n.t("editor:datavDecorations.group_动画_17") });
    }
    schema.push({ key: "borderRadius", label: i18n.t("editor:datavDecorations.label_圆角_9"), type: "number", min: 0, max: 40, step: 1, group: i18n.t("editor:datavDecorations.group_布局_18") });

    const defaultConfig: Record<string, any> = {
      datavKind: "decoration",
      datavIndex: meta.idx,
      opacity: 1,
      strokeWidth: 1,
      borderRadius: 0,
      reverse: false,
      dur: meta.durDefault ?? 3,
    };
    /* 写入 color1/color2 */
    defaultConfig.color1 = meta.defaultColors[0];
    defaultConfig.color2 = meta.defaultColors[1];
    if (meta.hasScanDur) {
      defaultConfig.scanDur = 3;
      defaultConfig.haloDur = 2;
    }

    componentRegistry.register({
      type: datavTypeOf("decoration", meta.idx),
      name: meta.name,
      icon: meta.icon,
      description: meta.desc,
      category: "ccat_decoration",
      version: "1.0.0",
      builtIn: true,
      enabled: true,
      defaultSize: meta.defaultSize,
      minSize: meta.minSize,
      defaultConfig,
      capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
      renderer: lazy(() => import("../renderers/DataVRenderer").then(m => ({ default: m.DataVRenderer }))),
      configSchema: schema,
    });
  }
}
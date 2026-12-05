import type { ComponentDefinition, RendererLoader, ConfigField } from "../types/editor";
import { DATA_CONFIG_DEFAULTS, DATA_CONFIG_SCHEMA } from "./dataConfigMixin";
import { TYPE_NO_PINS } from "./typeNoPins";

/**
 * 该组件是否使用「通用数据源分组」——**必须由组件显式声明**（`dataConfigMixin: true`）。
 *
 * 历史：这里曾按"类目前缀 + 跳过名单"启发式注入，于是 32 个组件被塞进通用数据源分组，
 * 其中 29 个组件的产物对该组任何字段都**毫无反应**（属性栏出现整组 9~10 条死控件，
 * 用户改了配置却什么也不会发生）。判断"某组件是否消费这组字段"没有可靠的静态依据，
 * 那就不要猜：想用就显式声明，不想用就什么都不用写。
 */
function shouldInjectDataConfig(def: ComponentDefinition): boolean {
  return def.dataConfigMixin === true;
}

class ComponentRegistryImpl {
  private definitions = new Map<string, ComponentDefinition>();
  private iconOverrides = new Map<string, string>();
  /**
   * 类型编号发号器（表外新类型的兜底序号）。
   * 表内类型一律用 TYPE_NO_PINS 的固定编号（终身不变、与注册顺序无关）；
   * 表外新类型从 max(pins) + 1 起追加，追加后须补进锚点表（有测试强制）。
   */
  private typeSeq = Math.max(...Object.values(TYPE_NO_PINS), 0);
  /**
   * 运行期编号登记（表外类型专用）：unregister 会把定义从 definitions 删除，
   * 若只认 existing.typeNo，插件"卸载→重装"就会拿到新号（违反"一旦设定就固定"）。
   * 本表不随 unregister 清除，重注册沿用原号。
   */
  private typeNoAssignments = new Map<string, number>();

  /** 类型编号裁决：锚点表 > 运行期登记 > 发新号（发号即登记） */
  private assignTypeNo(type: string): number {
    const pinned = TYPE_NO_PINS[type];
    if (pinned) return pinned;
    const kept = this.typeNoAssignments.get(type);
    if (kept) return kept;
    const no = ++this.typeSeq;
    this.typeNoAssignments.set(type, no);
    return no;
  }

  register(definition: ComponentDefinition): void {
    const existing = this.definitions.get(definition.type);
    if (existing) {
      console.warn(`[ComponentRegistry] Component type "${definition.type}" is already registered, overwriting.`);
    }

    // ── 按需注入统一数据配置（布局/装饰/纯展示组件不注入）──
    const dataCapable = shouldInjectDataConfig(definition);
    // 1. defaultConfig: mixin 默认值铺底，组件自有字段优先（不覆盖）
    const mergedDefaultConfig: Record<string, unknown> = dataCapable
      ? { ...DATA_CONFIG_DEFAULTS, ...definition.defaultConfig }
      : definition.defaultConfig;

    // 2. configSchema: 组件已有 schema 在前，mixin schema 按 key 去重后追加
    const existingSchemaKeys = new Set(
      (definition.configSchema ?? []).map((f) => f.key),
    );
    const additionalDataSchema: ConfigField[] = dataCapable
      ? DATA_CONFIG_SCHEMA.filter((f) => !existingSchemaKeys.has(f.key))
      : [];
    const mergedConfigSchema: ConfigField[] = [
      ...(definition.configSchema ?? []),
      ...additionalDataSchema,
    ];

    const merged: ComponentDefinition = {
      ...definition,
      // 类型固定编号：锚点表优先（终身不变），运行期登记次之（防 unregister 丢号），最后发新号
      typeNo: this.assignTypeNo(definition.type),
      defaultConfig: mergedDefaultConfig,
      configSchema: mergedConfigSchema,
    };

    this.definitions.set(definition.type, merged);
  }

  unregister(type: string): boolean {
    this.iconOverrides.delete(type);
    return this.definitions.delete(type);
  }

  get(type: string): ComponentDefinition | undefined {
    return this.definitions.get(type);
  }

  getEffectiveIcon(type: string): string | undefined {
    const def = this.definitions.get(type);
    if (!def) return undefined;
    return this.iconOverrides.get(type) ?? def.icon;
  }

  setIconOverride(type: string, icon: string | null | undefined): void {
    if (icon == null || icon === "") {
      this.iconOverrides.delete(type);
    } else {
      this.iconOverrides.set(type, icon);
    }
  }

  getIconOverride(type: string): string | undefined {
    return this.iconOverrides.get(type);
  }

  getAll(): ComponentDefinition[] {
    return Array.from(this.definitions.values());
  }

  getByCategory(category: string): ComponentDefinition[] {
    return this.getAll().filter((d) => d.category === category);
  }

  getCategories(): string[] {
    const categories = new Set<string>();
    this.definitions.forEach((d) => categories.add(d.category));
    return Array.from(categories);
  }

  has(type: string): boolean {
    return this.definitions.has(type);
  }

  async loadRenderer(type: string): Promise<React.ComponentType<any> | null> {
    const def = this.definitions.get(type);
    if (!def) return null;
    if (def.renderer.cached) return def.renderer.cached;
    try {
      const mod = await def.renderer.loader();
      def.renderer.cached = mod.default;
      return mod.default;
    } catch (err) {
      console.error(`[ComponentRegistry] Failed to load renderer for "${type}":`, err);
      return null;
    }
  }

  getEnabled(): ComponentDefinition[] {
    return this.getAll().filter((d) => d.enabled !== false);
  }
}

export const componentRegistry = new ComponentRegistryImpl();

export const lazy = (loader: RendererLoader): ComponentDefinition["renderer"] => ({
  loader,
});

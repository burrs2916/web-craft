import i18n from "../../core/i18n";
import type { DataSourceAdapter } from "../adapters/types";
import type { DataSourceType } from "../../types/dataSource";
import { adapterRegistry } from "../adapters/registry";

export interface DataSourcePlugin {
  name: string;
  version: string;
  type: DataSourceType;
  description?: string;
  adapter: DataSourceAdapter;
  initialize?(): void;
  destroy?(): void;
}

class PluginManager {
  private plugins: Map<string, DataSourcePlugin> = new Map();

  register(plugin: DataSourcePlugin): void {
    if (this.plugins.has(plugin.name)) {
      console.warn(i18n.t(`datasource:index.t_1`, { p0: plugin.name }));
      this.unregister(plugin.name);
    }

    adapterRegistry.registerFactory(plugin.type, () => plugin.adapter);

    plugin.initialize?.();

    this.plugins.set(plugin.name, plugin);
    console.log(i18n.t(`datasource:index.t_2`, { p0: plugin.name, p1: plugin.version, p2: plugin.type }));
  }

  unregister(name: string): void {
    const plugin = this.plugins.get(name);
    if (plugin) {
      plugin.destroy?.();
      this.plugins.delete(name);
    }
  }

  getPlugin(name: string): DataSourcePlugin | undefined {
    return this.plugins.get(name);
  }

  getAllPlugins(): DataSourcePlugin[] {
    return Array.from(this.plugins.values());
  }

  getPluginsByType(type: DataSourceType): DataSourcePlugin[] {
    return Array.from(this.plugins.values()).filter((p) => p.type === type);
  }
}

export const pluginManager = new PluginManager();

import i18n from "../core/i18n";
export type MapLibraryType = "cad" | "tile" | "blueprint" | "globe" | "heatmap";

export type MapLibraryStatus = "draft" | "published" | "archived";

export interface MapLibraryBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MapLibrary {
  id: string;
  name: string;
  description?: string;
  mapType: MapLibraryType;
  dataDir?: string;
  sourceFile?: string;
  sourceFormat?: string;
  cadbinPath?: string;
  coordinateSystem: string;
  targetCrs: string;
  bounds?: string;
  layers?: string;
  entityCount: number;
  metadata?: string;
  thumbnail?: string;
  groupId?: string;
  status: MapLibraryStatus;
  publishedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface MapLibraryGroup {
  id: string;
  name: string;
  description?: string;
  mapType: MapLibraryType;
  parentId?: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export const MAP_LIBRARY_TYPE_LABELS: Record<MapLibraryType, string> = {
  cad: i18n.t("types:mapLibrary.cad_1"),
  tile: i18n.t("types:mapLibrary.tile_2"),
  blueprint: i18n.t("types:mapLibrary.blueprint_3"),
  globe: i18n.t("types:mapLibrary.globe_4"),
  heatmap: i18n.t("types:mapLibrary.heatmap_5"),
};

export const MAP_LIBRARY_TYPE_ICONS: Record<MapLibraryType, string> = {
  cad: "architecture",
  tile: "map",
  blueprint: "wallpaper",
  globe: "public",
  heatmap: "whatshot",
};

export const MAP_LIBRARY_STATUS_LABELS: Record<MapLibraryStatus, string> = {
  draft: i18n.t("types:mapLibrary.draft_6"),
  published: i18n.t("types:mapLibrary.published_7"),
  archived: i18n.t("types:mapLibrary.archived_8"),
};

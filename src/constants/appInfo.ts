import i18n from "../core/i18n";
import pkg from "../../package.json";

/** 应用基础信息（关于 / 帮助页复用，避免命名漂移） */
export const APP_NAME = i18n.t("constants:appInfo.s_1");
export const APP_SHORT_NAME = "EdgeView";
export const APP_VERSION = pkg.version;
export const APP_DESCRIPTION =
  i18n.t("constants:appInfo.s_2");

/** 技术架构（关于页展示） */
export const APP_TECH: string[] = [
  i18n.t("constants:appInfo.s_3"),
  "React 18 + TypeScript",
  i18n.t("constants:appInfo.s_4"),
  i18n.t("constants:appInfo.s_5"),
  i18n.t("constants:appInfo.s_6"),
  i18n.t("constants:appInfo.s_7"),
];

/** 核心能力（关于页展示） */
export const APP_CAPABILITIES: string[] = [
  i18n.t("constants:appInfo.s_8"),
  i18n.t("constants:appInfo.s_9"),
  i18n.t("constants:appInfo.s_10"),
  i18n.t("constants:appInfo.s_11"),
  i18n.t("constants:appInfo.s_12"),
  i18n.t("constants:appInfo.s_13"),
  i18n.t("constants:appInfo.s_14"),
  i18n.t("constants:appInfo.s_15"),
];

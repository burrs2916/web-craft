import i18n from "../../core/i18n";
/**
 * 弹出框 / 抽屉的「表单字段」配置口径 —— 三处共用（编辑区 ModalRenderer、发布端 modal.ts / drawer.ts）。
 *
 * 为什么不各写一份：改之前 `String(raw).trim().startsWith("[")` + `JSON.parse` 这段
 * 在三个文件里各抄了一遍，字段一多就必然漂移（谁加个 `options` 另一个人忘了）。
 *
 * 现在配置形态是**对象数组**（属性栏的 list-editor 写出来的），但老配置里存的是
 * JSON 字符串 —— `parseModalFormFields` 两种都吃，所以老页面零回归。
 */

export interface ModalFormField {
  name: string;
  label: string;
  /** text | password | email | number | textarea | select | checkbox | switch | slider | date | time | file */
  type: string;
  placeholder?: string;
  required?: boolean;
  /** 下拉/多选的候选值 */
  options?: string[];
  /** 动态数据绑定（预留）— 格式: { source: "dataSourceId", field: "fieldName" } */
  dataBinding?: { source: string; field: string } | null;
}

/** 弹窗表单可用的控件类型（属性栏下拉候选 = 这份，两端口径同源） */
export const MODAL_FORM_FIELD_TYPES: Array<{ label: string; value: string }> = [
  { label: i18n.t("editor:modalFormFields.label_1"), value: "text" },
  { label: i18n.t("editor:modalFormFields.label_2"), value: "textarea" },
  { label: i18n.t("editor:modalFormFields.label_3"), value: "password" },
  { label: i18n.t("editor:modalFormFields.label_4"), value: "email" },
  { label: i18n.t("editor:modalFormFields.label_5"), value: "number" },
  { label: i18n.t("editor:modalFormFields.label_6"), value: "select" },
  { label: i18n.t("editor:modalFormFields.label_7"), value: "checkbox" },
  { label: i18n.t("editor:modalFormFields.label_8"), value: "switch" },
  { label: i18n.t("editor:modalFormFields.label_9"), value: "slider" },
  { label: i18n.t("editor:modalFormFields.label_10"), value: "date" },
  { label: i18n.t("editor:modalFormFields.label_11"), value: "time" },
  { label: i18n.t("editor:modalFormFields.label_12"), value: "file" },
];

/** 下拉/多选才需要「候选值」，其余控件类型藏掉这个字段（面板别留用不上的输入框） */
export function modalFieldNeedsOptions(type: unknown): boolean {
  const t = String(type ?? "text");
  return t === "select" || t === "checkbox";
}

function toFormField(raw: unknown): ModalFormField | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.name !== "string" || !f.name.trim()) return null;
  return {
    name: String(f.name ?? ""),
    label: String(f.label ?? ""),
    type: String(f.type ?? "text"),
    placeholder: f.placeholder ? String(f.placeholder) : undefined,
    required: f.required === true,
    options: Array.isArray(f.options) ? f.options.map(String) : undefined,
    dataBinding:
      f.dataBinding && typeof f.dataBinding === "object"
        ? {
          source: String((f.dataBinding as Record<string, unknown>).source ?? ""),
          field: String((f.dataBinding as Record<string, unknown>).field ?? ""),
        }
        : null,
  };
}

/**
 * 解析表单字段配置：对象数组 / JSON 字符串数组都吃；无法解析时返回空数组
 * （由调用方决定要不要落默认字段 —— 编辑区要落占位，发布端 form 档也要落）。
 */
export function parseModalFormFields(raw: unknown): ModalFormField[] {
  let parsed: unknown = raw;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!trimmed.startsWith("[")) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: ModalFormField[] = [];
  for (const item of parsed) {
    const f = toFormField(item);
    if (f) out.push(f);
  }
  return out;
}

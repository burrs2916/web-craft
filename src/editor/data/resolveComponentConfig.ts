/**
 * Resolved component config — ONE read-side truth for panel / canvas / codegen / Agent API.
 *
 * Raw `component.config` is a sparse persistence format: a key may be absent
 * because it was created before the field existed, because an Agent patched
 * only one key, or because the user cleared it to mean "follow default".
 * Every consumer used to invent its own `?? fallback`, so the same component
 * could show one thing in the property panel, another on the canvas and a
 * third one in the published artifact.
 *
 * This module resolves a raw config into the effective values every reader
 * must see. It is READ-ONLY: the resolved object is never written back to the
 * scene, otherwise "unset = follow default" would be destroyed.
 *
 * Resolution order (deliberately fixed):
 *   1. component defaultConfig (deep-cloned)
 *   2. current raw key, unless nil and the field has no null option/default
 *   3. legacyKey / legacyParse
 *   4. configSchema[].defaultValue
 *   5. field-type normalization (select / number / toggle)
 * Unknown raw keys are preserved so plugin-authored configs are not lost.
 */
import type { ComponentDefinition, ConfigField } from "../../types/editor";
import { componentRegistry } from "../registryCore";
import { resolveSelectValue, readTriState } from "./fieldSelect";

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneValue(item)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = cloneValue(item);
    }
    return out as T;
  }
  return value;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function allowsNull(field: ConfigField | undefined): boolean {
  if (!field) return false;
  if (field.defaultValue === null) return true;
  return (field.options ?? []).some((opt) => opt.value === null);
}

function normalizeFieldValue(field: ConfigField | undefined, value: unknown): unknown {
  if (value === undefined) return undefined;
  if (!field) return value;
  if (field.type === "select" && field.options && field.options.length > 0) {
    return resolveSelectValue(field, value);
  }
  if (field.type === "number" || field.type === "slider") {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  if (field.type === "toggle") {
    const tri = readTriState(value);
    return tri === null ? value : tri;
  }
  return value;
}

/** Resolve against an already-loaded component definition. */
export function resolveComponentConfigForDefinition(
  definition: ComponentDefinition | undefined,
  rawConfig: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const raw = rawConfig ?? {};
  if (!definition) return cloneValue(raw);

  const out: Record<string, unknown> = {};
  const defaults = (definition.defaultConfig ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(defaults)) out[key] = cloneValue(value);

  const fields = (definition.configSchema ?? []) as ConfigField[];
  const handled = new Set<string>();

  for (const field of fields) {
    const key = field.key;
    if (!key || handled.has(key)) continue;
    handled.add(key);

    let chosen: unknown;
    let found = false;
    if (hasOwn(raw, key)) {
      const value = raw[key];
      if (value !== undefined && (value !== null || allowsNull(field))) {
        chosen = value;
        found = true;
      }
    }
    if (!found && field.legacyKey && hasOwn(raw, field.legacyKey)) {
      const legacy = raw[field.legacyKey];
      if (legacy !== undefined && (legacy !== null || allowsNull(field))) {
        chosen = field.legacyParse ? field.legacyParse(legacy) : legacy;
        found = true;
      }
    }
    if (!found && field.defaultValue !== undefined) {
      chosen = field.defaultValue;
      found = true;
    }
    if (!found && hasOwn(defaults, key)) {
      chosen = defaults[key];
      found = true;
    }

    if (found) out[key] = normalizeFieldValue(field, cloneValue(chosen));
    else delete out[key];
  }

  // Preserve plugin / historical keys not declared in this definition.
  for (const [key, value] of Object.entries(raw)) {
    if (!handled.has(key)) out[key] = cloneValue(value);
  }
  return out;
}

/**
 * Resolve by component type. If the registry has not been populated yet
 * (standalone codegen process), this degrades to a raw clone rather than
 * throwing — published bytes stay identical to the pre-resolver behavior.
 */
export function resolveComponentConfig(
  type: string,
  rawConfig: Record<string, unknown> | undefined,
): Record<string, unknown> {
  return resolveComponentConfigForDefinition(componentRegistry.get(type), rawConfig);
}

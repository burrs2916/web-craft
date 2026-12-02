// @vitest-environment jsdom
/**
 * 认证组件组 × 静态站：画布预览层降级门禁（withStaticSiteAuthGate）parity 锁。
 *
 * 锁的是什么：**画布预览 = 发布产物** —— 产物端 8 个认证组件 codegen 已降级为
 * 停用态 + 说明条（staticSiteDegrade.test.ts 锁），画布预览此前没有感知，用户在
 * 画布上看到"可用"的登录表单还会误发请求。本文件锁三层一致：
 *   1. 显式 static → 门禁生效（弱化 + 停用胶囊）；
 *   2. 显式 dynamic → 直通（不降级）；
 *   3. auto 推断 → 与产物 globalConfig 同一推断函数：场景含认证组件即推断
 *      dynamic，门禁不误伤；纯静态场景推断 static，门禁生效。
 *
 * 注意：必须走 jsdom + createRoot 真渲染 —— renderToStaticMarkup 下 zustand 的
 * getServerSnapshot 返回初始 state，setState 后的口径测不了（会得出假阴性）。
 */
import { describe, test, expect, afterEach } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";
import { useEditorStore } from "../../store/editorStore";
import type { ComponentRendererProps } from "../../types/editor";

function DummyRenderer(_props: ComponentRendererProps) {
  return <div>认证组件本体</div>;
}

const Gate = withStaticSiteAuthGate(DummyRenderer);
const gateProps = { config: {}, componentId: "t1" } as const;

let currentRoot: ReturnType<typeof createRoot> | null = null;

function setSiteMode(mode: "static" | "dynamic" | "auto", withAuthComponent = false) {
  useEditorStore.setState({
    apiConfig: { baseUrl: "", authEnabled: false, siteMode: mode },
    components: withAuthComponent
      ? [{ id: "c1", type: "auth-login-form", name: "登录表单", config: {} }]
      : [],
    dataSources: [],
    views: [],
    globalComponents: [],
  } as never);
}

function renderGate(): string {
  const host = document.createElement("div");
  document.body.appendChild(host);
  currentRoot = createRoot(host);
  let html = "";
  act(() => {
    currentRoot!.render(<Gate {...gateProps} />);
  });
  html = host.innerHTML;
  return html;
}

describe("画布预览层 × 静态站认证门禁", () => {
  afterEach(() => {
    if (currentRoot) {
      act(() => currentRoot!.unmount());
      currentRoot = null;
    }
    document.body.innerHTML = "";
    useEditorStore.setState({ apiConfig: undefined, components: [], dataSources: [], views: [], globalComponents: [] } as never);
  });

  test("显式 static：弱化呈现 + 停用胶囊 + 交互拦截（与产物说明条同文案口径）", () => {
    setSiteMode("static");
    const html = renderGate();
    expect(html).toContain("静态站 · 认证功能已停用");
    expect(html).toContain("认证组件本体");
    expect(html).toContain("opacity:0.4");
    expect(html).toContain("pointer-events:none");
    expect(html).toContain("此组件需要后端 API，当前站点为静态站，认证功能已停用");
  });

  test("显式 dynamic：直通，不加门禁", () => {
    setSiteMode("dynamic");
    const html = renderGate();
    expect(html).not.toContain("静态站 · 认证功能已停用");
    expect(html).toContain("认证组件本体");
  });

  test("auto 推断：场景含认证组件 → 推断 dynamic，门禁不误伤（与产物同一推断函数）", () => {
    setSiteMode("auto", true);
    const html = renderGate();
    expect(html).not.toContain("静态站 · 认证功能已停用");
    expect(html).toContain("认证组件本体");
  });

  test("auto 推断：纯静态场景 → 推断 static，门禁生效", () => {
    setSiteMode("auto", false);
    const html = renderGate();
    expect(html).toContain("静态站 · 认证功能已停用");
  });
});

/**
 * 「参考项目与工作目录」轻量独立窗口 —— 外部 Agent 接入配置台。
 *
 * 产品口径（2026-11-14 拍板）：平台不再内置「AI 复刻」调度外壳 —— 自带弱模型 +
 * 平台替 AI 写好的开工任务书是鸡肋。这里只留用户要做的两件事：
 *   ① 绑定参考项目（源 · 只读）；② 指定输出目录（工作目录 · 可写）。
 * 平台负责把 Agent API 契约与目录上下文写进工作目录；外部强 AI 助手
 * （Cursor / Claude Desktop 等）自己读契约，自己通过 canvas_ops 在编辑器里复现。
 *
 * 隐藏能力（不暴露在主界面）：执行端只读自检 probeCanvasOps + 自检行留痕。
 * 折叠在「诊断」里，默认收起；开工前置闸门 / 跨窗就位编排等纯函数仍住在
 * reverse/studio/，需要时由别处 import，本窗口不再派发任何开工任务书。
 *
 * 底层反推管线、Agent API、跨窗执行端应答器全部保留，与本窗口的 UI 剥离开。
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Alert, Box, Button, Chip, CircularProgress, Typography,
} from "@mui/material";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Lock from "@mui/icons-material/Lock";
import Refresh from "@mui/icons-material/Refresh";
import ExpandMore from "@mui/icons-material/ExpandMore";
import { listen } from "@tauri-apps/api/event";
import { open as openDirectoryDialog } from "@tauri-apps/plugin-dialog";
import {
  writeAgentApiContract,
  writeReferenceBinding,
} from "../../core/services/siteBinding.service";
import {
  recallSiteContext,
  recallLastContext,
  rememberStudioContext,
  resolveStudioContext,
} from "../../reverse/studio/studioPrefs";
import {
  probeAssemblyNote,
  probeCanvasOps,
  probeRowText,
  probeTraceNote,
  type ProbeOutcome,
} from "../../canvasops/probe";

interface StudioContext {
  siteId?: string;
  /** 落点场景：用户从哪个场景打开的本窗口（外部 Agent 用它定落点） */
  sceneId?: string;
  siteName?: string;
  domain?: string;
  /** 参考项目（源 · 只读） */
  projectRoot?: string;
  /** 输出目录（工作目录 · 可写） */
  outputDir?: string;
}

const str = (v: string | null): string | undefined => (v && v.trim() ? v.trim() : undefined);

export function ReverseStudioPage() {
  const [searchParams] = useSearchParams();
  // 恢复优先级：本次 URL query > 该站点上次记忆 > 最后一次记忆。
  const [ctx, setCtx] = useState<StudioContext>(() => {
    const q: StudioContext = {
      siteId: str(searchParams.get("siteId")),
      sceneId: str(searchParams.get("sceneId")),
      siteName: str(searchParams.get("siteName")),
      domain: str(searchParams.get("domain")),
      projectRoot: str(searchParams.get("projectRoot")),
      outputDir: str(searchParams.get("outputDir")),
    };
    return resolveStudioContext(q, recallSiteContext(q.siteId), recallLastContext());
  });
  const [projectRoot, setProjectRoot] = useState(ctx.projectRoot ?? "");
  const [outputDir, setOutputDir] = useState(ctx.outputDir ?? "");
  // 契约 / 绑定是否真落盘：失败就如实显示「未写入 + 重设目录可重试」，不假成功。
  const [contractPlaced, setContractPlaced] = useState(false);
  const [bindingPlaced, setBindingPlaced] = useState(false);
  const [notice, setNotice] = useState<{ msg: string; error?: boolean } | null>(null);
  // 隐藏诊断区：平时完全收起，只有用户主动展开才看得见。
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [probeOut, setProbeOut] = useState<ProbeOutcome | null>(null);
  const [probing, setProbing] = useState(false);

  // 单实例窗口复用：主窗口再点入口时推最新上下文，不重开窗口、不丢已填目录。
  useEffect(() => {
    const un = listen<StudioContext>("reverse-studio:context", (e) => {
      const p = e.payload ?? {};
      setCtx((prev) => ({ ...prev, ...p }));
      if (p.projectRoot) setProjectRoot(p.projectRoot);
      if (p.outputDir) setOutputDir(p.outputDir);
      if (p.projectRoot || p.outputDir) rememberStudioContext({ ...p });
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);

  /**
   * 输出目录一旦确定，就把外部 Agent 需要的两样东西落进去：
   *   ① 静态契约（actions.json / openapi.json / README.md / project.json）
   *   ② 参考项目绑定（.webcraft/reverse/source.json + 重刷 project.json）
   * 两者严格串行：绑定写完必须重刷 project.json，否则 external Agent 读到的
   * referenceDir 还是旧值。参考项目只读，一个字节都不往它里面写。
   */
  const publishContext = useCallback(async (out: string, ref: string) => {
    try {
      await writeAgentApiContract(out);
      setContractPlaced(true);
    } catch (e) {
      setContractPlaced(false);
      console.warn("[reverse-studio] 落 Agent API 契约失败（已忽略）：", e);
    }
    if (ref) {
      try {
        await writeReferenceBinding(out, ref);
        setBindingPlaced(true);
      } catch (e) {
        setBindingPlaced(false);
        console.warn("[reverse-studio] 写参考项目绑定失败（已忽略）：", e);
      }
    }
  }, []);

  // 两目录任一变化即重刷（防抖：手打路径时不逐字符写盘）。初始恢复的目录也会走这里。
  useEffect(() => {
    const out = outputDir.trim();
    if (!out) {
      setContractPlaced(false);
      setBindingPlaced(false);
      return;
    }
    setContractPlaced(false);
    setBindingPlaced(false);
    const timer = setTimeout(() => {
      void publishContext(out, projectRoot.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [outputDir, projectRoot, publishContext]);

  const pickDir = useCallback(async () => {
    try {
      const picked = await openDirectoryDialog({
        directory: true, multiple: false, title: "选择参考项目目录（源 · 只读）",
      });
      if (typeof picked === "string" && picked.trim()) {
        setProjectRoot(picked.trim());
        rememberStudioContext({
          siteId: ctx.siteId, siteName: ctx.siteName, domain: ctx.domain,
          sceneId: ctx.sceneId, projectRoot: picked.trim(),
        });
      }
    } catch (err) {
      setNotice({ msg: `目录选择失败：${err instanceof Error ? err.message : String(err)}`, error: true });
    }
  }, [ctx.siteId, ctx.siteName, ctx.domain, ctx.sceneId]);

  const pickOutputDir = useCallback(async () => {
    try {
      const picked = await openDirectoryDialog({ directory: true, multiple: false });
      if (typeof picked === "string" && picked.trim()) {
        setOutputDir(picked.trim());
        rememberStudioContext({
          siteId: ctx.siteId, siteName: ctx.siteName, domain: ctx.domain,
          sceneId: ctx.sceneId, outputDir: picked.trim(),
        });
      }
    } catch (err) {
      setNotice({ msg: `输出目录选择失败：${err instanceof Error ? err.message : String(err)}`, error: true });
    }
  }, [ctx.siteId, ctx.siteName, ctx.domain, ctx.sceneId]);

  /** 执行端自检：走 AI 的同一条派发链路发一次只读请求，不消耗模型配额。 */
  const runSelfCheck = useCallback(async () => {
    setProbing(true);
    try {
      setProbeOut(await probeCanvasOps({ action: "overview" }));
    } finally {
      setProbing(false);
    }
  }, []);

  const contractDir = outputDir.trim() ? `${outputDir.trim().replace(/\/+$/, "")}/agent-api` : "";

  return (
    <Box sx={{ height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <Box sx={{ px: 2, py: 1.25, display: "flex", alignItems: "center", gap: 1.5, borderBottom: "1px solid", borderColor: "divider" }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>参考项目与工作目录</Typography>
        <Chip size="small" variant="outlined" label={`站点：${ctx.siteName || ctx.domain || "未选"}`} />
        <Box sx={{ flex: 1 }} />
        {contractPlaced && <Chip size="small" color="success" variant="outlined" label="契约已写入" />}
        {bindingPlaced && <Chip size="small" color="success" variant="outlined" label="参考项目已绑定" />}
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", p: 2.5 }}>
        <Box sx={{ maxWidth: 720, mx: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 0.5 }}>把参考项目交给外部 AI 助手</Typography>
            <Typography variant="body2" color="text.secondary">
              这里只登记两个目录，不再由平台内置模型复刻。外部 AI 助手（Cursor、Claude Desktop 等）读输出目录里的
              Agent API 契约，自己读取参考项目、自己通过 canvas_ops 把站点搭进编辑器。参考项目全程只读。
            </Typography>
          </Box>

          {/* ① 参考项目（源 · 只读） */}
          <Box sx={{ p: 2, borderRadius: 1.5, border: "1px solid", borderColor: "divider", display: "flex", flexDirection: "column", gap: 1.25 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>① 参考项目（源 · 只读）</Typography>
              <Lock sx={{ fontSize: 13, color: "text.disabled" }} />
            </Box>
            <Typography variant="caption" color="text.secondary">
              你已有的项目（什么技术栈都行），外部 AI 要复刻的对象。平台在文件系统层只读使用，绝不修改它。
            </Typography>
            {projectRoot ? (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, p: 1, borderRadius: 1, border: "1px solid", borderColor: "primary.light" }}>
                <FolderOpen sx={{ fontSize: 16, color: "primary.main", flexShrink: 0 }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" noWrap sx={{ fontWeight: 600, lineHeight: 1.3 }}>
                    {projectRoot.split("/").filter(Boolean).pop()}
                  </Typography>
                  <Typography variant="caption" noWrap title={projectRoot} sx={{ fontFamily: "ui-monospace, monospace", fontSize: 10, color: "text.secondary", display: "block" }}>
                    {projectRoot}
                  </Typography>
                </Box>
                <Button size="small" color="inherit" onClick={() => void pickDir()} sx={{ px: 1, minWidth: 0, fontSize: 12, color: "text.secondary" }}>
                  更换
                </Button>
              </Box>
            ) : null}
            <Box sx={{ display: "flex", alignItems: "stretch", border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "hidden", "&:focus-within": { borderColor: "primary.main" } }}>
              <input
                value={projectRoot}
                onChange={(e) => setProjectRoot(e.target.value)}
                placeholder="粘贴参考项目根目录，或点右侧选择"
                style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "inherit", font: "inherit", fontSize: 12.5, padding: "8px 10px" }}
              />
              <Box
                component="button"
                onClick={() => void pickDir()}
                title="选择参考项目（只读源）"
                sx={{ border: "none", borderLeft: "1px solid", borderColor: "divider", bgcolor: "action.hover", px: 1.25, cursor: "pointer", color: "text.secondary", display: "flex", alignItems: "center", "&:hover": { bgcolor: "action.selected", color: "text.primary" } }}
              >
                <FolderOpen sx={{ fontSize: 15 }} />
              </Box>
            </Box>
            {bindingPlaced ? (
              <Typography variant="caption" sx={{ color: "success.main", display: "block" }}>
                ✓ 已绑定：外部 AI 读 project.json 时拿到的 referenceDir 就是这个目录（confidence=explicit）。
              </Typography>
            ) : (
              <Typography variant="caption" color="text.secondary">
                两个目录都填好后，绑定会自动写入工作目录的 .webcraft/reverse/source.json。
              </Typography>
            )}
          </Box>

          {/* ② 输出目录（工作目录） */}
          <Box sx={{ p: 2, borderRadius: 1.5, border: "1px solid", borderColor: "divider", display: "flex", flexDirection: "column", gap: 1.25 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>② 输出目录（工作目录 · 可写）</Typography>
            <Typography variant="caption" color="text.secondary">
              Agent API 契约与目录上下文写进这里；外部 AI 生成的代码也落这里。参考项目永远不会被写入。
            </Typography>
            <Box sx={{ display: "flex", alignItems: "stretch", border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "hidden", "&:focus-within": { borderColor: "primary.main" } }}>
              <input
                value={outputDir}
                onChange={(e) => setOutputDir(e.target.value)}
                placeholder="/path/to/输出目录（默认取站点工作目录）"
                style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "inherit", font: "inherit", fontSize: 12.5, padding: "7px 10px" }}
              />
              <Box
                component="button"
                onClick={() => void pickOutputDir()}
                title="浏览选择输出目录"
                sx={{ border: "none", borderLeft: "1px solid", borderColor: "divider", bgcolor: "action.hover", px: 1.25, cursor: "pointer", color: "text.secondary", display: "flex", alignItems: "center", "&:hover": { bgcolor: "action.selected", color: "text.primary" } }}
              >
                <FolderOpen sx={{ fontSize: 15 }} />
              </Box>
            </Box>
            {contractPlaced ? (
              <Typography variant="caption" sx={{ color: "success.main", display: "block" }}>
                ✓ 已写入 Agent API 契约：{contractDir}
              </Typography>
            ) : outputDir.trim() ? (
              <Typography variant="caption" sx={{ color: "warning.main", display: "block" }}>
                ⚠ 尚未写入 Agent API 契约（可能权限或路径问题）。重新设置输出目录即可重试。
              </Typography>
            ) : (
              <Typography variant="caption" color="text.secondary">
                选定后自动写入 agent-api/ 契约，外部 AI 工具一进目录就知道怎么调用本软件。
              </Typography>
            )}
          </Box>

          {/* ③ 外部 Agent 接入说明 */}
          <Box sx={{ p: 2, borderRadius: 1.5, border: "1px solid", borderColor: "divider", bgcolor: "action.hover", display: "flex", flexDirection: "column", gap: 0.75 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>③ 让外部 AI 助手开工</Typography>
            <Typography variant="caption" color="text.secondary" component="div">
              1. 用 Cursor / Claude Desktop 等打开上面的<strong>输出目录</strong>；<br />
              2. 读 <code>agent-api/project.json</code>：里面有真实端点 <code>endpoint.baseUrl</code>、
              只读源 <code>referenceDir</code>、工作根 <code>workDir</code>；<br />
              3. 读 <code>agent-api/actions.json</code> / <code>README.md</code> 了解 canvas_ops 动作，
              之后由外部 AI 自己读参考项目、自己把站点搭进网站编辑器。
            </Typography>
            <Typography variant="caption" color="text.secondary">
              本机 Agent API 默认监听 127.0.0.1:18755；端口被占用会自动顺延，以 project.json 的 endpoint.baseUrl 为准。
            </Typography>
          </Box>

          {/* 隐藏诊断区：执行端只读自检，默认收起，不参与主流程 */}
          <Box sx={{ borderRadius: 1.5, border: "1px solid", borderColor: "divider", overflow: "hidden" }}>
            <Box
              onClick={() => setDiagnosticsOpen(!diagnosticsOpen)}
              sx={{ px: 1.5, py: 1, cursor: "pointer", display: "flex", alignItems: "center", gap: 1, bgcolor: "action.hover", "&:hover": { bgcolor: "action.selected" } }}
            >
              <Typography variant="body2" sx={{ flex: 1, fontWeight: 600, color: "text.secondary" }}>诊断（执行端自检 · 通常不用展开）</Typography>
              <ExpandMore sx={{ fontSize: 16, transform: diagnosticsOpen ? "rotate(180deg)" : "none", transition: "0.15s" }} />
            </Box>
            {diagnosticsOpen && (
              <Box sx={{ px: 1.5, py: 1.25, borderTop: "1px solid", borderColor: "divider" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
                  <Typography variant="overline" color="text.secondary" sx={{ flex: 1 }}>
                    只读自检 · 不发模型、不改画布
                  </Typography>
                  <Button size="small" variant="outlined" startIcon={probing ? <CircularProgress size={12} /> : <Refresh sx={{ fontSize: 15 }} />} disabled={probing} onClick={() => void runSelfCheck()}>
                    {probing ? "自检中…" : "自检一次"}
                  </Button>
                </Box>
                <SelfCheckRow
                  outcome={probeOut}
                  windowLabelHint=""
                  pongNote=""
                  assemblyNote={probeAssemblyNote(probeOut)}
                  traceNote={probeTraceNote(probeOut)}
                />
                <Typography variant="caption" color="text.disabled" sx={{ display: "block", mt: 1 }}>
                  自检只回答「现在发 canvas_ops 有没有人接住」。跨窗就位编排与开工前置闸门保留在内部模块，供其他入口调用。
                </Typography>
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      {notice && (
        <Alert severity={notice.error ? "error" : "info"} onClose={() => setNotice(null)} sx={{ borderRadius: 0, whiteSpace: "pre-line" }}>
          {notice.msg}
        </Alert>
      )}
    </Box>
  );
}

/**
 * 自检行：绿＝真应答；黄＝被拒/环境不匹配；红＝请求真发出去了没人回。
 * 文案与判定同源（probeRowText），留痕位置由 traceNote 如实回显。
 */
function SelfCheckRow({
  outcome,
  windowLabelHint,
  pongNote,
  assemblyNote,
  traceNote,
}: {
  outcome: ProbeOutcome | null;
  windowLabelHint: string;
  pongNote: string;
  assemblyNote: string;
  traceNote: string;
}) {
  const row = probeRowText(outcome, windowLabelHint);
  const color = row.tone === "ok" ? "#22C55E" : row.tone === "warn" ? "#F59E0B" : "#EF4444";
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
        <Box component="span" sx={{ width: 7, height: 7, mt: "5px", borderRadius: "50%", flexShrink: 0, bgcolor: color }} />
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0, wordBreak: "break-all" }}>
          {row.text}
        </Typography>
      </Box>
      {pongNote && (
        <Typography variant="caption" color="warning.main" sx={{ display: "block", pl: 2.25 }}>
          {pongNote}
        </Typography>
      )}
      {assemblyNote && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", pl: 2.25, opacity: 0.85 }}>
          {assemblyNote}
        </Typography>
      )}
      {traceNote && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", pl: 2.25, opacity: 0.85, wordBreak: "break-all" }}>
          {traceNote}
        </Typography>
      )}
    </Box>
  );
}

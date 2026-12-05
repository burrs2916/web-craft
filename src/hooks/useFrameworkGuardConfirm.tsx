import i18n from "../core/i18n";
import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { getPublishGuard } from '../core/services/siteBinding.service';

// 发布前「框架 vs 接管项目」建议性闸门（第三十二轮审计）。
//
// 与 usePublishConflictConfirm 的分工：那边管**硬冲突**（同名他人文件，不确认就不写）；
// 这里管**语义误导**（接管了 vue 项目却选 react 发布）。发布本身是子目录隔离的
// （{localWorkDir}/{framework}/，adopted 还禁用其他框架目录清理），不会互相覆盖，
// 所以本闸门只提醒不拦截：确认继续 → 照常发布；取消 → 回到框架选择换一项。
//
// 用法（与冲突确认桥同构，三个发布入口共用）：
//   const fwGuard = useFrameworkGuardConfirm();
//   if (!(await fwGuard.ensureProceed(siteId, framework))) return;
//   ...JSX 渲染 {fwGuard.dialog}
//
// 查询失败按「放行」处理（fail-open）：这只是建议性提醒，硬保护在
// manifest 门禁 + diff 确认（Rust 侧），不该因提醒自身故障挡住正常发布。

export interface FrameworkGuardConfirm {
  ensureProceed: (siteId: string | null | undefined, selected: string) => Promise<boolean>;
  dialog: ReactNode;
}

export function useFrameworkGuardConfirm(): FrameworkGuardConfirm {
  const [pending, setPending] = useState<{ detected: string; selected: string } | null>(null);
  const resolverRef = useRef<((ok: boolean) => void) | null>(null);

  const settle = useCallback((ok: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setPending(null);
    resolve?.(ok);
  }, []);

  const ensureProceed = useCallback(
    async (siteId: string | null | undefined, selected: string): Promise<boolean> => {
      if (!siteId || !selected) return true;
      let mismatch = false;
      let detected = '';
      try {
        const guard = await getPublishGuard(siteId, selected);
        mismatch = guard.mismatch;
        detected = guard.detected;
      } catch {
        return true; // 提醒故障不挡正常发布（硬门禁另有）
      }
      if (!mismatch) return true;
      return new Promise<boolean>((resolve) => {
        // 防御：上一问未收口 → 先按取消收敛，绝不悬挂
        resolverRef.current?.(false);
        resolverRef.current = resolve;
        setPending({ detected, selected });
      });
    },
    [],
  );

  const dialog = (
    <Dialog open={pending !== null} onClose={() => settle(false)}>
      <DialogTitle sx={{ fontSize: 15 }}>
        {i18n.t(`hooks:useFrameworkGuardConfirm.t_2`, { p0: pending?.detected })}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ maxWidth: 420 }}>
          你选择了用 <b>{pending?.selected}</b> 生成。产物会写在{' '}
          <code>{pending?.selected}/</code> 子目录里——你的源码和其他框架的产物
          都不会被覆盖（目录分离 + manifest + diff 确认仍在），但它会与你的{' '}
          {pending?.detected} 工程并存，也<b>{i18n.t("hooks:useFrameworkGuardConfirm.s_1")}</b>自动并入你工程的代码。
        </Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>
          若要在原项目基础上继续开发，建议取消，框架选回 <b>{pending?.detected}</b>。
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => settle(false)} variant="outlined" size="small" sx={{ textTransform: 'none' }}>
          {i18n.t(`hooks:useFrameworkGuardConfirm.t_3`)}
        </Button>
        <Button onClick={() => settle(true)} color="warning" size="small" sx={{ textTransform: 'none' }}>
          {i18n.t(`hooks:useFrameworkGuardConfirm.t_4`, { p0: pending?.selected })}
        </Button>
      </DialogActions>
    </Dialog>
  );

  return { ensureProceed, dialog };
}

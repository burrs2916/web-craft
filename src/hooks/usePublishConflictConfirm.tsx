import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  runWithConflictGuard,
  type WriteConflictDto,
} from '../services/codegenGuard';
import { PublishConflictDialog } from '../components/PublishConflictDialog';

/// 发布冲突确认桥（刀 2d）：把「弹窗等人点按钮」桥接成服务层可用的 await 语义。
///
/// 用法（三个发布入口同构）：
///   const { guard, dialog } = usePublishConflictConfirm();
///   await guard((confirmed) => publishScene(scene, { framework, overwriteConfirmed: confirmed }));
///   ...JSX 里渲染 {dialog}
///
/// 语义：
/// - action(false) 撞 PublishConflictError → 弹 diff 确认 → 批准则 action(true) 整段重放；
/// - 拒绝 → 抛 PublishCancelledError（未写任何文件，调用方按「已取消」话术处理）；
/// - guard 的裁决与重试全部在 codegenGuard.runWithConflictGuard（纯函数，已单测），
///   这里只负责把 ask 接到 React state 上。同一页面同时只应有一个发布在途，
///   后到的冲突直接替换前一个（前一个 promise 按取消收敛，绝不悬挂）。

export interface PublishConflictConfirm {
  guard: <T>(action: (overwriteConfirmed: boolean) => Promise<T>) => Promise<T>;
  dialog: ReactNode;
}

export function usePublishConflictConfirm(): PublishConflictConfirm {
  const [conflicts, setConflicts] = useState<WriteConflictDto[] | null>(null);
  const resolverRef = useRef<((ok: boolean) => void) | null>(null);

  const settle = useCallback((ok: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setConflicts(null);
    resolve?.(ok);
  }, []);

  const guard = useCallback(
    <T,>(action: (overwriteConfirmed: boolean) => Promise<T>): Promise<T> =>
      runWithConflictGuard(action, (list) => {
        // 防御：上一问未收口（理论不该发生）→ 先按取消收敛旧 promise，再挂新问
        resolverRef.current?.(false);
        return new Promise<boolean>((resolve) => {
          resolverRef.current = resolve;
          setConflicts(list);
        });
      }),
    [],
  );

  const dialog = (
    <PublishConflictDialog
      open={conflicts !== null}
      conflicts={conflicts ?? []}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  );

  return { guard, dialog };
}

import { Box, FormHelperText, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { BRAND, surfaceOf } from './constants';

/**
 * 自造可靠字段容器（模块级定义，避免每次 render 生成新组件类型导致
 * input 子树反复卸载重挂、焦点丢失）。详见 constants.ts 顶部说明。
 *
 * 刀 101 · 视觉重做：旧版是「浮动 label 压在边框上做缺口」+ 输入框与所在卡片同底
 * （都是 background.paper）⇒ 输入框在卡片里"隐身"，只有边框一条线，且那框还是
 * 青色、与主色蓝打架。新版三段式：**label 浮在框上方**（不再靠遮边框）、
 * **输入区是下沉凹槽**（surfaceOf(isDark).field，比卡片深一档，前后层次立住）、
 * **焦点给蓝色光环**（唯一强调色）。所有底色取确定值，重叠处不再靠半透明去凑。
 */
export const OutlinedField = ({
  label,
  required,
  error,
  helperText,
  htmlFor,
  isDark,
  children,
}: {
  label: string;
  required?: boolean;
  error?: boolean;
  helperText?: ReactNode;
  htmlFor?: string;
  isDark: boolean;
  children: ReactNode;
}) => {
  const s = surfaceOf(isDark);
  return (
    <Box sx={{ width: '100%' }}>
      <Typography
        component="label"
        htmlFor={htmlFor}
        sx={{
          display: 'block',
          mb: 0.75,
          fontSize: 12.5,
          lineHeight: 1.2,
          fontWeight: 600,
          letterSpacing: 0.2,
          color: error ? '#FF7B72' : 'text.secondary',
        }}
      >
        {label}
        {required && (
          <Box component="span" sx={{ color: '#FF7B72', ml: 0.4 }}>
            *
          </Box>
        )}
      </Typography>
      <Box
        sx={{
          border: `1px solid ${error ? '#FF7B72' : s.fieldBorder}`,
          borderRadius: 1.75,
          bgcolor: s.field,
          color: 'text.primary',
          overflow: 'hidden',
          transition: 'border-color .15s ease, box-shadow .15s ease, background-color .15s ease',
          '&:hover': error ? {} : { borderColor: s.fieldBorderHover },
          '&:focus-within': {
            // 取证修正：真机上 3px 厚环 + 亮边框像换了个控件 ⇒ 边框承担主反馈，环只留一层薄光
            borderColor: error ? '#FF7B72' : BRAND,
            boxShadow: `0 0 0 3px ${error ? 'rgba(255,123,114,0.20)' : s.ring}`,
          },
        }}
      >
        {children}
      </Box>
      {helperText != null && (
        <FormHelperText error={error} sx={{ mx: 0, mt: 0.5, fontSize: 11.5 }}>
          {helperText}
        </FormHelperText>
      )}
    </Box>
  );
};

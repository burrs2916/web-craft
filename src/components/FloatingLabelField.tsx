import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';

/**
 * 浮动徽章输入框（与编辑器 form-input 组件的 fc-flabel 约定同源）：
 * - label 徽章常驻悬浮在输入框「上边框左上角」（absolute top:0 + translateY(-50%)），
 *   背景色与对话框纸面一致 → 把边框线遮出一段「开口」，而非 MUI 默认的嵌框闭合态；
 * - 提示词走 placeholder，显示在输入框中间；
 * - multiline 时徽章同样骑上边框，行为一致。
 */
interface FloatingLabelFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  autoFocus?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  helperText?: string;
}

export function FloatingLabelField({
  label,
  value,
  onChange,
  placeholder,
  multiline,
  rows,
  autoFocus,
  onKeyDown,
  helperText,
}: FloatingLabelFieldProps) {
  return (
    <Box sx={{ position: 'relative' }}>
      <TextField
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoFocus={autoFocus}
        multiline={multiline}
        rows={rows}
        size="small"
        fullWidth
        helperText={helperText}
        // 关闭 WebView 自动大写/自动纠正/拼写检查：英文名称（项目标识）字段
        // 在 WKWebView 下失焦会被句首大写（首字母被强改大写），必须显式关掉。
        slotProps={{
          htmlInput: {
            autoCapitalize: 'none',
            autoCorrect: 'off',
            autoComplete: 'off',
            spellCheck: false,
          },
        }}
        sx={{ '& .MuiOutlinedInput-root': { borderRadius: 1 } }}
      />
      <label
        style={{
          position: 'absolute',
          left: 12,
          top: 0,
          transform: 'translateY(-50%)',
          fontSize: 11,
          lineHeight: 1.2,
          color: 'var(--mui-palette-text-secondary, #6b7280)',
          background: 'var(--mui-palette-background-paper, #fff)',
          padding: '0 4px',
          borderRadius: 4,
          zIndex: 2,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
          userSelect: 'none',
        }}
      >
        {label}
      </label>
    </Box>
  );
}

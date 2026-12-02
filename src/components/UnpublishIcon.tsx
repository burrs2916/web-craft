import Box from '@mui/material/Box';
import PublishIcon from '@mui/icons-material/Publish';

/**
 * 取消发布图标（全局统一）：发布按钮的 PublishIcon + 红色斜杠 + 变灰。
 * 语义对应：同一个发布图标，加了斜杠、变了颜色 = 下线。
 * 「我的网站」菜单与「已发布网站」卡片共用，改一处全局生效。
 */
export function UnpublishIcon({ size = 18 }: { size?: number }) {
  return (
    <Box
      sx={{
        position: 'relative',
        display: 'inline-flex',
        width: size,
        height: size,
        '&::after': {
          content: '""',
          position: 'absolute',
          left: -2,
          top: size * 0.455,
          width: size + 4,
          height: 1.8,
          bgcolor: '#EF4444',
          transform: 'rotate(-45deg)',
          borderRadius: 1,
        },
      }}
    >
      <PublishIcon sx={{ fontSize: size, color: '#94A3B8' }} />
    </Box>
  );
}

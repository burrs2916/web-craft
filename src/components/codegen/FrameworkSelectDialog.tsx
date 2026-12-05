import i18n from "../../core/i18n";
import { useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Card,
  CardContent,
  Typography,
  Box,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import type { CodegenFramework } from '../../codegen/types';

interface FrameworkSelectDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (framework: CodegenFramework) => void;
  /** 对话框模式：预览、发布或构建部署 */
  mode?: 'preview' | 'publish' | 'deploy';
  /** 场景已持久化的模板（单一真源），用于标出「当前」 */
  currentFramework?: CodegenFramework;
}

export interface FrameworkOption {
  id: CodegenFramework;
  name: string;
  description: string;
  version: string;
  color: string;
  logo: string;
}

/**
 * 用户可选模板（2026-11-21 第三十三轮）：四选一，新建网站时一次定死不再变更。
 * static-html（原生）已退役为存量兜底 + 内部 preview.html 单页引擎，不再对用户暴露。
 */
export const FRAMEWORK_CARD_OPTIONS: FrameworkOption[] = [
  {
    id: 'react',
    name: 'React',
    version: '18.x',
    description: i18n.t("components:FrameworkSelectDialog.description_1"),
    color: '#61dafb',
    logo: 'R',
  },
  {
    id: 'vue',
    name: 'Vue',
    version: '3.x',
    description: i18n.t("components:FrameworkSelectDialog.description_2"),
    color: '#42b883',
    logo: 'V',
  },
  {
    id: 'angular',
    name: 'Angular',
    version: '14.x',
    description: i18n.t("components:FrameworkSelectDialog.description_3"),
    color: '#dd0031',
    logo: 'A',
  },
  {
    id: 'svelte',
    name: 'Svelte',
    version: '4.x',
    description: i18n.t("components:FrameworkSelectDialog.description_4"),
    color: '#ff3e00',
    logo: 'S',
  },
];

const FRAMEWORKS = FRAMEWORK_CARD_OPTIONS;

export function FrameworkSelectDialog({ open, onClose, onSelect, currentFramework, mode = 'preview' }: FrameworkSelectDialogProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const [hovered, setHovered] = useState<CodegenFramework | null>(null);
  const subtitle = mode === 'deploy'
    ? i18n.t("components:FrameworkSelectDialog.s_5")
    : mode === 'publish'
    ? i18n.t("components:FrameworkSelectDialog.s_6")
    : i18n.t("components:FrameworkSelectDialog.s_7");
  const titleText = mode === 'deploy' ? i18n.t("components:FrameworkSelectDialog.s_8") : i18n.t("components:FrameworkSelectDialog.s_9");

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      slotProps={{
        transition: { timeout: 250 },
        paper: {
          sx: {
            borderRadius: 3,
            backgroundColor: isDark ? '#1e1e2e' : '#ffffff',
          },
        },
      }}
    >
      <DialogTitle sx={{ textAlign: 'center', pb: 2, pt: 3 }}>
        <Box component="span" sx={{ display: 'block', fontSize: 20, fontWeight: 700 }}>
          {titleText}
        </Box>
        <Box component="span" sx={{ display: 'block', fontSize: 14, color: 'text.secondary', mt: 0.5 }}>
          {subtitle}
        </Box>
      </DialogTitle>
      <DialogContent sx={{ px: 3, pt: 2, pb: 3, overflow: 'visible' }}>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
          {FRAMEWORKS.map((fw) => (
            <Box
              key={fw.id}
              sx={{ flex: '1 1 200px', maxWidth: '25%' }}
            >
              <Card
                onClick={() => onSelect(fw.id)}
                onMouseEnter={() => setHovered(fw.id)}
                onMouseLeave={() => setHovered(null)}
                sx={{
                  cursor: 'pointer',
                  height: '100%',
                  borderRadius: 2,
                  border: '2px solid',
                  borderColor: hovered === fw.id ? fw.color : isDark ? '#333' : '#e0e0e0',
                  backgroundColor: isDark ? '#2a2a3e' : '#fafafa',
                  transition: 'all 0.2s ease',
                  '&:hover': {
                    borderColor: fw.color,
                    transform: 'translateY(-4px)',
                    boxShadow: `0 8px 24px ${fw.color}33`,
                  },
                }}
              >
                <CardContent sx={{ textAlign: 'center', py: 3 }}>
                  {/* Logo */}
                  <Box
                    sx={{
                      width: 56,
                      height: 56,
                      mx: 'auto',
                      mb: 2,
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: fw.color,
                      color: '#fff',
                      fontSize: 28,
                      fontWeight: 800,
                      fontFamily: 'monospace',
                      boxShadow: `0 4px 12px ${fw.color}44`,
                    }}
                  >
                    {fw.logo}
                  </Box>
                  {/* Name + Version */}
                  <Typography variant="h6" sx={{ fontWeight: 700, fontSize: 18 }}>
                    {fw.name}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      color: fw.color,
                      fontWeight: 600,
                      display: 'block',
                      mb: 1,
                    }}
                  >
                    v{fw.version}
                  </Typography>
                  {/* Persisted choice — the same value every chain resolves to */}
                  {currentFramework === fw.id ? (
                    <Typography
                      component="span"
                      sx={{
                        display: 'inline-block',
                        fontSize: 11,
                        fontWeight: 700,
                        lineHeight: 1.6,
                        px: 1,
                        borderRadius: 1,
                        color: fw.color,
                        border: `1px solid ${fw.color}`,
                      }}
                    >
                      {i18n.t(`components:FrameworkSelectDialog.t_10`)}
                    </Typography>
                  ) : null}
                  {/* Description */}
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                      fontSize: 12,
                      lineHeight: 1.5,
                      mt: 1,
                    }}
                  >
                    {fw.description}
                  </Typography>
                </CardContent>
              </Card>
            </Box>
          ))}
        </Box>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'center', pb: 3 }}>
        <Button onClick={onClose} color="inherit" sx={{ borderRadius: 2 }}>
          {i18n.t(`components:FrameworkSelectDialog.t_11`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

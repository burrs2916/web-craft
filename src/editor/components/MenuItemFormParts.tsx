/**
 * MenuItemsEditor / TreeListEditor 共用的条目编辑表单部件。
 *
 * ⚠️ 单源抽取：两处条目编辑器（导航栏菜单项、树节点）的分区形态必须
 * 同一份视觉词汇（FormLabel 左标签 + SectionTitle 分区标题），
 * 各抄一份必然漂移 —— 这是本次「树节点链接区对齐导航栏」改造的一部分。
 */
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

/** 左侧固定宽度小标签（与输入控件同行） */
export function FormLabel({ children, sx }: { children: React.ReactNode; sx?: object }) {
  return (
    <Typography sx={{ width: 50, flexShrink: 0, fontSize: 11, color: "text.secondary", ...(sx ?? {}) }}>
      {children}
    </Typography>
  );
}

/** 分区标题（大写小字 + 右侧细分隔线） */
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mt: 0.5 }}>
      <Typography sx={{ fontSize: 10, fontWeight: 600, color: "text.disabled", textTransform: "uppercase", letterSpacing: "0.5px", whiteSpace: "nowrap" }}>
        {children}
      </Typography>
      <Box sx={{ flex: 1, height: "1px", bgcolor: "divider" }} />
    </Box>
  );
}

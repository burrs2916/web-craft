import { Box, Typography, Button, Snackbar, Alert, IconButton } from '@mui/material';
import { PlusIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react';
import { GRADIENT, surfaceOf } from './constants';
import { useAgentManager } from './useAgentManager';
import { AgentListPanel } from './AgentListPanel';
import { AgentEmptyState } from './AgentEmptyState';
import { AgentEditorDialog } from './AgentEditorDialog';
import { DeleteAgentDialog } from './DeleteAgentDialog';

export function AgentManager() {
  const mgr = useAgentManager();
  const { t, isDark, editing, agents, filteredAgents } = mgr;
  const isExisting = !!(editing && agents.find((a) => a.id === editing.id));
  const s = surfaceOf(isDark);
  const searching = mgr.search.trim().length > 0;

  return (
    <Box sx={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column', p: { xs: 2, md: 2.5 }, gap: 2, minWidth: 0, minHeight: 0 }}>
      {/*
        工具条（刀 102 · r215 补丁）：标题 + **覆盖面计数** + 搜索 + 新建，一行收完。
        计数条是硬规矩：列表类页面第一行必须先说i18n.t("features:index.s_1")，不能让用户自己数。
        r215：工具条升格为 header 带（抬起面 + 描边）—— 此前裸底浮在页面背景上，
        与下方内容区没有分区；配色走刀 101 的 surfaceOf，搜索凹槽嵌在 header 里层次不乱。
      */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
          px: 2,
          py: 1.25,
          borderRadius: 2,
          bgcolor: s.card,
          border: `1px solid ${s.cardBorder}`,
        }}
      >
        <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, fontSize: 16, lineHeight: 1.3 }}>
            {t('agent.manager_title')}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 12 }}>
            {searching
              ? t('agent.manager_summary_filtered', { total: agents.length, shown: filteredAgents.length })
              : t('agent.manager_summary', { n: agents.length })}
          </Typography>
        </Box>

        {/* 搜索 + 新建捆一组：实测 900px 宽时按钮会孤零零掉到第二行、右侧空 523px */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'nowrap', flexShrink: 0 }}>
        <Box
          sx={{
            flex: '1 1 260px',
            minWidth: 220,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            height: 36,
            px: 1.25,
            borderRadius: 2,
            border: `1px solid ${s.fieldBorder}`,
            bgcolor: s.field,
            transition: 'border-color .15s ease, box-shadow .15s ease',
            '&:focus-within': { borderColor: '#60A5FA', boxShadow: `0 0 0 3px ${s.ring}` },
          }}
        >
          <MagnifyingGlassIcon size={15} color={isDark ? '#94A3B8' : '#64748B'} />
          <input
            value={mgr.search}
            onChange={(e) => mgr.setSearch(e.target.value)}
            placeholder={t('agent.search_placeholder')}
            aria-label={t('agent.search_placeholder')}
            style={{
              flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent',
              color: 'inherit', fontSize: 13.5, fontFamily: 'inherit',
            }}
          />
          {searching && (
            <IconButton size="small" aria-label={t('agent.clear_search')} onClick={() => mgr.setSearch('')} sx={{ p: 0.25, color: 'text.secondary' }}>
              <XIcon size={13} />
            </IconButton>
          )}
        </Box>

        <Button
          variant="contained"
          startIcon={<PlusIcon size={16} weight="bold" />}
          onClick={mgr.handleNew}
          sx={{
            textTransform: 'none', color: '#fff', background: GRADIENT, height: 36,
            // 取证：按钮被组内压缩到 90px ⇒ 13px 文字折成三行、上下各溢出 13/12px
            flexShrink: 0, whiteSpace: 'nowrap',
            borderRadius: 2, fontSize: 13, fontWeight: 600, px: 2,
            boxShadow: isDark ? '0 3px 10px rgba(2,6,23,0.5)' : '0 3px 10px rgba(59,130,246,0.32)',
            '&:hover': { background: GRADIENT, boxShadow: isDark ? '0 5px 14px rgba(2,6,23,0.6)' : '0 5px 14px rgba(59,130,246,0.45)' },
          }}
        >
          {t('agent.new_agent')}
        </Button>
        </Box>
      </Box>

      {/*
        主体（刀 102）：旧版这里写死「左 280 列表 + 右 flex:1 静态说明」，
        实测右栏 880×687 里可交互元素 0 个 ⇒ 整栏拆掉，全宽给卡片区。
      */}
      <Box sx={{ flex: 1, overflow: 'auto', minHeight: 0, minWidth: 0 }}>
        {agents.length === 0 ? (
          <AgentEmptyState onNew={mgr.handleNew} isDark={isDark} t={t} />
        ) : filteredAgents.length === 0 ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1.25, py: 8, textAlign: 'center' }}>
            <Box sx={{ width: 48, height: 48, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: s.field, border: `1px solid ${s.fieldBorder}` }}>
              <MagnifyingGlassIcon size={20} color={isDark ? '#94A3B8' : '#64748B'} />
            </Box>
            <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: 13.5 }}>
              {t('agent.no_search_result')}
            </Typography>
            <Button size="small" onClick={() => mgr.setSearch('')} sx={{ fontSize: 12.5, color: '#60A5FA', fontWeight: 600 }}>
              {t('agent.clear_search')}
            </Button>
          </Box>
        ) : (
          <AgentListPanel
            agents={agents}
            models={mgr.models}
            endpoints={mgr.endpoints}
            filteredAgents={filteredAgents}
            editingId={editing?.id ?? null}
            onEdit={mgr.handleEdit}
            onRequestDelete={mgr.requestDelete}
            getToolLabel={mgr.getToolLabel}
            getTriggerLabel={mgr.getTriggerTypeLabel}
            isDark={isDark}
            t={t}
          />
        )}
      </Box>

      {/* Editor Dialog */}
      <AgentEditorDialog
        editing={editing}
        isExisting={isExisting}
        models={mgr.models}
        endpoints={mgr.endpoints}
        enabledModels={mgr.enabledModels}
        triggerTypes={mgr.triggerTypes}
        nameTouched={mgr.nameTouched}
        modelTouched={mgr.modelTouched}
        nameInputRef={mgr.nameInputRef}
        onChange={mgr.setEditing}
        onCancel={mgr.handleCancel}
        onSave={mgr.handleSave}
        onNameTouched={() => mgr.setNameTouched(true)}
        onModelTouched={() => mgr.setModelTouched(true)}
        isDark={isDark}
        t={t}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteAgentDialog
        deleteConfirm={mgr.deleteConfirm}
        onCancel={() => mgr.setDeleteConfirm(null)}
        onConfirm={mgr.handleDelete}
        t={t}
      />

      {/* Snackbar for notifications */}
      <Snackbar
        open={mgr.snackbar.open}
        autoHideDuration={4000}
        onClose={() => mgr.setSnackbar({ ...mgr.snackbar, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => mgr.setSnackbar({ ...mgr.snackbar, open: false })}
          severity={mgr.snackbar.severity}
          sx={{ width: '100%' }}
        >
          {mgr.snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

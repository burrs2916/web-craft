import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import CircularProgress from '@mui/material/CircularProgress';
import {
  RobotIcon, PlayIcon, PencilSimpleIcon, TrashIcon, CheckCircleIcon, WarningIcon,
} from '@phosphor-icons/react';
import type { ModelDto } from '../../../../proto/agent';
import type { useModelConfigState } from './useModelConfigState';

type ModelConfigViewModel = ReturnType<typeof useModelConfigState>;

/** 模型列表中的单行：名称/refKey、能力徽标、连通性测试与增删改操作。 */
export function ModelRow({
  model,
  endpointId,
  vm,
}: {
  model: ModelDto;
  endpointId: string;
  vm: ModelConfigViewModel;
}) {
  const {
    t, cardBorder, primaryColor, disabledColor, errorColor, successColor,
    agents, modelTestResults, testingModelId, handleTestModel,
    setModelDialog, setDeleteConfirm, closeDeleteConfirm, deleteModel,
  } = vm;

  const modelTestResult = modelTestResults.get(model.id);
  const isModelTesting = testingModelId === model.id;

  return (
    <Box
      sx={{
        p: 0.75,
        border: 1,
        borderColor: cardBorder,
        borderRadius: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        '&:hover': { borderColor: `${primaryColor}80` },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, flex: 1 }}>
        <RobotIcon size={12} color={model.enabled ? primaryColor : disabledColor} weight="fill" />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {model.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: 8 }}>
            {model.refKey}
          </Typography>
          {/* 刀 111（C 端）：一句话把模型i18n.t("features:ModelRow.s_1")说清，免得用户自己拼徽标含义 */}
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: 8, display: 'block', mt: 0.25 }}>
            {[
              t('model.nature_chat'),
              model.inputTypes.includes('image') ? t('model.nature_vision') : null,
              model.reasoning ? t('model.nature_reasoning') : null,
              model.healthStatus === 'no_tools' ? t('model.nature_no_tools') : null,
            ].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
        {model.reasoning && (
          <Tooltip title={t('model.reasoning_hint')}>
            <Chip label={t('model.reasoning_badge')} size="small" color="warning" sx={{ fontSize: 7, height: 12, minWidth: 12 }} />
          </Tooltip>
        )}
        {model.inputTypes.includes('image') && (
          <Tooltip title={t('model.image_hint')}>
            <Chip label={t('model.image_badge')} size="small" color="info" sx={{ fontSize: 7, height: 12, minWidth: 12 }} />
          </Tooltip>
        )}
        {/* 刀 98：访问中判死的徽标 —— 错误摘要与时间收进 tooltip，行上不展开脏数据 */}
        {model.healthStatus === 'unreachable' && (
          <Tooltip title={`${t('model.unreachable_hint')}${model.healthError ? ` · ${model.healthError}` : ''}${model.healthAt ? ` · ${new Date(model.healthAt).toLocaleString()}` : ''}`}>
            <Chip label={t('model.unreachable')} size="small" color="error" sx={{ fontSize: 7, height: 12, minWidth: 12 }} />
          </Tooltip>
        )}
        {/* 刀 110：另一种i18n.t("features:ModelRow.s_2") —— 有工具可用却连催 3 次零 tool_calls。
            不标出来就只能从日志里读，界面上它会以i18n.t("features:ModelRow.s_3")的形态混在可用模型里。 */}
        {model.healthStatus === 'no_tools' && (
          <Tooltip title={`${t('model.no_tools_hint')}${model.healthError ? ` · ${model.healthError}` : ''}${model.healthAt ? ` · ${new Date(model.healthAt).toLocaleString()}` : ''}`}>
            <Chip label={t('model.no_tools')} size="small" color="warning" sx={{ fontSize: 7, height: 12, minWidth: 12 }} />
          </Tooltip>
        )}
        {modelTestResult && (
          modelTestResult.success
            ? <CheckCircleIcon size={10} color={successColor} weight="fill" />
            : <WarningIcon size={10} color={errorColor} weight="fill" />
        )}
        {isModelTesting && <CircularProgress size={10} />}
        <Tooltip title={t('model.test')}>
          <IconButton size="small" sx={{ p: 0.15 }} onClick={(e) => { e.stopPropagation(); handleTestModel(model.id); }}>
            <PlayIcon size={10} />
          </IconButton>
        </Tooltip>
        <IconButton size="small" sx={{ p: 0.15 }} onClick={() => setModelDialog({ open: true, data: model, endpointId })}>
          <PencilSimpleIcon size={10} />
        </IconButton>
        <IconButton size="small" sx={{ p: 0.15 }} onClick={() => {
          // 刀 98：影响面要认**备用链**（旧单枚字段仅作历史兼容）
          const affectedAgents = agents.filter(a =>
            a.modelId === model.id || a.fallbackModelId === model.id || (a.fallbackModelIds ?? []).includes(model.id)
          );
          let msg = t('model.delete_confirm', { name: model.name });
          if (affectedAgents.length > 0) {
            msg += '\n\n' + t('provider.delete_affected_agents', {
              count: affectedAgents.length,
              names: affectedAgents.map(a => a.name).join(', '),
              defaultValue: `This will affect ${affectedAgents.length} agent(s): ${affectedAgents.map(a => a.name).join(', ')}`,
            });
          }
          setDeleteConfirm({
            open: true,
            title: t('model.delete'),
            message: msg,
            onConfirm: async () => {
              await deleteModel(model.id);
              closeDeleteConfirm();
            },
          });
        }}>
          <TrashIcon size={10} color={errorColor} />
        </IconButton>
      </Box>
    </Box>
  );
}
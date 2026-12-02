import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * r216 · 工作台「最近会话」菜单的删除入口锁（李先生报：会话只能新增不能删除）。
 *
 * 病灶不是后端 —— delete_conversation（Rust）→ service → store → DeleteConversationDialog
 * 整条链早已存在；病在 UI：工作台传 hideConversationBar，chips 条（原唯一删除入口）整个不渲染，
 * 菜单成了唯一的会话管理面却不带删除。所以锁的是**菜单必须带删除、且与 chips 条同一判据**。
 */
const SRC = readFileSync('src/features/agent/components/AgentChat/AgentChatHeader.tsx', 'utf8');
const CHAT = readFileSync('src/features/agent/components/AgentChat/AgentChat.tsx', 'utf8');

describe('r216 · 历史会话菜单删除入口', () => {
  it('菜单区块里有删除入口，且走的是既有确认流（onRequestDeleteConversation）', () => {
    const menu = SRC.slice(SRC.indexOf('<Menu'), SRC.indexOf('</Menu>'));
    expect(menu, '菜单没有删除入口 ⇒ 工作台又回到"只能建不能删"').toContain('onRequestDeleteConversation(c.id)');
    // 点删除不许同时触发"切换会话"（stopPropagation），且要先关菜单再弹确认
    expect(menu, '删除按钮的点击会冒泡成切换会话').toMatch(
      /stopPropagation\(\);\s*setHistoryAnchor\(null\);\s*onRequestDeleteConversation/,
    );
  });

  it('两个入口同一条判据：最后一条会话都不给删除（不许出现第二套规则）', () => {
    const menu = SRC.slice(SRC.indexOf('<Menu'), SRC.indexOf('</Menu>'));
    const chips = SRC.slice(SRC.indexOf('onDelete='));
    expect(menu).toContain('conversations.length > 1');
    expect(chips).toContain('conversations.length > 1');
  });

  it('确认弹窗仍挂在 AgentChat（菜单删除点开的必须是同一个 DeleteConversationDialog）', () => {
    expect(CHAT, '确认弹窗拆走 ⇒ 菜单删除变成无确认直删').toContain('DeleteConversationDialog');
    expect(CHAT).toContain('onRequestDeleteConversation={setDeleteConvConfirm}');
  });
});

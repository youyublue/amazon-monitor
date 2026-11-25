// Account roles and the permissions that can be switched on per role (see server/auth.ts).
export const roles = ['super_admin', 'admin', 'member'] as const;
export type BuiltInRole = typeof roles[number];
export type Role = BuiltInRole | `role_${string}`;
export const roleLabels: Record<BuiltInRole, string> = { super_admin: '超级管理员', admin: '管理员', member: '普通成员' };
export const isBuiltInRole = (role: unknown): role is BuiltInRole => roles.includes(role as BuiltInRole);
export const passwordMinimum = (role: Role) => role === 'admin' || role === 'super_admin' ? 12 : 8;
// What a role may do besides looking. 'accounts' lets an admin manage ordinary members.
// Collection settings are not here: only the super admin may change them.
export const permissionKeys = ['export', 'add', 'edit', 'remove', 'collect', 'logisticsEdit', 'logisticsExport', 'logisticsSync', 'notifications', 'accounts'] as const;
export type Permission = typeof permissionKeys[number];
export type Permissions = Record<Permission, boolean>;
export const permissionLabels: Record<Permission, string> = {
  export: '导出 Excel', add: '新增 ASIN', edit: '修改商品（品牌 / 分组 / SKU / 型号颜色 / 暂停启用）', remove: '删除 / 移除商品',
  collect: '发起采集（立即采集、单独更新、评论采集、打开采集 / 评论浏览器）',
  logisticsEdit: '编辑物流台账（批次、货件、航程、仓库与时效、导入）',
  logisticsExport: '导出物流台账（JSON）',
  logisticsSync: '手动同步领星物流数据',
  notifications: '处理通知（标为已读）', accounts: '管理普通成员账号',
};

export const tabLabels = {
  overview: '前台监控',
  reviews: '评论监控',
  sales: '销量罗盘',
  offsite: '站外推广',
  logistics: '物流',
} as const;
export type AppTab = keyof typeof tabLabels;
export const appTabs = Object.keys(tabLabels) as AppTab[];
export type TabAccess = Record<AppTab, boolean>;
export interface AccountAccess {
  username: string;
  role: Role;
  roleLabel: string;
  local: boolean;
  permissions: Permissions;
  tabs: TabAccess;
}

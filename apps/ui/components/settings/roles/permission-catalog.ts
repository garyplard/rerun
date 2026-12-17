import { BoxIcon, BrainIcon, BriefcaseIcon, CpuIcon, KeyIcon, MessageSquareIcon, MonitorIcon, Settings2Icon, Share2Icon, UserRoundIcon, UsersIcon } from '@/lib/icons'
import type { ComponentType } from 'react'

// Every permission a role can hold. A permission is the only thing the hub checks: a role is a name
// over a set of them. `tier` places it on the one ladder every group shares (1 read, 2 write, 3 manage),
// so a role can be set a group at a time and still be read permission by permission.
export const PERMISSION_GROUPS = [
    {
        id: 'coworkers',
        icon: UserRoundIcon,
        permissions: [
            { key: 'coworkers.use', tier: 1 },
            { key: 'coworkers.create', tier: 2 },
            { key: 'coworkers.edit', tier: 2 },
            { key: 'coworkers.delete', tier: 3 },
            { key: 'coworkers.share', tier: 3 },
        ],
    },
    {
        id: 'conversations',
        icon: MessageSquareIcon,
        permissions: [
            { key: 'conversations.readTeam', tier: 1 },
            { key: 'conversations.answer', tier: 2 },
        ],
    },
    {
        id: 'chiefOfStaff',
        icon: BriefcaseIcon,
        permissions: [
            { key: 'chiefOfStaff.use', tier: 1 },
            { key: 'chiefOfStaff.configure', tier: 3 },
        ],
    },
    {
        id: 'boxes',
        icon: BoxIcon,
        permissions: [
            { key: 'boxes.seeAll', tier: 1 },
            { key: 'boxes.create', tier: 2 },
            { key: 'boxes.access', tier: 3 },
            { key: 'boxes.delete', tier: 3 },
        ],
    },
    {
        id: 'brain',
        icon: BrainIcon,
        permissions: [
            { key: 'brain.read', tier: 1 },
            { key: 'brain.edit', tier: 2 },
            { key: 'brain.approve', tier: 3 },
        ],
    },
    {
        id: 'apps',
        icon: KeyIcon,
        permissions: [
            { key: 'apps.connect', tier: 2 },
            { key: 'apps.manageShared', tier: 3 },
            { key: 'apps.paid', tier: 3 },
        ],
    },
    {
        id: 'publishing',
        icon: Share2Icon,
        permissions: [
            { key: 'publishing.workspace', tier: 2 },
            { key: 'publishing.public', tier: 3 },
        ],
    },
    {
        id: 'computers',
        icon: MonitorIcon,
        permissions: [
            { key: 'computers.use', tier: 1 },
            { key: 'computers.manage', tier: 3 },
        ],
    },
    {
        id: 'ai',
        icon: CpuIcon,
        permissions: [
            { key: 'ai.providers', tier: 3 },
            { key: 'ai.routing', tier: 3 },
        ],
    },
    {
        id: 'members',
        icon: UsersIcon,
        permissions: [
            { key: 'members.invite', tier: 2 },
            { key: 'members.manage', tier: 3 },
            { key: 'members.roles', tier: 3 },
        ],
    },
    {
        id: 'workspace',
        icon: Settings2Icon,
        permissions: [
            { key: 'workspace.usage', tier: 1 },
            { key: 'workspace.audit', tier: 3 },
            { key: 'workspace.settings', tier: 3 },
            { key: 'workspace.machine', tier: 3 },
            { key: 'workspace.developers', tier: 3 },
            { key: 'workspace.billing', tier: 3 },
        ],
    },
] as const satisfies readonly PermissionGroupShape[]

export type Tier = 1 | 2 | 3
export const TIER_NAMES = { 1: 'read', 2: 'write', 3: 'manage' } as const satisfies Record<Tier, string>
type PermissionGroupShape = { id: string; icon: ComponentType<{ className?: string }>; permissions: readonly { key: string; tier: Tier }[] }

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number]
export type PermissionGroupId = PermissionGroup['id']
export type PermissionKey = PermissionGroup['permissions'][number]['key']

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSION_GROUPS.flatMap(group => group.permissions.map(permission => permission.key))

// `admin` holds every permission and cannot change; an organization's role is set from its console.
export type RoleKind = 'admin' | 'default' | 'custom' | 'organization'

export type Role = {
    id: string
    kind: RoleKind
    // A default role is named by the app in the person's language; the others by whoever wrote them.
    name?: string
    organizationName?: string
    permissions: PermissionKey[]
}

export type RoleMember = { id: string; name: string; email: string; photo?: string | null; roleId: string }

export const DEFAULT_ROLE_IDS = ['admin', 'manager', 'member', 'viewer', 'billing'] as const
export type DefaultRoleId = (typeof DEFAULT_ROLE_IDS)[number]

export const DEFAULT_ROLE_PERMISSIONS: Record<DefaultRoleId, PermissionKey[]> = {
    admin: ALL_PERMISSIONS,
    manager: [
        'coworkers.use',
        'coworkers.create',
        'coworkers.edit',
        'coworkers.delete',
        'coworkers.share',
        'conversations.readTeam',
        'conversations.answer',
        'chiefOfStaff.use',
        'boxes.seeAll',
        'boxes.create',
        'boxes.access',
        'boxes.delete',
        'brain.read',
        'brain.edit',
        'brain.approve',
        'apps.connect',
        'apps.manageShared',
        'publishing.workspace',
        'publishing.public',
        'computers.use',
        'computers.manage',
        'members.invite',
        'workspace.usage',
        'workspace.audit',
    ],
    member: ['coworkers.use', 'conversations.readTeam', 'conversations.answer', 'chiefOfStaff.use', 'brain.read', 'brain.edit', 'apps.connect', 'publishing.workspace', 'computers.use', 'workspace.usage'],
    viewer: ['conversations.readTeam', 'brain.read', 'workspace.usage'],
    billing: ['workspace.usage', 'workspace.billing'],
}

export function isLockedRole(role: Role): boolean {
    return role.kind === 'admin' || role.kind === 'organization'
}

// The level a role holds on a group: the highest rung whose permissions it holds exactly, `none` when
// it holds none of them, `custom` when its set matches no rung.
export function groupLevel(group: PermissionGroup, granted: ReadonlySet<PermissionKey>): Tier | 'none' | 'custom' {
    const held = group.permissions.filter(permission => granted.has(permission.key))
    if (held.length === 0) return 'none'
    for (const tier of levelTiers(group)) {
        const rung = group.permissions.filter(permission => permission.tier <= tier)
        if (rung.length === held.length && rung.every(permission => granted.has(permission.key))) return tier
    }
    return 'custom'
}

// The rungs a group has: a group with nothing to read starts at write.
export function levelTiers(group: PermissionGroup): Tier[] {
    return [...new Set<Tier>(group.permissions.map(permission => permission.tier))].sort((a, b) => a - b)
}

// One click climbs a rung, and past the top goes back to none. A hand-made set climbs to the first
// rung that holds all of it.
export function nextGroupLevel(group: PermissionGroup, granted: ReadonlySet<PermissionKey>): Tier | 'none' {
    const tiers = levelTiers(group)
    const level = groupLevel(group, granted)
    if (level === 'none') return tiers[0]
    if (level === 'custom') return heldTier(group, granted)
    return tiers.find(tier => tier > level) ?? 'none'
}

// The highest rung a role reaches into, whole or not.
export function heldTier(group: PermissionGroup, granted: ReadonlySet<PermissionKey>): Tier {
    return Math.max(...group.permissions.filter(permission => granted.has(permission.key)).map(permission => permission.tier)) as Tier
}

// The permissions of a role once a group is set to a rung: the others of the role stay as they are.
export function withGroupLevel(permissions: PermissionKey[], group: PermissionGroup, level: Tier | 'none'): PermissionKey[] {
    const inGroup = new Set<PermissionKey>(group.permissions.map(permission => permission.key))
    const kept = permissions.filter(key => !inGroup.has(key))
    if (level === 'none') return kept
    return [...kept, ...group.permissions.filter(permission => permission.tier <= level).map(permission => permission.key)]
}

export function withPermission(permissions: PermissionKey[], key: PermissionKey, on: boolean): PermissionKey[] {
    const rest = permissions.filter(held => held !== key)
    return on ? [...rest, key] : rest
}

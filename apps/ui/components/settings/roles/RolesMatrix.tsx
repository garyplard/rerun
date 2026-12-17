'use client'

import {
    PERMISSION_GROUPS,
    TIER_NAMES,
    groupLevel,
    heldTier,
    isLockedRole,
    nextGroupLevel,
    withGroupLevel,
    withPermission,
    type PermissionGroup,
    type PermissionKey,
    type Role,
    type RoleMember,
    type Tier,
} from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'
import { RoleKindBadge } from '@/components/settings/roles/RoleKindBadge'
import { useMatrixScroll, type MatrixEdges } from '@/components/settings/roles/useMatrixScroll'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { ChevronDown } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { Fragment, useEffect, useState, type ReactNode } from 'react'

type RolesMatrixProps = {
    roles: Role[]
    members: RoleMember[]
    onPermissionsChange: (roleId: string, permissions: PermissionKey[]) => void
    onDuplicate: (role: Role) => void
    onDelete: (role: Role) => void
    legend?: LegendLook
}

// The corner above the groups: nothing, the three levels on one line, a hint behind an icon, or the
// three levels stacked.
export type LegendLook = 'none' | 'row' | 'hint' | 'stack'

// A role created while the page is open: its column slides in, line after line.
type RowProps = RolesMatrixProps & { freshRoleId: string | null }

const STICKY_FIRST = 'sticky start-0 z-10 bg-popover'
const ROLE_COLUMN = 'w-24 min-w-24 px-1'
// The first column keeps one width whatever is open: a long permission wraps instead of pushing the roles.
const FIRST_WIDTH = 'w-44'
const PERMISSION_WIDTH = 'w-[9.4rem]'
const BAR_SPRING = { type: 'spring', stiffness: 520, damping: 30, mass: 0.6 } as const
const BAR_HEIGHTS = ['h-1.5', 'h-2.5', 'h-3.5']

// Every role side by side, one line per group. A cell is the level the role holds there, drawn as
// three bars: a click climbs one rung, the name of the level shows under the pointer.
export function RolesMatrix(props: RolesMatrixProps) {
    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
    const { scroller, edges, showLastRole } = useMatrixScroll()
    const [roleCount, setRoleCount] = useState(props.roles.length)
    const [freshRoleId, setFreshRoleId] = useState<string | null>(null)
    if (props.roles.length !== roleCount) {
        setRoleCount(props.roles.length)
        if (props.roles.length > roleCount) setFreshRoleId(props.roles[props.roles.length - 1].id)
    }
    useEffect(() => {
        if (freshRoleId) showLastRole()
    }, [freshRoleId, showLastRole])

    const toggle = (groupId: string) =>
        setOpened(current => {
            const next = new Set(current)
            if (next.has(groupId)) next.delete(groupId)
            else next.add(groupId)
            return next
        })
    const rows = { ...props, freshRoleId }

    return (
        <MotionConfig reducedMotion={usePrefersReducedMotion() ? 'always' : 'never'}>
            <div className="relative flex min-h-0 flex-1 flex-col">
                <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
                    <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
                        <RoleHeader {...rows} />
                        <tbody>
                            {PERMISSION_GROUPS.map((group, index) => (
                                <Fragment key={group.id}>
                                    <GroupRow {...rows} group={group} index={index} open={opened.has(group.id)} onToggle={() => toggle(group.id)} />
                                    <AnimatePresence initial={false}>{opened.has(group.id) && group.permissions.map((permission, line) => <PermissionRow key={permission.key} {...rows} permissionKey={permission.key} index={line} />)}</AnimatePresence>
                                </Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
                <ScrollEdges edges={edges} />
            </div>
        </MotionConfig>
    )
}

// The fades say there is more: past the pinned column on the left, at the right edge, at the bottom.
function ScrollEdges({ edges }: { edges: MatrixEdges }) {
    const fade = 'pointer-events-none absolute z-40 from-popover to-transparent transition-opacity duration-300'
    return (
        <>
            <span aria-hidden className={cn(fade, 'inset-y-0 start-52 w-10 bg-gradient-to-r rtl:bg-gradient-to-l', edges.left ? 'opacity-100' : 'opacity-0')} />
            <span aria-hidden className={cn(fade, 'inset-y-0 end-0 w-14 bg-gradient-to-l rtl:bg-gradient-to-r', edges.right ? 'opacity-100' : 'opacity-0')} />
            <span aria-hidden className={cn(fade, 'inset-x-0 bottom-0 h-10 bg-gradient-to-t', edges.bottom ? 'opacity-100' : 'opacity-0')} />
        </>
    )
}

// A cell of a freshly created role arrives from the right, the lower lines a beat later.
function Arrival({ fresh, line, children }: { fresh: boolean; line: number; children: ReactNode }) {
    if (!fresh) return children
    return (
        <motion.div initial={{ opacity: 0, x: 18, scale: 0.92 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 28, delay: 0.12 + line * 0.025 }}>
            {children}
        </motion.div>
    )
}

function RoleHeader({ roles, members, freshRoleId, legend = 'row', onDuplicate, onDelete }: RowProps) {
    const t = useTranslations('dialogs.roles')
    const copy = useRoleCopy()
    return (
        <thead className="sticky top-0 z-20 bg-popover">
            <tr>
                <th className={cn(STICKY_FIRST, 'z-30 border-b px-4 py-3 text-start align-bottom font-normal')}>
                    <span className={cn('block', FIRST_WIDTH)}>
                        <LevelLegend look={legend} />
                    </span>
                </th>
                {roles.map(role => (
                    <th key={role.id} className={cn(ROLE_COLUMN, 'border-b py-2 align-bottom font-normal')}>
                        <Arrival fresh={role.id === freshRoleId} line={0}>
                            <DropdownMenu>
                                <DropdownMenuTrigger className="flex w-full flex-col items-center gap-1 rounded-md px-1 py-1.5 transition-colors hover:bg-accent/40">
                                    <RoleKindBadge role={role} />
                                    <span className="max-w-full truncate text-sm font-medium text-foreground">{copy.name(role)}</span>
                                    <span className="text-xs text-muted-foreground tabular-nums">{t('memberCount', { count: members.filter(member => member.roleId === role.id).length })}</span>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="center" className="min-w-36">
                                    <DropdownMenuItem onSelect={() => onDuplicate(role)}>{t('duplicate')}</DropdownMenuItem>
                                    {role.kind === 'custom' && (
                                        <DropdownMenuItem variant="destructive" onSelect={() => onDelete(role)}>
                                            {t('delete')}
                                        </DropdownMenuItem>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </Arrival>
                    </th>
                ))}
            </tr>
        </thead>
    )
}

function GroupRow({ group, index, roles, freshRoleId, open, onToggle, onPermissionsChange }: RowProps & { group: PermissionGroup; index: number; open: boolean; onToggle: () => void }) {
    const groups = useTranslations('dialogs.roles.groups')
    const Icon = group.icon
    return (
        <tr className="transition-colors hover:bg-accent/40">
            <th scope="rowgroup" className={cn(STICKY_FIRST, 'border-b px-4 py-2.5 text-start font-normal')}>
                <button type="button" onClick={onToggle} aria-expanded={open} className={cn('flex items-center justify-between gap-3 text-start', FIRST_WIDTH)}>
                    <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="text-sm font-medium text-foreground">{groups(group.id)}</span>
                    </span>
                    <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-out', open && 'rotate-180')} />
                </button>
            </th>
            {roles.map(role => (
                <td key={role.id} className={cn(ROLE_COLUMN, 'border-b text-center')}>
                    <Arrival fresh={role.id === freshRoleId} line={index + 1}>
                        <LevelCell group={group} role={role} onChange={permissions => onPermissionsChange(role.id, permissions)} />
                    </Arrival>
                </td>
            ))}
        </tr>
    )
}

// Wide enough for the longest name, so the bars always slide by the same distance.
const LABEL_SLOT = 46
const SLIDE = { type: 'spring', stiffness: 420, damping: 32 } as const
const ROLL = { type: 'spring', stiffness: 360, damping: 24, mass: 0.7 } as const

// The name rolls like a drum: up a rung it comes from below, down a rung from above.
const rollVariants = {
    enter: (direction: number) => ({ rotateX: direction > 0 ? -95 : 95, y: direction > 0 ? 9 : -9, opacity: 0 }),
    center: { rotateX: 0, y: 0, opacity: 1 },
    exit: (direction: number) => ({ rotateX: direction > 0 ? 95 : -95, y: direction > 0 ? -9 : 9, opacity: 0 }),
}

function LevelCell({ group, role, onChange }: { group: PermissionGroup; role: Role; onChange: (permissions: PermissionKey[]) => void }) {
    const t = useTranslations('dialogs.roles')
    const groups = useTranslations('dialogs.roles.groups')
    const copy = useRoleCopy()
    const granted = new Set(role.permissions)
    const level = groupLevel(group, granted)
    const name = level === 'none' ? t('levels.none') : level === 'custom' ? t('custom') : t(`levels.${TIER_NAMES[level]}`)
    const lit: Tier | 0 = level === 'none' ? 0 : level === 'custom' ? heldTier(group, granted) : level
    const locked = isLockedRole(role)
    const [hovered, setHovered] = useState(false)
    const [last, setLast] = useState({ lit, direction: 1 })
    if (last.lit !== lit) setLast({ lit, direction: lit > last.lit ? 1 : -1 })

    return (
        <TooltipDisabledReason reason={copy.lockedReason(role)}>
            <span className="block" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
                <button
                    type="button"
                    disabled={locked}
                    aria-label={`${groups(group.id)}, ${copy.name(role)}: ${name}`}
                    onFocus={event => event.currentTarget.matches(':focus-visible') && setHovered(true)}
                    onBlur={() => setHovered(false)}
                    onClick={() => onChange(withGroupLevel(role.permissions, group, nextGroupLevel(group, granted)))}
                    className="relative mx-auto flex h-8 w-full items-center justify-center rounded-md transition-[background-color,transform] duration-150 ease-out hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.94] disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:active:scale-100"
                >
                    <LevelBars lit={lit} partial={level === 'custom'} dimmed={locked} />
                    <motion.span
                        aria-hidden
                        className="block overflow-hidden"
                        initial={false}
                        animate={{ width: hovered ? LABEL_SLOT : 0, marginInlineStart: hovered ? 8 : 0, opacity: hovered ? 1 : 0 }}
                        transition={SLIDE}
                    >
                        <span className="relative block h-4 [perspective:240px]" style={{ width: LABEL_SLOT }}>
                            <AnimatePresence initial={false} custom={last.direction}>
                                <motion.span
                                    key={name}
                                    custom={last.direction}
                                    variants={rollVariants}
                                    initial="enter"
                                    animate="center"
                                    exit="exit"
                                    transition={ROLL}
                                    className="absolute inset-0 text-start text-xs leading-4 whitespace-nowrap text-foreground [backface-visibility:hidden] [transform-origin:50%_50%_-8px]"
                                >
                                    {name}
                                </motion.span>
                            </AnimatePresence>
                        </span>
                    </motion.span>
                </button>
            </span>
        </TooltipDisabledReason>
    )
}

const TIERS = [1, 2, 3] as const

function LevelLegend({ look }: { look: LegendLook }) {
    const t = useTranslations('dialogs.roles')
    const inTooltip = look === 'hint'
    const items = TIERS.map(tier => (
        <span key={tier} className={cn('flex h-3.5 items-end gap-1.5 text-[11px] leading-none', !inTooltip && 'text-muted-foreground')}>
            <LevelBars lit={tier} className={inTooltip ? 'text-inherit' : undefined} />
            <span className="leading-[0.9]">{t(`levels.${TIER_NAMES[tier]}`)}</span>
        </span>
    ))
    if (look === 'none') return null
    if (look === 'row') return <span className="flex items-end gap-3">{items}</span>
    if (look === 'stack') return <span className="flex flex-col gap-2">{items}</span>
    return (
        <TooltipLabeled label={<span className="flex flex-col gap-2 py-0.5">{items}</span>} side="bottom" align="start">
            <span className="inline-flex size-6 cursor-help items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground">
                <LevelBars lit={2} />
            </span>
        </TooltipLabeled>
    )
}

// The level as three bars filling up from the bottom, one after the other like a signal; a hand-made
// set shows its highest rung half lit.
// The bars take the colour of the text around them, so they read the same inside a tooltip.
function LevelBars({ lit, partial = false, dimmed = false, className }: { lit: number; partial?: boolean; dimmed?: boolean; className?: string }) {
    return (
        <span aria-hidden className={cn('flex items-end gap-0.5 text-foreground transition-opacity duration-200', dimmed && 'opacity-60', className)}>
            {BAR_HEIGHTS.map((height, index) => {
                const on = index < lit
                const half = partial && index === lit - 1
                return (
                    <span key={height} className={cn('relative w-1 overflow-hidden rounded-full bg-current/25', height)}>
                        <motion.span
                            className="absolute inset-0 origin-bottom rounded-full bg-current"
                            initial={false}
                            animate={{ scaleY: on ? 1 : 0, opacity: half ? 0.45 : 1 }}
                            transition={{ ...BAR_SPRING, delay: on ? index * 0.045 : (2 - index) * 0.03 }}
                        />
                    </span>
                )
            })}
        </span>
    )
}

function PermissionRow({ permissionKey, index, roles, onPermissionsChange }: RowProps & { permissionKey: PermissionKey; index: number }) {
    const label = useTranslations('dialogs.roles.permissions')
    const copy = useRoleCopy()
    return (
        <motion.tr
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: 'easeOut', delay: index * 0.035 } }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12, ease: 'easeIn' } }}
            className="transition-colors hover:bg-accent/40"
        >
            <th scope="row" className={cn(STICKY_FIRST, 'border-b py-2 ps-[2.6rem] pe-4 text-start text-xs font-normal text-muted-foreground')}>
                <span className={cn('block whitespace-normal', PERMISSION_WIDTH)}>{label(permissionKey)}</span>
            </th>
            {roles.map(role => (
                <td key={role.id} className={cn(ROLE_COLUMN, 'border-b text-center')}>
                    <span className="inline-flex h-7 items-center justify-center">
                        <TooltipDisabledReason reason={copy.lockedReason(role)}>
                            <Checkbox
                                size="sm"
                                aria-label={`${label(permissionKey)}, ${copy.name(role)}`}
                                checked={role.permissions.includes(permissionKey)}
                                disabled={isLockedRole(role)}
                                onCheckedChange={value => onPermissionsChange(role.id, withPermission(role.permissions, permissionKey, value === true))}
                            />
                        </TooltipDisabledReason>
                    </span>
                </td>
            ))}
        </motion.tr>
    )
}

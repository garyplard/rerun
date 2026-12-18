'use client'

import { AgentBuddy } from '@rerun/ui/iso-grid'
import { AnimatedList, AnimatedListItem, Marquee, MOTION } from '@rerun/ui/motion'
import { AppCoin, type CatalogEntry } from '@rerun/ui/new-agent'
import { Switch } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { CSSProperties } from 'react'

import { ShaderBand, BRAND_BAND_COLORS } from '@/components/ui/shader-band'
import { EyeIcon, PencilIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// The head of an app's page, on the grain of its colours, says what the account is to the workspace.
// `crew`: the coworkers around the app, the ones holding it linked to it, a click giving it or taking
// it back. `activity`: what they did with it lately. `tools`: what the connection lets them do, read or
// change, scrolling by.
export type VaultAppBandStyle = 'crew' | 'activity' | 'tools'

export type VaultAppCrewMember = { id: string; name: string; on: boolean }
export type VaultAppActivity = { id: string; coworkerId: string; text: string; when: string }
export type VaultAppTool = { name: string; changes: boolean }

export type VaultAppStory = {
    entry: CatalogEntry
    colors?: string[]
    crew: VaultAppCrewMember[]
    everyone: boolean
    activity: VaultAppActivity[]
    actionsThisWeek: number
    tools: VaultAppTool[]
}

type Props = { style: VaultAppBandStyle; story: VaultAppStory; onToggle: (id: string, on: boolean) => void; onEveryone: (on: boolean) => void }

const MOVE = 'transition-[opacity,translate] ease-standard duration-(--motion-base)'

export function VaultAppBand({ style, story, onToggle, onEveryone }: Props) {
    return (
        <div className="relative isolate overflow-hidden rounded-2xl text-white">
            <ShaderBand colors={story.colors ?? BRAND_BAND_COLORS} fade={false} className="-z-10" />
            {style === 'crew' ? <CrewBand story={story} onToggle={onToggle} onEveryone={onEveryone} /> : style === 'activity' ? <ActivityBand story={story} /> : <ToolsBand story={story} />}
        </div>
    )
}

// The app in the middle, its coworkers in a row under it, a line from it to each one that holds it.
function CrewBand({ story, onToggle, onEveryone }: Omit<Props, 'style'>) {
    const t = useTranslations('vault')
    const crew = story.crew.slice(0, 7)
    const spot = (at: number) => ((at + 0.5) / crew.length) * 100
    return (
        <div className="flex flex-col gap-2 px-4 pt-5 pb-4 @lg:px-8">
            <label className="flex items-center gap-2 self-end rounded-full bg-black/25 py-1 ps-3 pe-1 text-xs backdrop-blur-md">
                {t('row.everyone')}
                <Switch checked={story.everyone} onCheckedChange={onEveryone} aria-label={t('row.everyone')} />
            </label>
            <div className="flex justify-center">
                <motion.span {...MOTION.pop} className="rounded-full shadow-[0_18px_40px_-12px_rgba(0,0,0,0.6)]">
                    <AppCoin app={story.entry} size={60} />
                </motion.span>
            </div>
            <svg aria-hidden viewBox="0 0 100 40" preserveAspectRatio="none" className="-my-1 h-14 w-full overflow-visible">
                {crew.map((member, at) => {
                    const linked = story.everyone || member.on
                    return <path key={member.id} d={`M50 0 C50 22 ${spot(at)} 18 ${spot(at)} 40`} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={linked ? 1.5 : 1} strokeDasharray={linked ? undefined : '3 4'} className={cn('stroke-white transition-opacity ease-standard duration-(--motion-base)', linked ? 'opacity-80' : 'opacity-20')} />
                })}
            </svg>
            <div style={{ '--crew': crew.length } as CSSProperties}>
                <AnimatedList className="grid grid-cols-[repeat(var(--crew),minmax(0,1fr))]">
                    {crew.map(member => {
                        const linked = story.everyone || member.on
                        return (
                            <AnimatedListItem key={member.id} className="flex justify-center">
                                <button type="button" aria-pressed={linked}
                                    aria-label={member.name}
                                    title={member.name} disabled={story.everyone} onClick={() => onToggle(member.id, !member.on)} className="group flex min-w-0 flex-col items-center gap-1.5 disabled:cursor-default">
                                    <span className={cn(MOVE, linked ? 'opacity-100' : 'opacity-40 group-hover:opacity-70', 'group-enabled:group-hover:-translate-y-0.5')}>
                                        <AgentBuddy agentId={member.id} size={44} animated={linked} />
                                    </span>
                                    <span className={cn('max-w-full truncate text-xs @max-lg:hidden', MOVE, linked ? 'text-white' : 'text-white/55')}>{member.name}</span>
                                </button>
                            </AnimatedListItem>
                        )
                    })}
                </AnimatedList>
            </div>
        </div>
    )
}

// The count of the week, and the last things the coworkers did with the app, the newest on top.
function ActivityBand({ story }: { story: VaultAppStory }) {
    const t = useTranslations('vault')
    return (
        <div className="flex flex-col gap-4 p-4 @2xl:flex-row @2xl:items-center @2xl:gap-8 @2xl:p-8">
            <motion.div {...MOTION.rise} className="flex shrink-0 items-center gap-4 @2xl:flex-col @2xl:items-start @2xl:gap-2">
                <AppCoin app={story.entry} size={44} />
                <div>
                    <p className="text-4xl font-semibold tracking-tight tabular-nums">{story.actionsThisWeek}</p>
                    <p className="text-sm text-white/80">{t('apps.actionsThisWeek', { count: story.actionsThisWeek })}</p>
                </div>
            </motion.div>
            {story.activity.length > 0 ? (
                <AnimatedList className="flex min-w-0 flex-1 flex-col gap-2">
                    {story.activity.slice(0, 3).map((item, at) => (
                        <AnimatedListItem key={item.id}>
                            <div className={cn('flex items-center gap-3 rounded-xl bg-black/40 p-2.5 pe-3 backdrop-blur-md', at > 0 && 'bg-black/25')}>
                                <AgentBuddy agentId={item.coworkerId} size={30} animated={at === 0} />
                                <span className="min-w-0 flex-1 truncate text-sm">{item.text}</span>
                                <span className="shrink-0 text-xs text-white/60">{item.when}</span>
                            </div>
                        </AnimatedListItem>
                    ))}
                </AnimatedList>
            ) : (
                <p className="flex-1 text-sm text-white/80">{t('apps.noActivity')}</p>
            )}
        </div>
    )
}

// How many tools the connection gives, then each one in two rows going by: an eye reads, a pencil changes.
function ToolsBand({ story }: { story: VaultAppStory }) {
    const t = useTranslations('vault')
    const changes = story.tools.filter(tool => tool.changes).length
    const half = Math.ceil(story.tools.length / 2)
    const rows = [story.tools.slice(0, half), story.tools.slice(half)].filter(row => row.length > 0)
    const chip = (tool: VaultAppTool, index: number) => (
        <span key={`${tool.name}-${index}`} className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/35 px-3 py-1.5 text-sm backdrop-blur-md">
            {tool.changes ? <PencilIcon className="size-3 text-white/80" /> : <EyeIcon className="size-3 text-white/60" />}
            {toolLabel(tool.name, story.entry.slug)}
        </span>
    )
    return (
        <div className="flex flex-col gap-4 py-5 @lg:py-7">
            <motion.div {...MOTION.rise} className="flex items-center gap-3 px-4 @lg:px-8">
                <AppCoin app={story.entry} size={44} />
                <div>
                    <p className="text-2xl font-semibold tracking-tight">{t('apps.toolCount', { count: story.tools.length })}</p>
                    <p className="text-sm text-white/80">{t('apps.toolsChange', { count: changes })}</p>
                </div>
            </motion.div>
            <div className="flex flex-col gap-2">
                {rows.map((row, at) => (
                    <Marquee key={at} reverse={at % 2 === 1} speed={at % 2 === 1 ? 'slow' : 'base'}>
                        {[...row, ...row].map(chip)}
                    </Marquee>
                ))}
            </div>
        </div>
    )
}

// A tool as a person reads it: `linear_search_issues`, `GMAIL_SEND_EMAIL` or `createPaymentLink` become
// "Search issues", "Send email", "Create payment link". The app's own name in front of it goes.
export function toolLabel(name: string, appSlug: string): string {
    const words = name
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .split(/[\s_\-.]+/)
        .filter(Boolean)
        .map(word => word.toLowerCase())
    const app = appSlug.toLowerCase().split('-')
    const rest = words.slice(0, app.length).join(' ') === app.join(' ') && words.length > app.length ? words.slice(app.length) : words
    const sentence = rest.join(' ')
    return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

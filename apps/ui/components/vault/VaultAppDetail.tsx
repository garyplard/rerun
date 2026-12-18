'use client'

import { BorderBeam } from '@rerun/ui'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { StatusDot } from '@rerun/ui/primitives'
import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { PanelScroller } from '@/components/ui/panel-list'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ChevronRightIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { VaultAppBand, type VaultAppBandStyle, type VaultAppStory } from './VaultAppBand'
import { VaultCoworkerFaces, useUsedByText, type VaultUsage } from './VaultCoworkerFaces'
import { usedBySummary } from './vault-text'

// `onSignIn`: the account was signed out, its tile carries the way back in.
export type VaultAppAccount = { key: string; label: string; status: ReactNode; attention: boolean; onOpen: () => void; onSignIn?: () => void }

type Props = {
    band: VaultAppBandStyle
    app: { name: string; icon: (size: 'xs' | 'md') => ReactNode; story: VaultAppStory }
    accounts: VaultAppAccount[]
    activeKey: string
    usage: VaultUsage
    envKeys: string[]
    onToggle: (coworkerId: string, on: boolean) => void
    onEveryone: (on: boolean) => void
    onCoworkers: () => void
    onAddAccount: () => void
    onChangeCredentials?: () => void
    addReason?: string
    footer: ReactNode
}

// The look of the kit's new lists, as on the Vault's first page (VaultAppsPage).
const TILE = 'rounded-xl bg-muted/50'
const TILE_HOVER = 'bg-linear-to-br from-transparent to-transparent transition-colors ease-standard duration-(--motion-fast) hover:from-accent'

// One app of the Vault: what it lets a coworker do on a band of its colours, then its accounts, the
// coworkers that use it and its keys.
export function VaultAppDetail(props: Props) {
    const { band, app, onToggle, onEveryone, footer } = props
    return (
        <div className="@container flex h-full flex-col">
            <PanelScroller className="space-y-6 p-4">
                <VaultAppBand style={band} story={app.story} onToggle={onToggle} onEveryone={onEveryone} />
                <Setup {...props} />
            </PanelScroller>
            <div className="flex shrink-0 justify-end border-t px-4 py-3">{footer}</div>
        </div>
    )
}

function Setup({ band, app, accounts, activeKey, usage, envKeys, onCoworkers, onAddAccount, onChangeCredentials, addReason }: Props) {
    const t = useTranslations('vault')
    const summary = usedBySummary(usage, useUsedByText())
    return (
        <>
            <Block
                title={t('apps.accounts')}
                action={
                    <TooltipDisabledReason reason={addReason}>
                        <Button size="xs" variant="outline" disabled={!!addReason} onClick={onAddAccount}>
                            <PlusIcon />
                            {t('apps.addAccount')}
                        </Button>
                    </TooltipDisabledReason>
                }
            >
                <AnimatedList appearOnMount={false} className="grid grid-cols-1 gap-2 @2xl:grid-cols-2">
                    {accounts.map(account => (
                        <AnimatedListItem key={account.key}>
                            <AccountTile account={account} icon={app.icon('md')} active={account.key === activeKey} chosen={accounts.length > 1 && account.key === activeKey} />
                        </AnimatedListItem>
                    ))}
                </AnimatedList>
            </Block>
            {band !== 'crew' && (
                <Block title={t('apps.coworkers')}>
                    <button type="button" onClick={onCoworkers} className={cn(TILE, TILE_HOVER, 'flex w-full min-w-0 items-center gap-3 p-3 text-start')}>
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm text-foreground">{t('apps.whoUses', { app: app.name })}</span>
                            <span className="truncate text-xs text-muted-foreground">{summary}</span>
                        </span>
                        <VaultCoworkerFaces usage={usage} size={26} />
                        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                </Block>
            )}
            {envKeys.length > 0 && (
                <Block
                    title={t('apps.credentials')}
                    action={
                        onChangeCredentials && (
                            <Button size="xs" variant="outline" onClick={onChangeCredentials}>
                                {t('detail.changeCredentials')}
                            </Button>
                        )
                    }
                >
                    <div className="flex flex-wrap gap-1.5">
                        {envKeys.map(key => (
                            <code key={key} className="break-all rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">
                                {key}
                            </code>
                        ))}
                    </div>
                </Block>
            )}
        </>
    )
}

// One account of the app. The one open among several carries the beam of a choice.
function AccountTile({ account, icon, active, chosen }: { account: VaultAppAccount; icon: ReactNode; active: boolean; chosen: boolean }) {
    const t = useTranslations('vault')
    return (
        <div className={cn(TILE, TILE_HOVER, 'relative flex h-full min-w-0 items-center gap-3 p-3')}>
            {chosen && <BorderBeam animated pattern="arcs" tone="white" glow />}
            <button type="button" aria-current={active ? 'true' : undefined} aria-label={account.label} onClick={account.onOpen} className="absolute inset-0 rounded-[inherit]" />
            {icon}
            <span className={cn('min-w-0 flex-1 truncate text-sm', active ? 'font-medium text-foreground' : 'text-muted-foreground')}>{account.label}</span>
            {account.onSignIn ? (
                <Button size="xs" variant="outline" className="relative" onClick={account.onSignIn}>
                    {t('apps.signIn')}
                </Button>
            ) : account.attention ? (
                account.status
            ) : (
                <StatusDot tone="success" label={t('status.connected')} />
            )}
        </div>
    )
}

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <header className="flex min-h-7 items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-foreground">{title}</h3>
                {action}
            </header>
            {children}
        </section>
    )
}

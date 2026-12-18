'use client'

import { SERVICE_CATEGORIES, type ServiceCategory } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { CompassIcon, LockKeyholeIcon, PlusIcon, SearchIcon } from '@/lib/icons'
import { resolveServiceIcon } from '@/lib/services/icons'
import { cn } from '@/lib/utils'
import type { VaultCatalogApp } from '@/lib/vault/types'
import type { VaultListItem } from './VaultList'
import { ConnectedGrid, groupByApp, matches, NoMatch, Tiles, VaultCategoryApps, VaultDiscover } from './VaultAppsPage'

// What the side of the Vault opens: the catalog to discover, the accounts it holds, or one category.
export type VaultSection = 'discover' | 'installed' | ServiceCategory

type AsideProps = {
    section: VaultSection | null
    onSection: (section: VaultSection) => void
    query: string
    onQuery: (query: string) => void
    installed: number
    catalog: VaultCatalogApp[] | null
    onCustom: () => void
    addReason?: string
}

const ROW = 'flex w-full min-w-0 shrink-0 items-center gap-3 rounded-lg px-2 py-1.5 text-start text-sm transition-colors ease-standard duration-(--motion-fast)'
const rowTone = (active: boolean) => (active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground')

// The side of the Vault, like the Settings: search on top, the accounts it holds, then every category
// of the catalog with how many apps it has. On a narrow dialog it lies across the top and scrolls.
export function VaultAppsAside({ section, onSection, query, onQuery, installed, catalog, onCustom, addReason }: AsideProps) {
    const t = useTranslations('vault')
    const tServices = useTranslations('services')
    const counts = useMemo(() => {
        const byCategory = new Map<string, number>()
        for (const app of catalog ?? []) byCategory.set(app.category, (byCategory.get(app.category) ?? 0) + 1)
        return byCategory
    }, [catalog])
    const categories = SERVICE_CATEGORIES.filter(category => (counts.get(category) ?? 0) > 0)
    const searching = query.trim().length > 0
    const row = (value: VaultSection, label: string, icon: ReactNode, count: number | null) => (
        <button key={value} type="button" aria-current={!searching && section === value ? 'page' : undefined} onClick={() => onSection(value)} className={cn(ROW, rowTone(!searching && section === value), '@max-2xl:w-auto')}>
            {icon}
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {count !== null && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
        </button>
    )

    return (
        <nav className="flex min-h-0 flex-col border-b bg-muted/30 @2xl:border-e @2xl:border-b-0">
            <div className="shrink-0 p-2">
                <div className="relative">
                    <SearchIcon className="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input value={query} onChange={event => onQuery(event.target.value)} placeholder={t('apps.search')} aria-label={t('apps.search')} className="h-9 ps-8" />
                </div>
            </div>
            <ScrollFade className="min-h-0 flex-1 @max-2xl:hidden">
                <div className="flex flex-col gap-0.5 p-2 pt-1">
                    {row('discover', t('apps.discover'), <Icon icon={CompassIcon} size="sm" />, null)}
                    {installed > 0 && row('installed', t('apps.installed'), <Icon icon={LockKeyholeIcon} size="sm" />, installed)}
                    <p className="px-2 pt-4 pb-1 text-xs font-medium text-muted-foreground">{t('apps.categories')}</p>
                    {categories.map(category => row(category, tServices(`categories.${category}`), <Icon icon={resolveServiceIcon(null, category)} size="sm" />, counts.get(category) ?? 0))}
                </div>
            </ScrollFade>
            <div className="flex gap-1 overflow-x-auto px-2 pb-2 @2xl:hidden">
                {row('discover', t('apps.discover'), null, null)}
                {installed > 0 && row('installed', t('apps.installed'), null, installed)}
                {categories.map(category => row(category, tServices(`categories.${category}`), null, counts.get(category) ?? 0))}
            </div>
            <div className="shrink-0 border-t p-2 @max-2xl:hidden">
                <TooltipDisabledReason reason={addReason}>
                    <Button size="sm" variant="outline" className="w-full" disabled={!!addReason} onClick={onCustom}>
                        <PlusIcon />
                        {t('apps.custom')}
                    </Button>
                </TooltipDisabledReason>
            </div>
        </nav>
    )
}

type PaneProps = { section: VaultSection; query: string; connected: VaultListItem[]; catalog: VaultCatalogApp[] | null; featured: string[]; onConnect: (app: VaultCatalogApp) => void; onSection: (section: VaultSection) => void }

// What the side opened: the accounts held, a category on its grain, or what the search found.
export function VaultSectionPane({ section, query, connected, catalog, featured, onConnect, onSection }: PaneProps) {
    const accountsOf = useMemo(() => groupByApp(connected), [connected])
    if (query.trim()) {
        const found = (catalog ?? []).filter(app => matches(app, query))
        return <ScrollFade className="@container min-h-0 flex-1 p-4">{found.length > 0 ? <Tiles apps={found} accountsOf={accountsOf} onConnect={onConnect} appear /> : <NoMatch query={query} />}</ScrollFade>
    }
    if (section === 'discover') return <VaultDiscover catalog={catalog} featured={featured} connected={connected} onConnect={onConnect} onCategory={onSection} />
    if (section === 'installed')
        return (
            <ScrollFade className="@container min-h-0 flex-1 p-4">
                <ConnectedGrid items={connected} />
            </ScrollFade>
        )
    return <VaultCategoryApps category={section} apps={(catalog ?? []).filter(app => app.category === section)} connected={connected} onConnect={onConnect} />
}

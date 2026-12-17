'use client'

import { RolesMatrix, type LegendLook } from '@/components/settings/roles/RolesMatrix'
import type { PermissionKey, Role, RoleMember } from '@/components/settings/roles/permission-catalog'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { Button } from '@/components/ui/button'
import { PlusIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'

export type WorkspaceRolesViewProps = {
    roles: Role[]
    members: RoleMember[]
    onPermissionsChange: (roleId: string, permissions: PermissionKey[]) => void
    onCreate: () => void
    onDuplicate: (role: Role) => void
    onDelete: (role: Role) => void
    legend?: LegendLook
}

// The Roles page of the Settings dialog: every role side by side, what each one may do.
export function WorkspaceRolesView({ onCreate, ...matrix }: WorkspaceRolesViewProps) {
    const t = useTranslations('dialogs.roles')

    useSettingsSubPage({
        key: 'roles',
        description: t('description'),
        actions: (
            <Button size="sm" onClick={onCreate}>
                <PlusIcon />
                <span className="max-sm:sr-only">{t('newRole')}</span>
            </Button>
        ),
    })

    return <RolesMatrix {...matrix} />
}

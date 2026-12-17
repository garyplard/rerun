'use client'

import { DEFAULT_ROLE_IDS, type DefaultRoleId, type Role } from '@/components/settings/roles/permission-catalog'
import { useTranslations } from 'next-intl'

function defaultRoleId(role: Role): DefaultRoleId | null {
    if (role.kind !== 'admin' && role.kind !== 'default') return null
    return (DEFAULT_ROLE_IDS as readonly string[]).includes(role.id) ? (role.id as DefaultRoleId) : null
}

// A default role speaks the person's language; a role someone wrote keeps the words they chose.
export function useRoleCopy() {
    const t = useTranslations('dialogs.roles')
    return {
        name: (role: Role) => {
            const id = defaultRoleId(role)
            return id ? t(`defaults.${id}.name`) : (role.name ?? '')
        },
        lockedReason: (role: Role) => {
            if (role.kind === 'admin') return t('locked.admin')
            if (role.kind === 'organization') return t('locked.organization', { organization: role.organizationName ?? '' })
            return undefined
        },
    }
}

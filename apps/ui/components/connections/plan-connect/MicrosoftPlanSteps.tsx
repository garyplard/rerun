'use client'

import { useTranslations } from 'next-intl'

import type { MicrosoftDeviceAuth } from '@/components/connections/use-microsoft-sign-in'

import { DeviceCodePlanSteps } from './DeviceCodePlanSteps'
import type { TrackStep } from './ForemanTrack'

export function MicrosoftPlanSteps({ auth, lastStep }: { auth: MicrosoftDeviceAuth; lastStep: (linked: boolean) => TrackStep }) {
    const t = useTranslations('connections.microsoft')
    return <DeviceCodePlanSteps auth={auth} lastStep={lastStep} provider="microsoft" t={t} />
}

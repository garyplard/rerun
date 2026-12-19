'use client'

import { useTranslations } from 'next-intl'

import type { GrokDeviceAuth } from '@/components/connections/use-grok-device-auth'

import { DeviceCodePlanSteps } from './DeviceCodePlanSteps'
import type { TrackStep } from './ForemanTrack'

export function GrokPlanSteps({ auth, lastStep }: { auth: GrokDeviceAuth; lastStep: (linked: boolean) => TrackStep }) {
    const t = useTranslations('connections.grok')
    return <DeviceCodePlanSteps auth={auth} lastStep={lastStep} provider="grok" t={t} />
}

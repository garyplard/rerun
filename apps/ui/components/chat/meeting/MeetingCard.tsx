'use client'

import { isMeetingPlanned, isMeetingSettled, meetingOfStarted, type Meeting, type StartedMeeting } from '@rerun/contracts'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { leaveMeetingAction, meetingAction, retryMeetingAction } from '@/app/api/_actions/meetings.actions'
import { MeetingBlock } from '@/components/chat/meeting/MeetingBlock'
import { useErrorText } from '@/hooks/useErrorText'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'

const POLL_MS = 5_000
const PLANNED_POLL_MS = 60_000

// A coworker's video call, in the chat where it was sent into it: read again every few seconds while
// the call goes on, then once more for the summary it writes after.
export function MeetingCard({ started }: { started: StartedMeeting }) {
    const errorText = useErrorText()
    const [meeting, setMeeting] = useState<Meeting | null>(null)
    const [gone, setGone] = useState(false)
    const [acting, setActing] = useState(false)

    const read = useCallback(async () => {
        const res = await meetingAction(started.agentId, started.meetingId).catch(() => null)
        if (!res?.ok) return
        if ('gone' in res) return setGone(true)
        setMeeting(res.meeting)
    }, [started.agentId, started.meetingId])

    // Once over, the summary comes a minute or two later: the card keeps reading until it is there.
    const settled = gone || (meeting !== null && isMeetingSettled(meeting))
    const poll = useCallback(() => (settled ? undefined : read()), [read, settled])
    const shown = meeting ?? meetingOfStarted(started)
    useVisibleInterval(poll, isMeetingPlanned(started, shown) ? PLANNED_POLL_MS : POLL_MS)

    const act = async (action: typeof leaveMeetingAction) => {
        setActing(true)
        const res = await action(started.agentId, started.meetingId)
        setActing(false)
        if (!res.ok) return toast.error(errorText(res))
        if ('meeting' in res) setMeeting(res.meeting)
    }

    return <MeetingBlock meeting={shown} busy={acting} onOpen={() => window.open(shown.url, '_blank', 'noopener,noreferrer')} onLeave={() => void act(leaveMeetingAction)} onRetry={() => void act(retryMeetingAction)} />
}

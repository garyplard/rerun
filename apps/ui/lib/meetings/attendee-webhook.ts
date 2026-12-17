import type { MeetingFailure, MeetingUpdate } from '@rerun/contracts'
import { z } from 'zod'

// What Attendee posts to a bot's webhook, read into what the engine keeps of the call.

export const attendeeEnvelopeSchema = z.object({
    idempotency_key: z.string().optional(),
    bot_id: z.string(),
    bot_metadata: z.unknown().optional(),
    trigger: z.string(),
    data: z.record(z.string(), z.unknown()).default({}),
})
export type AttendeeEnvelope = z.infer<typeof attendeeEnvelopeSchema>

const INVALID_LINK = new Set(['meeting_not_found', 'unpublished_zoom_app', 'zoom_meeting_status_failed'])
const DENIED = new Set(['request_to_join_denied', 'waiting_room_timeout_exceeded', 'login_required', 'zoom_app_cannot_join_anonymously', 'blocked_by_captcha', 'meeting_not_started_waiting_for_host'])

function failureOf(subType: string | null, metadata: unknown): MeetingFailure | undefined {
    if (subType && INVALID_LINK.has(subType)) return 'invalidLink'
    if (subType && DENIED.has(subType)) return 'denied'
    // Only Teams says who took the bot out of the call.
    if (metadata && typeof metadata === 'object' && Object.keys(metadata).some(key => key.startsWith('remover'))) return 'removed'
    return undefined
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)

function atOf(data: Record<string, unknown>, fallback: string): string {
    const created = str(data.created_at)
    if (created) return created
    const ms = typeof data.timestamp_ms === 'number' ? data.timestamp_ms : null
    return ms ? new Date(ms).toISOString() : fallback
}

function stateUpdate(data: Record<string, unknown>, at: string): MeetingUpdate | null {
    const state = str(data.new_state)
    const failure = failureOf(str(data.event_sub_type), data.event_metadata)
    switch (state) {
        case 'joining':
            return { kind: 'state', at, state: 'joining' }
        case 'waiting_room':
            return { kind: 'state', at, state: 'waiting' }
        case 'joined_not_recording':
        case 'joined_recording':
        case 'joined_recording_paused':
        case 'joined_recording_permission_denied':
            return { kind: 'state', at, state: 'live' }
        case 'fatal_error':
            return { kind: 'state', at, state: 'failed', ...(failure ? { failure } : {}) }
        // The call is over as soon as the bot works on what it heard (`post_processing`): that step is also
        // the one that says who took it out of the call.
        case 'leaving':
        case 'post_processing':
        case 'ended':
            // A bot turned away at the door, or taken out of the call, also ends: that is a failure, not a call that ended.
            return failure ? { kind: 'state', at, state: 'failed', failure } : { kind: 'state', at, state: 'ended' }
        default:
            return null
    }
}

export function meetingUpdateOf(envelope: AttendeeEnvelope, now: string = new Date().toISOString()): MeetingUpdate | null {
    const { data } = envelope
    const at = atOf(data, now)
    switch (envelope.trigger) {
        case 'bot.state_change':
            return stateUpdate(data, at)
        case 'chat_messages.update': {
            const text = str(data.text)
            return text ? { kind: 'chat', at, from: str(data.sender_name) ?? 'Someone', text } : null
        }
        case 'transcript.update': {
            const transcription = data.transcription && typeof data.transcription === 'object' ? (data.transcription as Record<string, unknown>) : {}
            const text = str(transcription.transcript)
            return text ? { kind: 'transcript', at, speaker: str(data.speaker_name) ?? 'Someone', text } : null
        }
        default:
            return null
    }
}

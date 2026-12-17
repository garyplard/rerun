import { describe, expect, it } from 'vitest'

import { attendeeEnvelopeSchema, meetingUpdateOf } from './attendee-webhook'

const NOW = '2026-12-17T14:00:00.000Z'

const envelope = (trigger: string, data: Record<string, unknown>) => attendeeEnvelopeSchema.parse({ idempotency_key: 'k1', bot_id: 'bot_1', bot_metadata: { workspaceId: '7', agentId: 'a1', meetingId: 'm1' }, trigger, data })
const stateChange = (new_state: string, extra: Record<string, unknown> = {}) => envelope('bot.state_change', { new_state, old_state: 'joining', created_at: NOW, event_type: 'x', event_sub_type: null, ...extra })

describe('meetingUpdateOf', () => {
    it('reads the states of the bot into the states of the meeting', () => {
        expect(meetingUpdateOf(stateChange('joining'))).toEqual({ kind: 'state', at: NOW, state: 'joining' })
        expect(meetingUpdateOf(stateChange('waiting_room'))).toEqual({ kind: 'state', at: NOW, state: 'waiting' })
        expect(meetingUpdateOf(stateChange('joined_recording'))).toEqual({ kind: 'state', at: NOW, state: 'live' })
        expect(meetingUpdateOf(stateChange('joined_not_recording'))).toEqual({ kind: 'state', at: NOW, state: 'live' })
        expect(meetingUpdateOf(stateChange('post_processing', { event_type: 'left_meeting' }))).toEqual({ kind: 'state', at: NOW, state: 'ended' })
        expect(meetingUpdateOf(stateChange('ended', { event_type: 'post_processing_completed' }))).toEqual({ kind: 'state', at: NOW, state: 'ended' })
        expect(meetingUpdateOf(stateChange('scheduled'))).toBeNull()
    })

    it('tells a link that opens no call, a host who said no and a bot taken out of the call apart', () => {
        // As Attendee sends them: a bot turned away goes to `fatal_error` through `could_not_join_meeting`,
        // a bot taken out of the call to `post_processing` through `meeting_ended`, with who removed it.
        const couldNotJoin = (event_sub_type: string) => stateChange('fatal_error', { event_type: 'could_not_join_meeting', event_sub_type })
        expect(meetingUpdateOf(couldNotJoin('meeting_not_found'))).toEqual({ kind: 'state', at: NOW, state: 'failed', failure: 'invalidLink' })
        expect(meetingUpdateOf(couldNotJoin('request_to_join_denied'))).toEqual({ kind: 'state', at: NOW, state: 'failed', failure: 'denied' })
        expect(meetingUpdateOf(couldNotJoin('waiting_room_timeout_exceeded'))).toEqual({ kind: 'state', at: NOW, state: 'failed', failure: 'denied' })
        expect(meetingUpdateOf(stateChange('post_processing', { event_type: 'meeting_ended', event_metadata: { remover_name: 'Sam', remover_uuid: 'u1' } }))).toEqual({ kind: 'state', at: NOW, state: 'failed', failure: 'removed' })
        expect(meetingUpdateOf(stateChange('fatal_error', { event_type: 'fatal_error', event_sub_type: 'heartbeat_timeout' }))).toEqual({ kind: 'state', at: NOW, state: 'failed' })
    })

    it('passes on what is written in the call chat and what is said, with who said it', () => {
        expect(meetingUpdateOf(envelope('chat_messages.update', { text: 'Where is the Q4 forecast?', sender_name: 'Sam', timestamp_ms: Date.parse(NOW) }))).toEqual({ kind: 'chat', at: NOW, from: 'Sam', text: 'Where is the Q4 forecast?' })
        expect(meetingUpdateOf(envelope('transcript.update', { speaker_name: 'Priya', timestamp_ms: Date.parse(NOW), transcription: { transcript: 'Let us look at Acme.' } }))).toEqual({ kind: 'transcript', at: NOW, speaker: 'Priya', text: 'Let us look at Acme.' })
        expect(meetingUpdateOf(envelope('transcript.update', { speaker_name: 'Priya', transcription: { transcript: '  ' } }), NOW)).toBeNull()
        expect(meetingUpdateOf(envelope('participant_events.join_leave', { participant_name: 'Sam' }), NOW)).toBeNull()
    })
})

import { createHmac, timingSafeEqual } from 'node:crypto'

import { appUrl } from '@/lib/app-url'

// The bots that sit in a call for a coworker run on Attendee (github.com/attendee-labs/attendee), hosted
// next to the hub: its key never leaves this server. Without ATTENDEE_API_URL and ATTENDEE_API_KEY the
// hub has no bot to send, and the engines offer no meeting tools.

const CALL_TIMEOUT_MS = 15_000
// Long enough for a long meeting, short enough that a bot nobody dismissed does not sit there all day.
const MAX_UPTIME_SECONDS = 2 * 60 * 60
// Left alone once everyone else hung up, the bot leaves rather than waiting for a call that is over.
const ALONE_TIMEOUT_SECONDS = 120
const WAITING_ROOM_TIMEOUT_SECONDS = 15 * 60

const WEBHOOK_TRIGGERS = ['bot.state_change', 'chat_messages.update', 'transcript.update'] as const

export type AttendeeConfig = { baseUrl: string; apiKey: string }

export function attendeeConfig(): AttendeeConfig | null {
    const baseUrl = process.env.ATTENDEE_API_URL?.trim().replace(/\/+$/, '')
    const apiKey = process.env.ATTENDEE_API_KEY?.trim()
    return baseUrl && apiKey ? { baseUrl, apiKey } : null
}

export type BotMetadata = { workspaceId: string; agentId: string; meetingId: string }

// The webhook of a bot carries a token signed from what it was created for: a delivery for another
// workspace's meeting, or forged by anyone who is not Attendee, is refused without reading the body twice.
export function webhookToken(metadata: BotMetadata, apiKey: string): string {
    return createHmac('sha256', apiKey).update(`${metadata.workspaceId}\n${metadata.agentId}\n${metadata.meetingId}`).digest('base64url')
}

export function webhookTokenMatches(token: string, metadata: BotMetadata, apiKey: string): boolean {
    const expected = Buffer.from(webhookToken(metadata, apiKey))
    const given = Buffer.from(token)
    return expected.length === given.length && timingSafeEqual(expected, given)
}

// Attendee may reach the hub by another address than people do (the same private network).
function webhookBase(): string {
    return (process.env.ATTENDEE_WEBHOOK_BASE_URL?.trim() || appUrl()).replace(/\/+$/, '')
}

export class AttendeeError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message)
    }
}

async function call<T>(config: AttendeeConfig, path: string, init: { method: string; body?: unknown }): Promise<T> {
    const res = await fetch(`${config.baseUrl}/api/v1${path}`, {
        method: init.method,
        headers: { Authorization: `Token ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    })
    const text = await res.text()
    if (!res.ok) throw new AttendeeError(`attendee ${init.method} ${path} failed: ${res.status} ${text.slice(0, 500)}`, res.status)
    return (text ? JSON.parse(text) : null) as T
}

export type AttendeeBot = { id: string; state: string; metadata?: Record<string, unknown> | null }

export type BotImage = { type: 'image/png' | 'image/jpeg'; data: string }

export async function createBot(config: AttendeeConfig, params: { url: string; botName: string; image: BotImage | null; joinAt?: string; metadata: BotMetadata }): Promise<AttendeeBot> {
    return call<AttendeeBot>(config, '/bots', {
        method: 'POST',
        body: {
            meeting_url: params.url,
            bot_name: params.botName,
            ...(params.image ? { bot_image: params.image } : {}),
            ...(params.joinAt ? { join_at: params.joinAt } : {}),
            metadata: params.metadata,
            webhooks: [{ url: `${webhookBase()}/api/webhooks/attendee/${webhookToken(params.metadata, config.apiKey)}`, triggers: WEBHOOK_TRIGGERS }],
            transcription_settings: { meeting_closed_captions: {} },
            // Only the captions and the chat are read: no audio or video of the call is kept.
            recording_settings: { format: 'none' },
            automatic_leave_settings: {
                max_uptime_seconds: MAX_UPTIME_SECONDS,
                only_participant_in_meeting_timeout_seconds: ALONE_TIMEOUT_SECONDS,
                waiting_room_timeout_seconds: WAITING_ROOM_TIMEOUT_SECONDS,
            },
        },
    })
}

export async function getBot(config: AttendeeConfig, botId: string): Promise<AttendeeBot> {
    return call<AttendeeBot>(config, `/bots/${encodeURIComponent(botId)}`, { method: 'GET' })
}

export async function sendChatMessage(config: AttendeeConfig, botId: string, message: string): Promise<void> {
    await call(config, `/bots/${encodeURIComponent(botId)}/send_chat_message`, { method: 'POST', body: { to: 'everyone', message } })
}

const DONE_STATES = new Set(['post_processing', 'ended', 'fatal_error', 'data_deleted'])

// Out of the call for good: it cannot be sent away again, and tells nothing more.
export const isBotDone = (bot: AttendeeBot): boolean => DONE_STATES.has(bot.state)

// A bot still waiting for its hour is deleted, and says nothing more; one already on its way leaves the
// call, and tells its end.
export async function dismissBot(config: AttendeeConfig, bot: AttendeeBot): Promise<'deleted' | 'leaving'> {
    if (bot.state === 'scheduled') {
        await call(config, `/bots/${encodeURIComponent(bot.id)}`, { method: 'DELETE' })
        return 'deleted'
    }
    await call(config, `/bots/${encodeURIComponent(bot.id)}/leave`, { method: 'POST' })
    return 'leaving'
}

export function metadataOf(value: unknown): BotMetadata | null {
    if (!value || typeof value !== 'object') return null
    const { workspaceId, agentId, meetingId } = value as Record<string, unknown>
    if (typeof workspaceId !== 'string' || typeof agentId !== 'string' || typeof meetingId !== 'string') return null
    return { workspaceId, agentId, meetingId }
}

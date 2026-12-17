import { MEETING_HUB_REFUSALS, type MeetingHubRefusal, type MeetingHubRequest } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubLinked, hubRead, type HubCaller } from '../runtime/hub-fetch.js'

const TIMEOUT_MS = 20_000
// The hub draws the coworker's portrait (up to 8 s) before it asks the bot service (up to 15 s): the
// engine waits past both, so a bot that does enter the call always has its meeting.
const JOIN_TIMEOUT_MS = 30_000
const ASK_TIMEOUT_MS = 10_000
// The hub reads it from its env: a bot service set up later reaches the engine within this long.
const CACHE_MS = 5 * 60_000

let cached: { enabled: boolean; at: number } | null = null
let inFlight: Promise<boolean> | null = null

// Whether the hub sends bots into calls (a self-hosted one without an Attendee server does not). A hub
// that does not answer keeps the last answer, and offers nothing until it gave one.
async function askHub(): Promise<boolean> {
    try {
        const read = await hubRead(HUB_ROUTES.meetings, {}, { timeoutMs: ASK_TIMEOUT_MS }, async res => (res.ok ? ((await res.json().catch(() => null)) as { enabled?: unknown } | null) : null))
        const enabled = read?.value?.enabled === true
        cached = { enabled, at: Date.now() }
        return enabled
    } catch (err) {
        logger.warn({ err }, 'could not ask the hub whether it sends bots into calls')
        return cached?.enabled ?? false
    }
}

export async function meetingsOffered(): Promise<boolean> {
    if (!hubLinked()) return false
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.enabled
    inFlight ??= askHub().finally(() => {
        inFlight = null
    })
    return inFlight
}

// For the tool settings, which read it without waiting.
export function meetingsOfferedSoFar(): boolean {
    return hubLinked() && (cached?.enabled ?? false)
}


export type HubAnswer<T> = { ok: true; value: T } | { ok: false; refusal: MeetingHubRefusal }

const isRefusal = (value: unknown): value is MeetingHubRefusal => (MEETING_HUB_REFUSALS as readonly string[]).includes(value as string)

async function ask<T>(caller: HubCaller, request: MeetingHubRequest): Promise<HubAnswer<T>> {
    const read = await hubRead(HUB_ROUTES.meetings, { method: 'POST', body: JSON.stringify(request) }, { caller, timeoutMs: request.action === 'join' ? JOIN_TIMEOUT_MS : TIMEOUT_MS }, async res => ({ ok: res.ok, body: (await res.json().catch(() => null)) as Record<string, unknown> | null })).catch(err => {
        logger.warn({ err, action: request.action }, 'the hub did not answer a meeting request')
        return null
    })
    if (!read) return { ok: false, refusal: 'unavailable' }
    const { ok, body } = read.value
    if (!ok) return { ok: false, refusal: isRefusal(body?.error) ? body.error : 'unavailable' }
    return { ok: true, value: body as T }
}

export async function sendBot(caller: HubCaller, params: { meetingId: string; url: string; botName: string; joinAt?: string }): Promise<HubAnswer<string>> {
    const answer = await ask<{ botId?: unknown }>(caller, { action: 'join', ...params })
    if (!answer.ok) return answer
    return typeof answer.value.botId === 'string' ? { ok: true, value: answer.value.botId } : { ok: false, refusal: 'unavailable' }
}

export async function writeInCall(caller: HubCaller, botId: string, text: string): Promise<HubAnswer<unknown>> {
    return ask(caller, { action: 'chat', botId, text })
}

// `gone`: the bot says nothing more (deleted before its hour, or already out of the call), so the
// engine closes the meeting itself.
export async function dismissBot(caller: HubCaller, botId: string): Promise<HubAnswer<{ gone: boolean }>> {
    const answer = await ask<{ gone?: unknown } | null>(caller, { action: 'leave', botId })
    return answer.ok ? { ok: true, value: { gone: answer.value?.gone === true } } : answer
}

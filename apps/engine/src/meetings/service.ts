import { isMeetingOngoing, meetingProviderOf, type Meeting, type MeetingHubRefusal, type MeetingRecap, type MeetingUpdate } from '@rerun/contracts'
import type { LoadedAgent } from '../agents/types.js'
import { appendMeetingEvent, deleteMeeting, getMeeting, insertMeeting, meetingView, ongoingMeetings, patchMeeting, type MeetingRow } from '../db/repos/meetings.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { sendNotification } from '../runtime/notify.js'
import { applyUpdate } from './apply.js'
import { dismissBot, sendBot, writeInCall } from './hub.js'
import { appendTranscript, startTranscript, transcriptPathOf } from './transcript.js'
import { wakeOnEnd, wakeOnHeard, type MeetingWakeDeps } from './wake.js'

export type MeetingOutcome<T> = { ok: true; value: T } | { ok: false; refusal: MeetingHubRefusal | 'busy' | 'over' | 'notEnded' }

const now = () => new Date().toISOString()

// The name people see in the call, on the coworker's tile and in the chat of the call.
const shownName = (agent: LoadedAgent) => agent.config.displayName?.trim() || agent.config.name

const PROVIDER_TITLE = { meet: 'Google Meet call', zoom: 'Zoom call', teams: 'Teams call' } as const

// A start this close, or already past (an invitation read after the call began), is joined at once:
// the bot service turns down a time in the past.
const JOIN_NOW_MARGIN_MS = 60_000

const plannedFor = (joinAt: string | undefined): string | null => (joinAt && Date.parse(joinAt) > Date.now() + JOIN_NOW_MARGIN_MS ? joinAt : null)

// A call planned for later keeps the coworker free until its hour.
const occupies = (meeting: MeetingRow): boolean => !(meeting.state === 'joining' && meeting.joinAt !== null && Date.parse(meeting.joinAt) > Date.now())

// Sends the coworker into a call, now or at `joinAt`. One call at a time: a coworker already in one
// leaves it first.
export async function joinMeeting(agent: LoadedAgent, sessionId: string, params: { url: string; title?: string; joinAt?: string }): Promise<MeetingOutcome<MeetingRow>> {
    const url = params.url.trim()
    const provider = meetingProviderOf(url)
    if (!provider) return { ok: false, refusal: 'invalidLink' }
    const ongoing = await ongoingMeetings(agent.id)
    const same = ongoing.find(meeting => meeting.url === url)
    if (same) return { ok: true, value: same }
    if (ongoing.some(occupies)) return { ok: false, refusal: 'busy' }

    const startedAt = now()
    const title = params.title?.trim() || PROVIDER_TITLE[provider]
    const joinAt = plannedFor(params.joinAt)
    const row: MeetingRow = { id: newId(), agentId: agent.id, sessionId, botId: null, provider, title, url, state: 'joining', failure: null, events: [], recap: null, transcriptPath: transcriptPathOf(title, startedAt), startedAt, liveAt: null, endedAt: null, endWokeAt: null, joinAt }
    // Kept before the bot exists, so the first word the bot sends finds its meeting.
    await insertMeeting(row)
    const sent = await sendBot(agent, { meetingId: row.id, url, botName: shownName(agent), ...(joinAt ? { joinAt } : {}) })
    if (!sent.ok) {
        await deleteMeeting(agent.id, row.id)
        return sent
    }
    await patchMeeting(agent.id, row.id, { botId: sent.value })
    await startTranscript(agent.id, row.transcriptPath!, { title, url, startedAt }).catch(err => logger.warn({ err, meetingId: row.id }, 'meeting transcript not started'))
    return { ok: true, value: { ...row, botId: sent.value } }
}

// Try again, from the card of a call the coworker could not join: a new bot for the same call.
export async function retryMeeting(agent: LoadedAgent, meetingId: string): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    if (row.state !== 'failed') return { ok: true, value: meetingView(row) }
    if ((await ongoingMeetings(agent.id)).some(occupies)) return { ok: false, refusal: 'busy' }
    const sent = await sendBot(agent, { meetingId, url: row.url, botName: shownName(agent) })
    if (!sent.ok) return sent
    // A new attempt from scratch, joined now: its end wakes the coworker again.
    await patchMeeting(agent.id, meetingId, { botId: sent.value, state: 'joining', failure: null, liveAt: null, endedAt: null, endWokeAt: null, joinAt: null })
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

export async function leaveMeeting(agent: LoadedAgent, meetingId: string): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    if (!isMeetingOngoing(row.state) || !row.botId) return { ok: true, value: meetingView(row) }
    const left = await dismissBot(agent, row.botId)
    if (!left.ok && left.refusal !== 'notFound') return left
    // The bot's own word of its end follows, unless it has nothing more to say.
    if (!left.ok || left.value.gone) await closeMeeting(agent, row)
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

// A call the coworker sat in ends as any other, and wakes it for the summary. One it never entered (a
// join planned for later, cancelled) has nothing to sum up and nobody to wake.
async function closeMeeting(agent: LoadedAgent, row: MeetingRow): Promise<void> {
    const at = now()
    if (row.liveAt) return void (await applyMeetingUpdate(agent, row.id, row.botId ?? '', { kind: 'state', at, state: 'ended' }))
    await patchMeeting(agent.id, row.id, { state: 'ended', endedAt: at, endWokeAt: at, events: [...row.events, { at, kind: 'left' }] })
}

export async function postInMeeting(agent: LoadedAgent, meetingId: string, text: string): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    if (row.state !== 'live' || !row.botId) return { ok: false, refusal: 'over' }
    const sent = await writeInCall(agent, row.botId, text)
    if (!sent.ok) return sent
    const at = now()
    await appendMeetingEvent(agent.id, meetingId, { at, kind: 'posted', text })
    if (row.transcriptPath) await appendTranscript(agent.id, row.transcriptPath, `**${shownName(agent)}** in the chat (${at.slice(11, 16)}): ${text}`).catch(err => logger.warn({ err, meetingId }, 'meeting transcript line lost'))
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

export async function recordRecap(agent: LoadedAgent, meetingId: string, recap: MeetingRecap): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    // A summary only follows a call the coworker sat in until its end.
    if (row.state !== 'ended') return { ok: false, refusal: 'notEnded' }
    await patchMeeting(agent.id, meetingId, { recap })
    if (!row.events.some(event => event.kind === 'recapSent')) await appendMeetingEvent(agent.id, meetingId, { at: now(), kind: 'recapSent' })
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

// What the bot in the call heard, passed on by the hub. A bot replaced by Try again speaks no more for
// the meeting.
export async function applyMeetingUpdate(agent: LoadedAgent, meetingId: string, botId: string, update: MeetingUpdate, deps: MeetingWakeDeps = {}): Promise<Meeting | null> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return null
    if (row.botId && row.botId !== botId) return meetingView(row)
    const applied = applyUpdate(row, update, shownName(agent))
    await patchMeeting(agent.id, meetingId, applied.patch)
    if (applied.transcriptLine && row.transcriptPath) await appendTranscript(agent.id, row.transcriptPath, applied.transcriptLine).catch(err => logger.warn({ err, meetingId }, 'meeting transcript line lost'))
    const current = (await getMeeting(agent.id, meetingId)) ?? row
    if (applied.notifyWaiting) await sendNotification({ kind: 'info', agentId: agent.id, sessionId: row.sessionId, message: `Waiting to be let in to "${row.title}". Let ${shownName(agent)} in from the call.` }).catch(err => logger.warn({ err, meetingId }, 'meeting waiting notification not sent'))
    if (applied.heard) wakeOnHeard(current, applied.heard, deps)
    if (applied.wakeEnd) void wakeOnEnd(agent.id, meetingId, deps).catch(err => logger.warn({ err, meetingId }, 'meeting end wake failed'))
    return meetingView(current)
}

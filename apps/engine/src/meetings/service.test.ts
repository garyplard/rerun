import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-meetings-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it, beforeAll, beforeEach, vi } = await import('vitest')
const { parseMeetingWake } = await import('@rerun/contracts')

vi.doMock('../agents/loader.js', async () => {
    const original = await vi.importActual<typeof import('../agents/loader.js')>('../agents/loader.js')
    return { ...original, agentExists: (id: string) => id === 'ava' }
})
vi.doMock('../agents/registry.js', () => ({ getAgent: async (id: string) => ({ id, config: { name: 'Ava Martin', enabled: true } }) }))
const hub = { sendBot: vi.fn(), writeInCall: vi.fn(), dismissBot: vi.fn() }
vi.doMock('./hub.js', () => hub)
const sendNotification = vi.fn(async () => ({ delivered: true }))
vi.doMock('../runtime/notify.js', () => ({ sendNotification }))

const { migrate } = await import('../db/migrate.js')
const { releaseSession } = await import('../runtime/run-control.js')
const { createSession } = await import('../db/repos/sessions.js')
const { workspaceDir } = await import('../config/paths.js')
const { getMeeting } = await import('../db/repos/meetings.js')
const { applyMeetingUpdate, joinMeeting, leaveMeeting, postInMeeting, recordRecap, retryMeeting } = await import('./service.js')
import type { LoadedAgent } from '../agents/types.js'
import type { RunTrigger } from '../runtime/context.js'

const AVA = { id: 'ava', config: { name: 'Ava Martin' } } as unknown as LoadedAgent
const URL = 'https://meet.google.com/abc-defg-hij'

type Started = { message: string; trigger: RunTrigger }
let started: Started[] = []
// The run a wake starts holds the conversation until it ends: here it ends at once.
const start = (async (_agent: unknown, _sessionId: string, message: string, _override: unknown, trigger: RunTrigger, opts: { runId: string }) => {
    started.push({ message, trigger })
    releaseSession(opts.runId)
    return {}
}) as never
const deps = { start, pollMs: 5 }

const settle = () => new Promise(resolve => setTimeout(resolve, 30))

// Each test leaves the coworker out of any call, so the next one can send it into a new one.
const close = (meetingId: string, botId = 'bot_1') => applyMeetingUpdate(AVA, meetingId, botId, { kind: 'state', at: new Date().toISOString(), state: 'failed' }, deps)

beforeAll(async () => {
    await migrate()
})

beforeEach(async () => {
    started = []
    vi.clearAllMocks()
    hub.sendBot.mockResolvedValue({ ok: true, value: 'bot_1' })
    hub.writeInCall.mockResolvedValue({ ok: true, value: {} })
    hub.dismissBot.mockResolvedValue({ ok: true, value: {} })
})

async function joined() {
    const session = await createSession('ava', 'Weekly')
    const result = await joinMeeting(AVA, session.id, { url: URL, title: 'Weekly pipeline review' })
    if (!result.ok) throw new Error(result.refusal)
    return result.value
}

describe('a coworker in a call', () => {
    it('stays free until the hour of a call planned for later, and cancels it without a word', async () => {
        const session = await createSession('ava', 'Planned')
        const joinAt = new Date(Date.now() + 3_600_000).toISOString()
        const planned = await joinMeeting(AVA, session.id, { url: 'https://zoom.us/j/999', joinAt })
        expect(planned.ok && planned.value.joinAt).toBe(joinAt)
        const now = await joined()
        expect(hub.sendBot).toHaveBeenLastCalledWith(AVA, { meetingId: now.id, url: URL, botName: 'Ava Martin' })
        await close(now.id)
        await settle()
        started = []

        hub.dismissBot.mockResolvedValue({ ok: true, value: { gone: true } })
        const left = planned.ok ? await leaveMeeting(AVA, planned.value.id) : null
        expect(left?.ok && left.value).toMatchObject({ state: 'ended', events: [{ kind: 'left' }] })
        await settle()
        expect(started).toHaveLength(0)
    })

    it('joins at once from an invitation whose call already began', async () => {
        const session = await createSession('ava', 'Late')
        const late = await joinMeeting(AVA, session.id, { url: URL, joinAt: new Date(Date.now() - 120_000).toISOString() })
        expect(late.ok && late.value.joinAt).toBeNull()
        expect(hub.sendBot).toHaveBeenLastCalledWith(AVA, expect.not.objectContaining({ joinAt: expect.anything() }))
        if (late.ok) await close(late.value.id)
    })

    it('keeps no meeting when the hub sends no bot', async () => {
        hub.sendBot.mockResolvedValue({ ok: false, refusal: 'unavailable' })
        const session = await createSession('ava', 'Down')
        expect(await joinMeeting(AVA, session.id, { url: URL })).toEqual({ ok: false, refusal: 'unavailable' })
        hub.sendBot.mockResolvedValue({ ok: true, value: 'bot_1' })
        const meeting = await joined()
        await close(meeting.id)
    })

    it('wakes the coworker once at a time in its conversation', async () => {
        const meeting = await joined()
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: new Date().toISOString(), state: 'live' }, deps)
        let finish: () => void = () => undefined
        let running = 0
        let most = 0
        const slow = (async (_a: unknown, _s: string, _m: string, _o: unknown, _t: unknown, opts: { runId: string }) => {
            running += 1
            most = Math.max(most, running)
            await new Promise<void>(resolve => (finish = resolve))
            running -= 1
            releaseSession(opts.runId)
            return {}
        }) as never
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'chat', at: new Date().toISOString(), from: 'Sam', text: 'Ava?' }, { start: slow, pollMs: 5 })
        await settle()
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: new Date().toISOString(), state: 'ended' }, { start: slow, pollMs: 5 })
        await settle()
        expect(most).toBe(1)
        finish()
        await settle()
        finish()
        await settle()
        expect(most).toBe(1)
    })

    it('sends a bot under its own name, and starts the transcript among its files', async () => {
        const meeting = await joined()
        expect(hub.sendBot).toHaveBeenCalledWith(AVA, { meetingId: meeting.id, url: URL, botName: 'Ava Martin' })
        expect(meeting).toMatchObject({ state: 'joining', botId: 'bot_1', provider: 'meet' })
        expect(readFileSync(resolve(workspaceDir('ava'), meeting.transcriptPath!), 'utf8')).toContain('# Weekly pipeline review')
        await close(meeting.id)
    })

    it('refuses a link that opens no call, and a second call while it sits in one', async () => {
        const session = await createSession('ava', 'Other')
        expect(await joinMeeting(AVA, session.id, { url: 'https://example.com/call' })).toEqual({ ok: false, refusal: 'invalidLink' })
        const meeting = await joined()
        expect(await joinMeeting(AVA, session.id, { url: 'https://zoom.us/j/123' })).toEqual({ ok: false, refusal: 'busy' })
        await close(meeting.id)
    })

    it('waits at the door, is let in, answers what it is asked, then writes the summary at the end', async () => {
        const meeting = await joined()
        const at = (minute: number) => `2026-12-17T14:${String(minute).padStart(2, '0')}:00.000Z`

        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: at(0), state: 'waiting' }, deps)
        expect(sendNotification).toHaveBeenCalledTimes(1)
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: at(1), state: 'live' }, deps)
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'chat', at: at(7), from: 'Sam', text: 'Ava, where is the Q4 forecast?' }, deps)
        await settle()
        const heard = started.filter(run => run.trigger.source === 'meeting' && run.trigger.meetingId === meeting.id)
        expect(heard.map(run => run.trigger)).toEqual([{ source: 'meeting', meetingId: meeting.id, reason: 'heard' }])
        expect(parseMeetingWake(heard[0].message)?.report).toContain('Sam wrote in the call chat: Ava, where is the Q4 forecast?')

        expect(await postInMeeting(AVA, meeting.id, 'Pipeline 2027 › Forecast.')).toMatchObject({ ok: true })
        expect(hub.writeInCall).toHaveBeenCalledWith(AVA, 'bot_1', 'Pipeline 2027 › Forecast.')

        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: at(42), state: 'ended' }, deps)
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: at(43), state: 'ended' }, deps)
        await settle()
        expect(started.filter(run => run.trigger.source === 'meeting' && run.trigger.meetingId === meeting.id && run.trigger.reason === 'end')).toHaveLength(1)

        const recorded = await recordRecap(AVA, meeting.id, { summary: 'Renewal pushed to January.', actions: ['Send Acme the offer'] })
        expect(recorded.ok && recorded.value).toMatchObject({ state: 'ended', elapsedMs: 41 * 60_000, recap: { summary: 'Renewal pushed to January.' } })
        expect(recorded.ok && recorded.value.events.map(event => event.kind)).toEqual(['waiting', 'admitted', 'posted', 'left', 'recapSent'])
    })

    it('tries again with a new bot after a refusal, and no longer listens to the old one', async () => {
        const meeting = await joined()
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: new Date().toISOString(), state: 'failed', failure: 'denied' }, deps)
        expect(await recordRecap(AVA, meeting.id, { summary: 'Nothing was said.', actions: [] })).toEqual({ ok: false, refusal: 'notEnded' })
        await settle()
        hub.sendBot.mockResolvedValue({ ok: true, value: 'bot_2' })
        const retried = await retryMeeting(AVA, meeting.id)
        expect(retried.ok && retried.value.state).toBe('joining')
        await applyMeetingUpdate(AVA, meeting.id, 'bot_1', { kind: 'state', at: new Date().toISOString(), state: 'live' }, deps)
        expect((await getMeeting('ava', meeting.id))?.state).toBe('joining')
        await leaveMeeting(AVA, meeting.id)
        expect(hub.dismissBot).toHaveBeenCalledWith(AVA, 'bot_2')
        started = []
        await close(meeting.id, 'bot_2')
        await settle()
        // The second attempt ends too: the coworker is woken for it, not only for the first.
        expect(started.filter(run => run.trigger.source === 'meeting' && run.trigger.meetingId === meeting.id && run.trigger.reason === 'end')).toHaveLength(1)
    })
})

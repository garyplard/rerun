import { beforeEach, describe, expect, it, vi } from 'vitest'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { AttendeeError, attendeeConfig, createBot, dismissBot, getBot, sendChatMessage } from '@/lib/meetings/attendee'
import { GET, POST } from './route'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn() }))
vi.mock('@/app/api/_services/push.service', () => ({ coworkerPortraitOf: vi.fn(async () => null) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({})) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn(() => ({})) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn(async () => ({ data: { id: 'hub-agent' } })) }))
vi.mock('@/lib/meetings/attendee', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/meetings/attendee')>()),
    attendeeConfig: vi.fn(),
    createBot: vi.fn(),
    getBot: vi.fn(),
    sendChatMessage: vi.fn(),
    dismissBot: vi.fn(),
}))

const CONFIG = { baseUrl: 'https://attendee.test', apiKey: 'key_1' }

function meetingRequest(body: unknown, { agent = 'a1', method = 'POST' }: { agent?: string; method?: string } = {}) {
    return new Request('https://hub.test/api/meetings', { method, headers: { authorization: 'Bearer engine-key', 'x-rerun-agent': agent, 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body) })
}

describe('/api/meetings', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === 'engine-key' ? { workspaceId: 7 } : null))
        vi.mocked(attendeeConfig).mockReturnValue(CONFIG)
        vi.mocked(createBot).mockResolvedValue({ id: 'bot_1', state: 'joining' })
    })

    it('tells the engine whether this hub sends bots', async () => {
        expect(await (await GET(meetingRequest(null, { method: 'GET' }))).json()).toEqual({ enabled: true })
        vi.mocked(attendeeConfig).mockReturnValue(null)
        expect(await (await GET(meetingRequest(null, { method: 'GET' }))).json()).toEqual({ enabled: false })
    })

    it('sends a bot named after the coworker, for its workspace, its coworker and its meeting', async () => {
        const res = await POST(meetingRequest({ action: 'join', meetingId: 'm1', url: 'https://meet.google.com/abc-defg-hij', botName: 'Ava' }))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ botId: 'bot_1' })
        expect(createBot).toHaveBeenCalledWith(CONFIG, expect.objectContaining({ url: 'https://meet.google.com/abc-defg-hij', botName: 'Ava', metadata: { workspaceId: '7', agentId: 'a1', meetingId: 'm1' } }))
    })

    it('turns down a link that opens no call before calling the bot service', async () => {
        const res = await POST(meetingRequest({ action: 'join', meetingId: 'm1', url: 'https://example.com/call', botName: 'Ava' }))
        expect(res.status).toBe(400)
        expect(await res.json()).toEqual({ error: 'invalidLink' })
        expect(createBot).not.toHaveBeenCalled()
    })

    it('says meetings are unavailable on a hub without a bot service', async () => {
        vi.mocked(attendeeConfig).mockReturnValue(null)
        const res = await POST(meetingRequest({ action: 'join', meetingId: 'm1', url: 'https://meet.google.com/abc-defg-hij', botName: 'Ava' }))
        expect(res.status).toBe(503)
    })

    it('lets a coworker write and leave only with a bot it was sent', async () => {
        vi.mocked(getBot).mockResolvedValue({ id: 'bot_1', state: 'joined_recording', metadata: { workspaceId: '7', agentId: 'a1', meetingId: 'm1' } })
        expect((await POST(meetingRequest({ action: 'chat', botId: 'bot_1', text: 'Here it is.' }))).status).toBe(200)
        expect(sendChatMessage).toHaveBeenCalledWith(CONFIG, 'bot_1', 'Here it is.')

        expect((await POST(meetingRequest({ action: 'leave', botId: 'bot_1' }, { agent: 'a2' }))).status).toBe(404)
        vi.mocked(getBot).mockResolvedValue({ id: 'bot_1', state: 'joined_recording', metadata: { workspaceId: '8', agentId: 'a1', meetingId: 'm1' } })
        expect((await POST(meetingRequest({ action: 'leave', botId: 'bot_1' }))).status).toBe(404)
        expect(dismissBot).not.toHaveBeenCalled()
    })

    it('tells the engine a bot is gone once it was deleted before its hour, or is already out of the call', async () => {
        const metadata = { workspaceId: '7', agentId: 'a1', meetingId: 'm1' }
        vi.mocked(getBot).mockResolvedValue({ id: 'bot_1', state: 'scheduled', metadata })
        vi.mocked(dismissBot).mockResolvedValue('deleted')
        expect(await (await POST(meetingRequest({ action: 'leave', botId: 'bot_1' }))).json()).toEqual({ ok: true, gone: true })

        vi.mocked(getBot).mockResolvedValue({ id: 'bot_1', state: 'ended', metadata })
        vi.mocked(dismissBot).mockClear()
        expect(await (await POST(meetingRequest({ action: 'leave', botId: 'bot_1' }))).json()).toEqual({ ok: true, gone: true })
        expect(dismissBot).not.toHaveBeenCalled()

        vi.mocked(getBot).mockResolvedValue({ id: 'bot_1', state: 'joined_recording', metadata })
        vi.mocked(dismissBot).mockResolvedValue('leaving')
        expect(await (await POST(meetingRequest({ action: 'leave', botId: 'bot_1' }))).json()).toEqual({ ok: true })
    })

    it('reads only a refused meeting link as a bad link', async () => {
        const join = { action: 'join', meetingId: 'm1', url: 'https://meet.google.com/abc-defg-hij', botName: 'Ava' }
        vi.mocked(createBot).mockRejectedValue(new AttendeeError('attendee POST /bots failed: 400 {"meeting_url":["Invalid meeting URL"]}', 400))
        expect(await (await POST(meetingRequest(join))).json()).toEqual({ error: 'invalidLink' })
        vi.mocked(createBot).mockRejectedValue(new AttendeeError('attendee POST /bots failed: 400 {"join_at":["join_at cannot be in the past"]}', 400))
        const res = await POST(meetingRequest(join))
        expect(res.status).toBe(502)
        expect(await res.json()).toEqual({ error: 'unavailable' })
    })

    it('refuses an engine it does not know', async () => {
        const req = new Request('https://hub.test/api/meetings', { method: 'POST', headers: { authorization: 'Bearer other', 'x-rerun-agent': 'a1' }, body: '{}' })
        expect((await POST(req)).status).toBe(401)
    })
})

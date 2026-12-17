import { beforeEach, describe, expect, it, vi } from 'vitest'

import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { postMeetingUpdate } from '@/lib/engine/client'
import { webhookToken } from '@/lib/meetings/attendee'
import { POST } from './route'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ postMeetingUpdate: vi.fn() }))

const METADATA = { workspaceId: '7', agentId: 'a1', meetingId: 'm1' }
const CONN = { baseUrl: 'https://box.test', apiKey: 'box', workspaceId: 7 }
const TOKEN = webhookToken(METADATA, 'key_1')

const delivery = (token: string, body: unknown) => POST(new Request(`https://hub.test/api/webhooks/attendee/${token}`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ token }) })
const waiting = { idempotency_key: 'k1', bot_id: 'bot_1', bot_metadata: METADATA, trigger: 'bot.state_change', data: { new_state: 'waiting_room', created_at: '2026-12-17T14:00:00.000Z' } }

describe('POST /api/webhooks/attendee/:token', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
        vi.stubEnv('ATTENDEE_API_URL', 'https://attendee.test')
        vi.stubEnv('ATTENDEE_API_KEY', 'key_1')
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i1', conn: CONN, managed: true })
    })

    it('passes what the bot heard on to the engine of the meeting', async () => {
        const res = await delivery(TOKEN, waiting)
        expect(res.status).toBe(200)
        expect(findWorkspaceEngine).toHaveBeenCalledWith(7)
        expect(postMeetingUpdate).toHaveBeenCalledWith(CONN, 'a1', 'm1', { botId: 'bot_1', update: { kind: 'state', at: '2026-12-17T14:00:00.000Z', state: 'waiting' } }, expect.any(AbortSignal))
    })

    it('refuses a delivery whose token was not signed for its meeting', async () => {
        expect((await delivery(TOKEN, { ...waiting, bot_metadata: { ...METADATA, workspaceId: '8' } })).status).toBe(401)
        expect((await delivery('forged', waiting)).status).toBe(401)
        expect(postMeetingUpdate).not.toHaveBeenCalled()
    })

    it('asks for the delivery again while the engine is out of reach', async () => {
        vi.mocked(postMeetingUpdate).mockRejectedValue(new Error('down'))
        expect((await delivery(TOKEN, waiting)).status).toBe(502)
    })
})

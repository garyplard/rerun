import { afterEach, describe, expect, it, vi } from 'vitest'

import { attendeeConfig, createBot, dismissBot, webhookToken, webhookTokenMatches } from './attendee'

const CONFIG = { baseUrl: 'https://attendee.test', apiKey: 'key_1' }
const METADATA = { workspaceId: '7', agentId: 'a1', meetingId: 'm1' }

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

describe('attendeeConfig', () => {
    it('needs both the address and the key', () => {
        vi.stubEnv('ATTENDEE_API_URL', 'https://attendee.test/')
        vi.stubEnv('ATTENDEE_API_KEY', '')
        expect(attendeeConfig()).toBeNull()
        vi.stubEnv('ATTENDEE_API_KEY', 'key_1')
        expect(attendeeConfig()).toEqual(CONFIG)
    })
})

describe('webhookToken', () => {
    it('matches only the workspace, coworker and meeting it was signed for', () => {
        const token = webhookToken(METADATA, CONFIG.apiKey)
        expect(webhookTokenMatches(token, METADATA, CONFIG.apiKey)).toBe(true)
        expect(webhookTokenMatches(token, { ...METADATA, workspaceId: '8' }, CONFIG.apiKey)).toBe(false)
        expect(webhookTokenMatches(token, METADATA, 'another_key')).toBe(false)
        expect(webhookTokenMatches('short', METADATA, CONFIG.apiKey)).toBe(false)
    })
})

describe('createBot', () => {
    it('sends the bot with its name, its face, the captions and a webhook signed for its meeting', async () => {
        vi.stubEnv('ATTENDEE_WEBHOOK_BASE_URL', 'https://hub.internal')
        const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ id: 'bot_1', state: 'joining' }), { status: 201 }))
        vi.stubGlobal('fetch', fetchMock)

        const bot = await createBot(CONFIG, { url: 'https://meet.google.com/abc-defg-hij', botName: 'Ava', image: { type: 'image/png', data: 'AAAA' }, joinAt: '2026-12-17T15:00:00.000Z', metadata: METADATA })

        expect(bot.id).toBe('bot_1')
        const [url, init = {}] = fetchMock.mock.calls[0]
        expect(url).toBe('https://attendee.test/api/v1/bots')
        expect((init.headers as Record<string, string>).Authorization).toBe('Token key_1')
        const body = JSON.parse(String(init.body))
        expect(body).toMatchObject({
            meeting_url: 'https://meet.google.com/abc-defg-hij',
            bot_name: 'Ava',
            bot_image: { type: 'image/png', data: 'AAAA' },
            join_at: '2026-12-17T15:00:00.000Z',
            metadata: METADATA,
            transcription_settings: { meeting_closed_captions: {} },
            recording_settings: { format: 'none' },
        })
        expect(body.webhooks).toEqual([{ url: `https://hub.internal/api/webhooks/attendee/${webhookToken(METADATA, CONFIG.apiKey)}`, triggers: ['bot.state_change', 'chat_messages.update', 'transcript.update'] }])
    })
})

describe('dismissBot', () => {
    it('deletes a bot still waiting for its hour, and takes one already on its way out of the call', async () => {
        const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        expect(await dismissBot(CONFIG, { id: 'bot_1', state: 'scheduled' })).toBe('deleted')
        expect(await dismissBot(CONFIG, { id: 'bot_2', state: 'joined_recording' })).toBe('leaving')
        expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual(['DELETE https://attendee.test/api/v1/bots/bot_1', 'POST https://attendee.test/api/v1/bots/bot_2/leave'])
    })
})

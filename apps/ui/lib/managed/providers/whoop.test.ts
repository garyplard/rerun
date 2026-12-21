import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildManagedAuthorizeUrl } from '../oauth'
import { getManagedProvider } from '../registry'
import { getTool } from '../types'
import { whoopProvider } from './whoop'

type Call = { url: URL; auth: string | null }

function stubWhoop(answer: (url: URL) => { status?: number; body: unknown }): Call[] {
    const calls: Call[] = []
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init: RequestInit) => {
            const url = new URL(input)
            calls.push({ url, auth: new Headers(init.headers).get('authorization') })
            const { status = 200, body } = answer(url)
            return new Response(JSON.stringify(body), { status })
        })
    )
    return calls
}

function tool(name: string) {
    const found = getTool(whoopProvider, name)
    if (!found) throw new Error(`no tool ${name}`)
    return found
}

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('whoop provider oauth', () => {
    it('is registered under the id its manifest names', () => {
        expect(getManagedProvider('whoop')).toBe(whoopProvider)
    })

    it('asks Whoop for a refresh token and every read scope', () => {
        const ctx = { verifier: 'v', agentId: 'a', key: 'whoop', provider: 'whoop', serverName: 'whoop', redirectUri: 'https://app.rerun.build/api/oauth/managed/whoop/callback' }
        const url = new URL(buildManagedAuthorizeUrl(whoopProvider.oauth, 'client', ctx, 'chal', 'state-of-32-characters-or-so-xxx'))
        expect(`${url.origin}${url.pathname}`).toBe('https://api.prod.whoop.com/oauth/oauth2/auth')
        expect(url.searchParams.get('scope')?.split(' ')).toEqual(['offline', 'read:profile', 'read:body_measurement', 'read:cycles', 'read:recovery', 'read:sleep', 'read:workout'])
    })

    it('labels the connection with the member email', async () => {
        stubWhoop(() => ({ body: { user_id: 1, email: 'theo@example.com', first_name: 'Theo' } }))
        await expect(whoopProvider.oauth.accountEmail?.('t')).resolves.toBe('theo@example.com')
    })
})

describe('whoop tools', () => {
    it('reads a page of recoveries with its period, its size capped at 25 and its cursor', async () => {
        const calls = stubWhoop(() => ({ body: { records: [], next_token: null } }))
        await tool('whoop_list_recoveries').execute({ start: '2026-12-01T00:00:00Z', limit: 200, nextToken: 'abc' }, 'token')
        expect(calls[0].auth).toBe('Bearer token')
        expect(calls[0].url.pathname).toBe('/developer/v2/recovery')
        expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ start: '2026-12-01T00:00:00Z', limit: '25', nextToken: 'abc' })
    })

    it('gathers the latest cycle, recovery, sleeps and workouts in one call', async () => {
        stubWhoop(url => ({ body: { records: [{ path: url.pathname }] } }))
        await expect(tool('whoop_get_latest').execute({}, 't')).resolves.toEqual({
            cycle: { path: '/developer/v2/cycle' },
            recovery: { path: '/developer/v2/recovery' },
            sleeps: [{ path: '/developer/v2/activity/sleep' }],
            workouts: [{ path: '/developer/v2/activity/workout' }],
        })
    })

    it('takes a cycle id as the number Whoop gives it', async () => {
        const calls = stubWhoop(() => ({ body: {} }))
        await tool('whoop_get_cycle_recovery').execute({ cycleId: 93845 }, 't')
        expect(calls[0].url.pathname).toBe('/developer/v2/cycle/93845/recovery')
    })

    it('refuses a sleep without its id', async () => {
        await expect(tool('whoop_get_sleep').execute({}, 't')).rejects.toThrow('sleepId')
    })

    it('asks to reconnect Whoop when the token is refused', async () => {
        stubWhoop(() => ({ status: 401, body: {} }))
        await expect(tool('whoop_list_cycles').execute({}, 't')).rejects.toThrow('reconnect Whoop')
    })

    it('asks to wait when Whoop rate limits the app', async () => {
        stubWhoop(() => ({ status: 429, body: {} }))
        await expect(tool('whoop_list_workouts').execute({}, 't')).rejects.toThrow('wait a minute')
    })
})

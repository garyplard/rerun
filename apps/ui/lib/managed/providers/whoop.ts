import type { ManagedProvider, ManagedTool } from '../types'
import { num, requireStr, str } from './args'

const WHOOP_API = 'https://api.prod.whoop.com/developer'
const WHOOP_OAUTH = 'https://api.prod.whoop.com/oauth/oauth2'
const MAX_PAGE = 25

async function whoopApi(accessToken: string, path: string): Promise<unknown> {
    const res = await fetch(`${WHOOP_API}${path}`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } })
    const text = await res.text()
    if (res.ok) return text ? (JSON.parse(text) as unknown) : {}
    if (res.status === 401) throw new Error('Whoop API 401: the Whoop connection expired or was revoked, ask the user to reconnect Whoop.')
    if (res.status === 429) throw new Error('Whoop API 429: too many requests, wait a minute before calling Whoop again.')
    throw new Error(`Whoop API ${res.status}: ${text.slice(0, 300) || res.statusText}`)
}

function collectionQuery(args: Record<string, unknown>): string {
    const search = new URLSearchParams()
    const limit = num(args, 'limit')
    if (limit !== undefined) search.set('limit', String(Math.min(Math.max(1, Math.floor(limit)), MAX_PAGE)))
    for (const key of ['start', 'end', 'nextToken'] as const) {
        const value = str(args, key)
        if (value) search.set(key, value)
    }
    const qs = search.toString()
    return qs ? `?${qs}` : ''
}

const COLLECTION_SCHEMA = {
    type: 'object',
    properties: {
        start: { type: 'string', description: 'Only records starting at or after this ISO 8601 date-time, e.g. 2026-12-01T00:00:00Z.' },
        end: { type: 'string', description: 'Only records starting before this ISO 8601 date-time. Defaults to now.' },
        limit: { type: 'number', description: `Records per page, newest first (default 10, max ${MAX_PAGE}).` },
        nextToken: { type: 'string', description: 'The next_token of the previous page, to read the page after it.' },
    },
}

function byId(key: string, description: string) {
    return { type: 'object', properties: { [key]: { type: 'string', description } }, required: [key] }
}

// Whoop numbers its cycles, so a model passes the id the way it read it in a record.
function idPath(args: Record<string, unknown>, key: string): string {
    const value = args[key]
    return encodeURIComponent(typeof value === 'number' && Number.isInteger(value) ? String(value) : requireStr(args, key))
}

const CYCLE_ID = 'The cycle id (a number), from whoop_list_cycles.'

const tools: ManagedTool[] = [
    {
        name: 'whoop_get_latest',
        description:
            "The member's latest state in one call: the current physiological cycle (day strain), the latest recovery (recovery score, HRV, resting heart rate), the latest sleeps and the latest workouts. Start here to adapt today's training.",
        inputSchema: { type: 'object', properties: {} },
        execute: async (_args, token) => {
            const [cycles, recoveries, sleeps, workouts] = await Promise.all([
                whoopApi(token, '/v2/cycle?limit=1'),
                whoopApi(token, '/v2/recovery?limit=1'),
                whoopApi(token, '/v2/activity/sleep?limit=3'),
                whoopApi(token, '/v2/activity/workout?limit=5'),
            ])
            const records = (page: unknown) => (page as { records?: unknown[] }).records ?? []
            return { cycle: records(cycles)[0] ?? null, recovery: records(recoveries)[0] ?? null, sleeps: records(sleeps), workouts: records(workouts) }
        },
    },
    {
        name: 'whoop_get_profile',
        description: 'The connected Whoop member: user id, email, first and last name.',
        inputSchema: { type: 'object', properties: {} },
        execute: async (_args, token) => whoopApi(token, '/v2/user/profile/basic'),
    },
    {
        name: 'whoop_get_body_measurements',
        description: "The member's height (meters), weight (kilograms) and max heart rate.",
        inputSchema: { type: 'object', properties: {} },
        execute: async (_args, token) => whoopApi(token, '/v2/user/measurement/body'),
    },
    {
        name: 'whoop_list_recoveries',
        description:
            'Recoveries, newest first. Each score holds recovery_score (0-100 %), hrv_rmssd_milli, resting_heart_rate, spo2_percentage and skin_temp_celsius. A score_state other than SCORED has no score yet.',
        inputSchema: COLLECTION_SCHEMA,
        execute: async (args, token) => whoopApi(token, `/v2/recovery${collectionQuery(args)}`),
    },
    {
        name: 'whoop_list_cycles',
        description:
            'Physiological cycles (one per day, from waking up to the next), newest first. Each score holds strain (0-21), kilojoule, average_heart_rate and max_heart_rate. The current cycle has no end yet.',
        inputSchema: COLLECTION_SCHEMA,
        execute: async (args, token) => whoopApi(token, `/v2/cycle${collectionQuery(args)}`),
    },
    {
        name: 'whoop_get_cycle',
        description: 'One physiological cycle by id.',
        inputSchema: byId('cycleId', CYCLE_ID),
        execute: async (args, token) => whoopApi(token, `/v2/cycle/${idPath(args, 'cycleId')}`),
    },
    {
        name: 'whoop_get_cycle_recovery',
        description: 'The recovery of one cycle.',
        inputSchema: byId('cycleId', CYCLE_ID),
        execute: async (args, token) => whoopApi(token, `/v2/cycle/${idPath(args, 'cycleId')}/recovery`),
    },
    {
        name: 'whoop_get_cycle_sleep',
        description: 'The sleep of one cycle.',
        inputSchema: byId('cycleId', CYCLE_ID),
        execute: async (args, token) => whoopApi(token, `/v2/cycle/${idPath(args, 'cycleId')}/sleep`),
    },
    {
        name: 'whoop_list_sleeps',
        description:
            'Sleeps and naps (nap: true), newest first. Each score holds stage_summary (light, slow wave, REM and awake time in milliseconds), sleep_needed, sleep_performance_percentage, sleep_efficiency_percentage, sleep_consistency_percentage and respiratory_rate.',
        inputSchema: COLLECTION_SCHEMA,
        execute: async (args, token) => whoopApi(token, `/v2/activity/sleep${collectionQuery(args)}`),
    },
    {
        name: 'whoop_get_sleep',
        description: 'One sleep by id.',
        inputSchema: byId('sleepId', 'The sleep id (a UUID), from whoop_list_sleeps.'),
        execute: async (args, token) => whoopApi(token, `/v2/activity/sleep/${idPath(args, 'sleepId')}`),
    },
    {
        name: 'whoop_list_workouts',
        description:
            'Workouts, newest first, with sport_name. Each score holds strain, average_heart_rate, max_heart_rate, kilojoule, distance_meter, altitude_gain_meter and zone_durations (milliseconds in each heart rate zone).',
        inputSchema: COLLECTION_SCHEMA,
        execute: async (args, token) => whoopApi(token, `/v2/activity/workout${collectionQuery(args)}`),
    },
    {
        name: 'whoop_get_workout',
        description: 'One workout by id.',
        inputSchema: byId('workoutId', 'The workout id (a UUID), from whoop_list_workouts.'),
        execute: async (args, token) => whoopApi(token, `/v2/activity/workout/${idPath(args, 'workoutId')}`),
    },
]

export const whoopProvider: ManagedProvider = {
    id: 'whoop',
    label: 'Whoop',
    oauth: {
        authorizationEndpoint: `${WHOOP_OAUTH}/auth`,
        tokenEndpoint: `${WHOOP_OAUTH}/token`,
        // Whoop hands out a refresh token only with "offline"; its access tokens last an hour.
        scopes: ['offline', 'read:profile', 'read:body_measurement', 'read:cycles', 'read:recovery', 'read:sleep', 'read:workout'],
        clientIdEnv: 'RERUN_WHOOP_CLIENT_ID',
        clientSecretEnv: 'RERUN_WHOOP_CLIENT_SECRET',
        accountEmail: async accessToken => {
            const profile = (await whoopApi(accessToken, '/v2/user/profile/basic').catch(() => null)) as { email?: unknown } | null
            return typeof profile?.email === 'string' ? profile.email : undefined
        },
    },
    tools,
}

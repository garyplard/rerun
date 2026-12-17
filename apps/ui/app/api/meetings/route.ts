import { FOREMAN_AGENT_ID, meetingHubRequestSchema, meetingProviderOf, type MeetingHubRefusal } from '@rerun/contracts'

import { coworkerPortraitOf } from '@/app/api/_services/push.service'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { workspaceBrand } from '@/lib/brand/workspace'
import { AttendeeError, attendeeConfig, createBot, dismissBot, getBot, isBotDone, metadataOf, sendChatMessage, type AttendeeConfig, type BotImage } from '@/lib/meetings/attendee'
import { bearerToken } from '@/lib/secure-compare'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// The one door a coworker goes through to sit in a video call: the engine names its workspace with its
// key and its coworker with `x-rerun-agent`, and the bot service's key stays on this server. GET tells
// the engine whether this hub sends bots at all, so it offers the meeting tools only where it does.
export const dynamic = 'force-dynamic'

const PORTRAIT_TIMEOUT_MS = 8_000

const refusal = (error: MeetingHubRefusal, status: number) => Response.json({ error }, { status })

export async function GET(req: Request): Promise<Response> {
    if (!(await authenticateEngineToken(bearerToken(req)))) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    return Response.json({ enabled: attendeeConfig() !== null })
}

// The coworker's own face on its tile, as a phone shows it beside a push. A portrait that cannot be
// drawn costs the tile its picture, never the call.
async function portraitImage(workspaceId: number, engineAgentId: string, name: string): Promise<BotImage | null> {
    try {
        const supabase = createServiceRoleClient()
        const hubAgentId = engineAgentId === FOREMAN_AGENT_ID ? FOREMAN_AGENT_ID : (await selectMaybeSingle(supabase, 'agents', ['id'] as const, { engine_agent_id: engineAgentId, workspace_id: workspaceId })).data?.id
        if (!hubAgentId) return null
        const url = await coworkerPortraitOf(supabase, hubAgentId, name, await workspaceBrand(workspaceId))
        if (!url) return null
        const res = await fetch(url, { signal: AbortSignal.timeout(PORTRAIT_TIMEOUT_MS) })
        const type = res.headers.get('content-type')?.split(';')[0]
        if (!res.ok || (type !== 'image/png' && type !== 'image/jpeg')) return null
        return { type, data: Buffer.from(await res.arrayBuffer()).toString('base64') }
    } catch (err) {
        console.warn('[meetings] no portrait for the bot', err)
        return null
    }
}

// A bot is only ever driven by the coworker it was sent for.
async function ownedBot(config: AttendeeConfig, botId: string, workspaceId: number, engineAgentId: string) {
    const bot = await getBot(config, botId).catch(err => {
        if (err instanceof AttendeeError && err.status === 404) return null
        throw err
    })
    const metadata = metadataOf(bot?.metadata)
    return bot && metadata?.workspaceId === String(workspaceId) && metadata.agentId === engineAgentId ? bot : null
}

export async function POST(req: Request): Promise<Response> {
    const engine = await authenticateEngineToken(bearerToken(req))
    if (!engine) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const engineAgentId = req.headers.get('x-rerun-agent') ?? ''
    if (!engineAgentId) return Response.json({ error: 'Missing x-rerun-agent' }, { status: 400 })
    const config = attendeeConfig()
    if (!config) return refusal('unavailable', 503)

    const parsed = meetingHubRequestSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'Invalid payload' }, { status: 400 })
    const body = parsed.data

    try {
        if (body.action === 'join') {
            if (!meetingProviderOf(body.url)) return refusal('invalidLink', 400)
            const image = await portraitImage(engine.workspaceId, engineAgentId, body.botName)
            const bot = await createBot(config, { url: body.url, botName: body.botName, image, joinAt: body.joinAt, metadata: { workspaceId: String(engine.workspaceId), agentId: engineAgentId, meetingId: body.meetingId } })
            return Response.json({ botId: bot.id })
        }
        const bot = await ownedBot(config, body.botId, engine.workspaceId, engineAgentId)
        if (!bot) return refusal('notFound', 404)
        if (body.action === 'chat') {
            await sendChatMessage(config, bot.id, body.text)
            return Response.json({ ok: true })
        }
        // `gone`: the bot tells nothing more (deleted before its hour, or already out of the call whose
        // end never reached the engine), so the engine closes the meeting itself.
        if (isBotDone(bot)) return Response.json({ ok: true, gone: true })
        return Response.json((await dismissBot(config, bot)) === 'deleted' ? { ok: true, gone: true } : { ok: true })
    } catch (err) {
        // Attendee turns down a link it cannot open with a 400 on `meeting_url`: the coworker says so
        // rather than retrying. Any other 400 (a start time it refuses) is not the link's fault.
        if (err instanceof AttendeeError && err.status === 400 && body.action === 'join' && err.message.includes('meeting_url')) return refusal('invalidLink', 400)
        console.error('[meetings] the bot service failed', err)
        return refusal('unavailable', 502)
    }
}

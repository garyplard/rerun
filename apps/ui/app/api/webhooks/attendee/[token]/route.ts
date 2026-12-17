import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { postMeetingUpdate } from '@/lib/engine/client'
import { attendeeConfig, metadataOf, webhookTokenMatches } from '@/lib/meetings/attendee'
import { attendeeEnvelopeSchema, meetingUpdateOf } from '@/lib/meetings/attendee-webhook'

// What a bot in a call hears, posted by Attendee to the address the bot was created with: the token in
// it is signed from the workspace, the coworker and the meeting, so nobody else can speak for a call.
// Passed on to the engine that keeps the meeting. Attendee gives up after ten seconds and tries three
// times: an engine out of reach is answered 502 so the delivery comes again.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const FORWARD_TIMEOUT_MS = 8_000

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
    const config = attendeeConfig()
    if (!config) return Response.json({ error: 'Meetings are not set up' }, { status: 404 })
    const { token } = await params

    const envelope = attendeeEnvelopeSchema.safeParse(await req.json().catch(() => null))
    if (!envelope.success) return Response.json({ error: 'Not an Attendee event' }, { status: 400 })
    const metadata = metadataOf(envelope.data.bot_metadata)
    if (!metadata || !webhookTokenMatches(token, metadata, config.apiKey)) return Response.json({ error: 'Invalid token' }, { status: 401 })

    const update = meetingUpdateOf(envelope.data)
    if (!update) return Response.json({ ignored: true })

    const engine = await findWorkspaceEngine(Number(metadata.workspaceId))
    if (!engine) return Response.json({ ignored: true })
    try {
        await postMeetingUpdate(engine.conn, metadata.agentId, metadata.meetingId, { botId: envelope.data.bot_id, update }, AbortSignal.timeout(FORWARD_TIMEOUT_MS))
        return Response.json({ ok: true })
    } catch (err) {
        console.error(`[webhooks:attendee] ${envelope.data.trigger} for ${metadata.meetingId} not delivered`, err)
        return Response.json({ error: 'Retry later' }, { status: 502 })
    }
}

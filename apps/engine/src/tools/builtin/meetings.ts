import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'
import { joinMeeting, leaveMeeting, postInMeeting, recordRecap, type MeetingOutcome } from '../../meetings/service.js'

const REFUSAL_WORDS = {
    invalidLink: 'This link does not open a Google Meet, Zoom or Teams call. Ask the person for the link of the call itself (meet.google.com/…, zoom.us/j/…, teams.microsoft.com/…).',
    unavailable: 'Joining calls is not available right now. Tell the person, and offer to read the recording or the notes after the call instead.',
    notFound: 'No such meeting: use the meetingId join_meeting returned.',
    busy: 'You are already in another call. Leave it with leave_meeting first, or tell the person you are busy in it.',
    over: 'You are not in this call any more (it ended, or you were not let in yet): nothing was written there.',
    notEnded: 'This call has not ended with you in it: there is no summary to record. Tell the person what happened instead.',
} as const

const refused = (outcome: Extract<MeetingOutcome<unknown>, { ok: false }>) => ({ status: 'refused' as const, error: REFUSAL_WORDS[outcome.refusal] })

export function meetingTools(ctx: RunContext): ToolSet {
    return {
        join_meeting: tool({
            description:
                'Join a Google Meet, Zoom or Microsoft Teams call as a participant, under your own name and face, when the person gives you the link of a call or a calendar event that has one (sent by email, read in their calendar). You then listen through the captions, and you are woken here when someone speaks to you or writes in the call chat, to answer there with meeting_chat_send. At the end of the call you are woken again to write the summary (meeting_recap) and do the follow-up. For a call that starts later, pass its start time as `joinAt`: you join then on your own, no schedule needed. The host may have to let you in from the waiting room. One call at a time.',
            inputSchema: z.object({
                url: z.string().describe('The link of the call: meet.google.com/…, zoom.us/j/…, teams.microsoft.com/l/meetup-join/…'),
                title: z.string().max(120).optional().describe('The name of the meeting, as the invitation gives it. Short.'),
                joinAt: z.string().datetime({ offset: true }).optional().describe('ISO 8601 start time, for a call that has not started yet. Omit to join now.'),
            }),
            execute: async ({ url, title, joinAt }) => {
                const joined = await joinMeeting(ctx.agent, ctx.sessionId, { url, title, joinAt })
                if (!joined.ok) return refused(joined)
                const meeting = joined.value
                return { status: 'joining' as const, meetingId: meeting.id, agentId: ctx.agent.id, provider: meeting.provider, title: meeting.title, url: meeting.url, ...(meeting.joinAt ? { joinAt: meeting.joinAt } : {}), transcript: meeting.transcriptPath }
            },
        }),
        meeting_chat_send: tool({
            description: 'Write in the chat of the call you are in, seen by everyone in it: an answer to a question, a figure, a link. Short and plain, no Markdown.',
            inputSchema: z.object({ meetingId: z.string(), text: z.string().min(1).max(2_000) }),
            execute: async ({ meetingId, text }) => {
                const posted = await postInMeeting(ctx.agent, meetingId, text)
                return posted.ok ? { status: 'posted' as const } : refused(posted)
            },
        }),
        leave_meeting: tool({
            description: 'Leave the call you are in, or cancel a join planned for later.',
            inputSchema: z.object({ meetingId: z.string() }),
            execute: async ({ meetingId }) => {
                const left = await leaveMeeting(ctx.agent, meetingId)
                return left.ok ? { status: 'leaving' as const } : refused(left)
            },
        }),
        meeting_recap: tool({
            description: 'Record the summary of a call that ended and the actions agreed: the meeting card shows them to the person. Then do the follow-up with your usual tools.',
            inputSchema: z.object({
                meetingId: z.string(),
                summary: z.string().min(1).max(2_000).describe('Two or three sentences: what was decided.'),
                actions: z.array(z.string().max(300)).max(20).describe('One line per action agreed, with who does it.'),
            }),
            execute: async ({ meetingId, summary, actions }) => {
                const recorded = await recordRecap(ctx.agent, meetingId, { summary, actions })
                return recorded.ok ? { status: 'recorded' as const } : refused(recorded)
            },
        }),
    }
}

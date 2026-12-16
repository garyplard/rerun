'use client'

import { createContext, useContext, type ReactNode } from 'react'

import { cn } from '../../../cn'
import { buddyColor } from './buddy-look'
import { useBuddyLookOf } from './buddy-looks'

// The art is drawn at this size and shown at it, never stretched: its dots and its fade are the same
// size in a narrow tile and a wide row. Past its width it has faded out, so it covers any tile.
export const COWORKER_BACKDROP_SIZE = { width: 320, height: 256 } as const

// Called as a hook, so a lab can bake the image on the fly where the app reads a file.
export type UseCoworkerBackdropArt = (color: string, agentId: string) => string | undefined

const useNoArt: UseCoworkerBackdropArt = () => undefined
const BackdropArt = createContext<UseCoworkerBackdropArt>(useNoArt)

// Out of it, no coworker carries a backdrop. `useArt` stays the same function for the provider's life.
export function CoworkerBackdropsProvider({ useArt, children }: { useArt: UseCoworkerBackdropArt; children: ReactNode }) {
    return <BackdropArt.Provider value={useArt}>{children}</BackdropArt.Provider>
}

// The colour stays a tint under the text: `--coworker-backdrop-on` caps it, `--coworker-backdrop-subtle`
// is the faint one of the conversation that is open, and a coworker switched off keeps half of it, grey.
const ON = 'opacity-[var(--coworker-backdrop-on,0.55)]'
const OFF = 'opacity-[calc(var(--coworker-backdrop-on,0.55)*0.5)] grayscale'
const SUBTLE = 'opacity-[var(--coworker-backdrop-subtle,0.22)]'
const LIT_ON_HOVER = 'group-hover:opacity-[var(--coworker-backdrop-on,0.55)] group-hover:grayscale-0 group-focus-visible:opacity-[var(--coworker-backdrop-on,0.55)] group-focus-visible:grayscale-0'

type CoworkerBackdropProps = {
    agentId: string
    // The colour of a coworker drawn with a look of its own rather than the one its id wears.
    color?: string
    active: boolean
    // Lit while the pointer is on the nearest `group`, for a card that rests grey in a long catalogue.
    litOnHover?: boolean
    // Barely there, where it only marks the coworker in front of you.
    subtle?: boolean
    className?: string
}

// A coworker's colour dithered behind it, its own pattern dying out from its face towards the end of
// the line, so whatever sits there keeps the ground it had. Sits under the content of a parent that is
// `relative isolate`, clipped to its corners.
export function CoworkerBackdrop({ agentId, color, active, litOnHover = false, subtle = false, className }: CoworkerBackdropProps) {
    const useArt = useContext(BackdropArt)
    const look = useBuddyLookOf(agentId)
    const art = useArt(color ?? buddyColor(agentId, look), agentId)
    if (!art) return null
    return (
        <span aria-hidden className={cn('pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]', className)}>
            <img
                src={art}
                alt=""
                draggable={false}
                style={COWORKER_BACKDROP_SIZE}
                className={cn(
                    'absolute start-0 top-1/2 max-w-none -translate-y-1/2 transition-[filter,opacity] duration-700 ease-out select-none rtl:-scale-x-100',
                    subtle ? SUBTLE : active ? ON : OFF,
                    !active && !subtle && litOnHover && LIT_ON_HOVER,
                )}
            />
        </span>
    )
}

import { render, screen } from '@testing-library/react-native'

import { AntigravitySignIn, MicrosoftSignIn } from './PlanSignIn'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const REFUSED = 'Google did not accept this code. Get a new link and sign in again.'

const props = { code: '', onCode: jest.fn(), onOpenGoogle: jest.fn(), onPaste: jest.fn(), onSubmit: jest.fn(), ending: { kind: 'reconnect' as const }, onBack: jest.fn() }

describe('the Google AI sign-in of the app', () => {
    it('says why a code was turned away on the step that asks for a new link', async () => {
        await render(<AntigravitySignIn {...props} phase="expired" error={REFUSED} />)
        expect(screen.getByText(REFUSED)).toBeTruthy()
        expect(screen.getByText('Get a new link')).toBeTruthy()
    })

    it('says why the link could not be had', async () => {
        await render(<AntigravitySignIn {...props} phase="idle" error="This machine could not start Google's sign-in." />)
        expect(screen.getByText("This machine could not start Google's sign-in.")).toBeTruthy()
    })
})

describe('the Microsoft 365 Copilot sign-in of the app', () => {
    const base = { expired: false, error: null, onGetCode: jest.fn(), ending: { kind: 'reconnect' as const }, onBack: jest.fn() }

    it('shows the code to type on Microsoft once it is handed out', async () => {
        await render(<MicrosoftSignIn {...base} phase="waiting" pending={{ userCode: 'DN5S3DFRX', verificationUrl: 'https://login.microsoft.com/device' }} />)
        expect(screen.getByText('DN5S3DFRX')).toBeTruthy()
        expect(screen.getByText('Open Microsoft')).toBeTruthy()
    })

    it('offers a new code and says why the last one did not go through', async () => {
        await render(<MicrosoftSignIn {...base} phase="idle" pending={null} expired error="The sign-in was declined on Microsoft. Start it again to connect Microsoft 365 Copilot." />)
        expect(screen.getByText('The sign-in was declined on Microsoft. Start it again to connect Microsoft 365 Copilot.')).toBeTruthy()
        expect(screen.getByText('Get a new code')).toBeTruthy()
    })
})

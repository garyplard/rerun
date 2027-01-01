import { microsoftCall, MicrosoftError, retrying, unlessGone } from './client'
import { microsoftUrl, requiredTeamsConfig } from './config'
import { rerunArmToken, rerunGraphToken } from './tokens'

// One coworker's bot on Rerun's side: an Entra app (its identity) and an Azure Bot (F0, free) with the
// Teams channel on. Azure no longer creates bots of several tenants: the bot is Rerun's, its Entra app is
// open to other organizations, and the hub refuses any message of a tenant other than the workspace's.

const BOT_VERSION = '2022-09-15'
const DISPLAY_NAME_MAX = 42

// Azure bot names are unique across Azure: the connection's id makes it so, and finds it back.
export const botNameOf = (connectionId: string): string => `rerun-${connectionId.replaceAll('-', '')}`

const graph = (path: string) => `${microsoftUrl('graph')}/v1.0${path}`

function botUrl(botName: string, rest = ''): string {
    const { subscriptionId, resourceGroup } = requiredTeamsConfig()
    return `${microsoftUrl('arm')}/subscriptions/${subscriptionId}/resourceGroups/${resourceGroup}/providers/Microsoft.BotService/botServices/${botName}${rest}?api-version=${BOT_VERSION}`
}

const notThereYet = (err: MicrosoftError) => err.status === 404 || err.status === 400

type EntraApp = { appId: string; objectId: string }

export async function createEntraApp(name: string): Promise<EntraApp> {
    const token = await rerunGraphToken()
    const created = await microsoftCall<{ appId: string; id: string }>({ method: 'POST', url: graph('/applications'), token, json: { displayName: name.slice(0, DISPLAY_NAME_MAX), signInAudience: 'AzureADMultipleOrgs' } })
    return { appId: created.appId, objectId: created.id }
}

// The app's account in Rerun's own tenant, without which Entra issues it no token.
export async function createServicePrincipal(appId: string): Promise<void> {
    const token = await rerunGraphToken()
    await retrying(() => microsoftCall({ method: 'POST', url: graph('/servicePrincipals'), token, json: { appId } }), { when: notThereYet })
}

type BotSecret = { clientSecret: string; secretExpiresAt: string }

export async function createBotSecret(objectId: string): Promise<BotSecret> {
    const token = await rerunGraphToken()
    const answer = await retrying(() => microsoftCall<{ secretText: string; endDateTime: string }>({ method: 'POST', url: graph(`/applications/${objectId}/addPassword`), token, json: { passwordCredential: { displayName: 'Rerun' } } }), { when: err => err.status === 404 })
    return { clientSecret: answer.secretText, secretExpiresAt: answer.endDateTime }
}

type BotSettings = { botName: string; appId: string; displayName: string; endpoint: string }

export async function putBot({ botName, appId, displayName, endpoint }: BotSettings): Promise<void> {
    const token = await rerunArmToken()
    const json = { location: 'global', kind: 'azurebot', sku: { name: 'F0' }, properties: { displayName: displayName.slice(0, DISPLAY_NAME_MAX), endpoint, msaAppId: appId, msaAppType: 'SingleTenant', msaAppTenantId: requiredTeamsConfig().tenantId } }
    await retrying(() => microsoftCall({ method: 'PUT', url: botUrl(botName), token, json }), { when: err => err.status === 409 || err.status === 429 })
}

export async function openTeamsChannel(botName: string): Promise<void> {
    const token = await rerunArmToken()
    const json = { location: 'global', properties: { channelName: 'MsTeamsChannel', properties: { isEnabled: true } } }
    await retrying(() => microsoftCall({ method: 'PUT', url: botUrl(botName, '/channels/MsTeamsChannel'), token, json }), { when: err => err.status === 404 || err.status === 409 })
}

export async function deleteBot(botName: string): Promise<void> {
    await microsoftCall({ method: 'DELETE', url: botUrl(botName), token: await rerunArmToken() }).catch(unlessGone)
}

export async function deleteEntraApp(objectId: string): Promise<void> {
    await microsoftCall({ method: 'DELETE', url: graph(`/applications/${objectId}`), token: await rerunGraphToken() }).catch(unlessGone)
}

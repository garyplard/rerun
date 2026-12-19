// The payload of a JWT, read without checking its signature: only for a token its issuer just handed over.
export function jwtPayload(jwt: string): Record<string, unknown> {
    return JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>
}

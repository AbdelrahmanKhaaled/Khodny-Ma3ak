/** Small helpers so module swagger fragments stay consistent (envelope, errors, security, permissions). */
export const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const envelope = (data) => ({
  type: 'object',
  properties: { success: { type: 'boolean', example: true }, message: { type: 'string' }, data, meta: ref('PageMeta'), requestId: { type: 'string' } },
});

const ERROR_TEXT = {
  400: 'Bad request / invalid code',
  401: 'Not authenticated, token expired, session revoked',
  403: 'Forbidden: missing permission, wrong app, inactive account, privilege escalation',
  404: 'Not found (also used to hide resources the caller may not see)',
  405: 'Operation not allowed for this resource',
  409: 'Conflict (duplicate, idempotency in progress, refresh conflict, last super admin)',
  422: 'Validation failed / idempotency key reused with a different request',
  429: 'Rate limited (Retry-After header)',
  503: 'Dependency unavailable (rate-limit store fail-closed, SMS delivery unavailable)',
};

export function op({ tags, summary, description, auth = false, app, permission, idempotent = false, body, query = [], params = [], ok = 200, data = { type: 'object' }, errors = [] }) {
  const notes = [
    description,
    auth ? `**Auth:** Bearer access token${app ? ` (app: ${app})` : ''}.` : '**Auth:** none.',
    permission ? `**Permission:** \`${permission}\`.` : null,
    idempotent ? '**Idempotency:** `Idempotency-Key` header required (16-160 chars); retries replay the first response (`Idempotency-Replayed: true`).' : null,
  ].filter(Boolean).join('\n\n');
  const parameters = [
    ...params.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
    ...query.map((q) => (typeof q === 'string' ? { name: q, in: 'query', schema: { type: 'string' } } : { in: 'query', ...q })),
    ...(idempotent ? [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 16, maxLength: 160 } }] : []),
  ];
  const codes = new Set([...(auth ? [401, 403] : []), ...(body || query.length || params.length ? [422] : []), 429, 503, ...errors]);
  return {
    tags,
    summary,
    description: notes,
    ...(auth ? { security: [{ bearerAuth: [] }] } : { security: [] }),
    ...(parameters.length ? { parameters } : {}),
    ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
    responses: {
      [ok]: { description: 'Success', content: { 'application/json': { schema: envelope(data) } } },
      ...Object.fromEntries([...codes].sort().map((c) => [c, { description: ERROR_TEXT[c] ?? 'Error', content: { 'application/json': { schema: ref('ErrorResponse') } } }])),
    },
  };
}

export const COMMON_SCHEMAS = {
  PageMeta: { type: 'object', properties: { page: { type: 'integer' }, pageSize: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' } } },
  Device: {
    type: 'object',
    required: ['deviceKey', 'platform'],
    properties: { deviceKey: { type: 'string', pattern: '^[A-Za-z0-9._:-]{8,128}$', description: 'Client-generated install id' }, platform: { type: 'string', enum: ['IOS', 'ANDROID', 'WEB'] }, label: { type: 'string', maxLength: 80 } },
  },
  Me: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      phone: { type: 'string', nullable: true, example: '+201012345678' },
      status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] },
      customerProfile: { type: 'object', nullable: true, properties: { fullName: { type: 'string' }, email: { type: 'string', nullable: true } } },
      captainProfile: { type: 'object', nullable: true, properties: { fullName: { type: 'string' }, verificationStatus: { type: 'string', enum: ['NEW', 'UNDER_REVIEW', 'NEEDS_COMPLETION', 'VERIFIED'] } } },
      adminProfile: { type: 'object', nullable: true, properties: { displayName: { type: 'string' }, email: { type: 'string' } } },
      roles: { type: 'array', items: { type: 'string' } },
      permissions: { type: 'array', items: { type: 'string' } },
    },
  },
  TokenBundle: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['AUTHENTICATED'] },
      tokenType: { type: 'string', example: 'Bearer' },
      accessToken: { type: 'string' },
      accessTokenExpiresAt: { type: 'string', format: 'date-time' },
      refreshToken: { type: 'string', description: 'Opaque, single-use (rotated on every refresh). Store securely.' },
      refreshTokenExpiresAt: { type: 'string', format: 'date-time' },
      session: { type: 'object', properties: { id: { type: 'string' }, app: { type: 'string', enum: ['customer', 'captain', 'admin'] } } },
      user: ref('Me'),
    },
  },
};

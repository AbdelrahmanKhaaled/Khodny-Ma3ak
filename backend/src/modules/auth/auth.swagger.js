import { op, ref } from '../../config/openapi.helpers.js';

const T = ['Auth'];
const device = ref('Device');
const mobileApp = { type: 'string', enum: ['customer', 'captain'] };

export const authSwagger = {
  tags: [{ name: 'Auth', description: 'Phone OTP (mobile) and email/password (admin) authentication, sessions, devices' }],
  paths: {
    '/auth/otp/request': {
      post: op({
        tags: T, summary: 'Request a login code (FR-AUTH-001)',
        description: 'Same response whether or not the phone is registered. OTP length/TTL/attempts/resend values are configurable PROPOSED defaults (DEC-06 pending). Returns 503 OTP_DELIVERY_UNAVAILABLE until an SMS provider is approved.',
        body: { type: 'object', required: ['phone', 'app'], properties: { phone: { type: 'string', example: '01012345678' }, app: mobileApp } },
        data: { type: 'object', properties: { challengeId: { type: 'string' }, expiresAt: { type: 'string' }, codeLength: { type: 'integer' }, resendAfterSeconds: { type: 'integer' } } },
        errors: [422],
      }),
    },
    '/auth/otp/verify': {
      post: op({
        tags: T, summary: 'Verify the login code (FR-AUTH-002)',
        description: 'AUTHENTICATED (existing profile for this app) or REGISTRATION_REQUIRED with a single-use registration token. Errors: OTP_INVALID (attemptsLeft), OTP_EXPIRED, OTP_LOCKED, OTP_ALREADY_USED, ACCOUNT_SUSPENDED.',
        body: { type: 'object', required: ['challengeId', 'code', 'app', 'device'], properties: { challengeId: { type: 'string', format: 'uuid' }, code: { type: 'string', pattern: '^[0-9]{4,8}$' }, app: mobileApp, device } },
        data: { oneOf: [ref('TokenBundle'), { type: 'object', properties: { status: { type: 'string', enum: ['REGISTRATION_REQUIRED'] }, registrationToken: { type: 'string' }, registrationTokenExpiresAt: { type: 'string' }, existingIdentity: { type: 'boolean' } } }] },
        errors: [400],
      }),
    },
    '/auth/register/customer': {
      post: op({
        tags: T, summary: 'Create the customer profile (FR-AUTH-004) and sign in', ok: 201,
        description: 'Consumes the registration token once. Email is optional (DEC-17 pending). Adds a customer profile to an existing captain identity (one identity, R-02). No identity document is requested.',
        body: { type: 'object', required: ['registrationToken', 'fullName', 'device'], properties: { registrationToken: { type: 'string' }, fullName: { type: 'string', minLength: 2, maxLength: 160 }, email: { type: 'string', format: 'email' }, device } },
        data: ref('TokenBundle'), errors: [401, 403, 409],
      }),
    },
    '/auth/register/captain': {
      post: op({
        tags: T, summary: 'Create the captain profile (FR-AUTH-006 personal data) and sign in', ok: 201,
        description: 'Verification status starts at NEW. Identity documents, services and vehicles are Phase 03b.',
        body: { type: 'object', required: ['registrationToken', 'fullName', 'device'], properties: { registrationToken: { type: 'string' }, fullName: { type: 'string' }, device } },
        data: ref('TokenBundle'), errors: [401, 403, 409],
      }),
    },
    '/auth/admin/login': {
      post: op({
        tags: T, summary: 'Admin sign-in (email + password, Argon2id)',
        description: 'Uniform INVALID_CREDENTIALS for unknown email or wrong password; TOO_MANY_ATTEMPTS after the lockout threshold.',
        body: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', format: 'password' }, device: { ...device, description: 'optional, platform WEB' } } },
        data: ref('TokenBundle'), errors: [401, 403],
      }),
    },
    '/auth/refresh': {
      post: op({
        tags: T, summary: 'Rotate tokens',
        description: 'Every refresh returns a NEW refresh token; the old one is dead. Reusing an old token after the grace window revokes the session (REFRESH_TOKEN_REUSED). A concurrent duplicate inside the grace window gets 409 REFRESH_CONFLICT.',
        body: { type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } },
        data: ref('TokenBundle'), errors: [401, 409],
      }),
    },
    '/auth/logout': { post: op({ tags: T, summary: 'Revoke the current session', auth: true }) },
    '/auth/logout-all': { post: op({ tags: T, summary: 'Revoke every session of the account', auth: true }) },
    '/me/sessions': { get: op({ tags: T, summary: 'List my active sessions', auth: true, data: { type: 'array', items: { type: 'object' } } }) },
    '/me/sessions/{id}': { delete: op({ tags: T, summary: 'Revoke one of my sessions', auth: true, params: ['id'], errors: [404] }) },
    '/me/devices': { get: op({ tags: T, summary: 'List my devices', auth: true, data: { type: 'array', items: { type: 'object' } } }) },
    '/me/devices/{id}': { delete: op({ tags: T, summary: 'Remove one of my devices (revokes its sessions)', auth: true, params: ['id'], errors: [404] }) },
    '/me/password': {
      post: op({
        tags: T, summary: 'Change admin password (revokes all sessions)', auth: true, app: 'admin',
        body: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string', format: 'password' }, newPassword: { type: 'string', format: 'password', minLength: 12, maxLength: 128 } } },
      }),
    },
  },
};

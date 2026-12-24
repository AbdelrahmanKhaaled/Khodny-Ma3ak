import { z } from 'zod';
import { fullNameSchema, emailSchema } from '../users/index.js';

/** Arabic-Indic and Eastern Arabic-Indic digits -> ASCII (users may type codes on an Arabic keyboard). */
export const toAsciiDigits = (v) =>
  typeof v === 'string' ? v.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).trim() : v;

const mobileApp = z.enum(['customer', 'captain']);
const deviceKey = z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/, '8-128 chars: letters, digits, . _ : -');
const label = z.string().trim().min(1).max(80).regex(/^[^\p{C}<>]+$/u).optional();

export const mobileDevice = z.object({ deviceKey, platform: z.enum(['IOS', 'ANDROID']), label }).strict();
export const webDevice = z.object({ deviceKey, platform: z.literal('WEB'), label }).strict();

export const otpRequestBody = z.object({ phone: z.string().min(3).max(32), app: mobileApp }).strict();

export const otpVerifyBody = z.object({
  challengeId: z.uuid(),
  code: z.preprocess(toAsciiDigits, z.string().regex(/^\d{4,8}$/, 'must be 4-8 digits')),
  app: mobileApp,
  device: mobileDevice,
}).strict();

const registrationToken = z.string().min(20).max(4096);
export const registerCustomerBody = z.object({ registrationToken, fullName: fullNameSchema, email: emailSchema.optional(), device: mobileDevice }).strict();
export const registerCaptainBody = z.object({ registrationToken, fullName: fullNameSchema, device: mobileDevice }).strict();

export const adminLoginBody = z.object({
  email: emailSchema,
  // Never validate password strength at login (it would leak policy changes); just bound the size.
  password: z.string().min(1).max(1024),
  device: webDevice.optional(),
}).strict();

export const refreshBody = z.object({ refreshToken: z.string().min(20).max(512) }).strict();

export const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(1024), newPassword: z.string().min(12).max(128) }).strict();

export const idParam = z.object({ id: z.uuid() });

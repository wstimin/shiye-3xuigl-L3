import { registrationSchema } from '../vpn.js';
import { z } from 'zod';

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
  entry: z.enum(['admin', 'user']).default('user')
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(256)
});

export const userCredentialsSchema = z.object({
  currentPassword: changePasswordSchema.shape.currentPassword,
  username: registrationSchema.shape.username.optional(),
  newPassword: registrationSchema.shape.password.optional()
}).strict().refine(input => input.username || input.newPassword, '请填写新用户名或新密码');

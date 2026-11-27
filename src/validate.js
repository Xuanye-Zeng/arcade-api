import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { BATTLESHIP_SIZE } from '@xuanye-zeng/arcade-core';

// zValidator, but a failed check answers 400 with the first problem as one
// sentence instead of zod's whole issue list.
export function validate(target, schema) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json({ error: result.error.issues[0].message }, 400);
    }
  });
}

const email = z
  .string('Email is required')
  .trim()
  .toLowerCase()
  .max(254, 'That email is too long')
  .pipe(z.email('Enter a valid email address'));

export const signupBody = z.object({
  email,
  username: z
    .string('Username is required')
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,20}$/, 'Usernames are 3 to 20 letters, numbers, - or _'),
  password: z
    .string('Password is required')
    .min(8, 'Passwords need at least 8 characters')
    // bcrypt only looks at the first 72 bytes and ignores the rest.
    .refine((value) => Buffer.byteLength(value) <= 72, 'Passwords can be at most 72 bytes')
});

export const loginBody = z.object({
  email,
  password: z.string('Password is required').min(1, 'Password is required')
});

const id = z.string().regex(/^\d{1,9}$/, 'Ids are whole numbers').transform(Number);

export const idParam = z.object({ id });

const coordinate = (axis) =>
  z
    .number(`${axis} must be a number`)
    .int(`${axis} must be a whole number`)
    .min(0, `${axis} must be between 0 and ${BATTLESHIP_SIZE - 1}`)
    .max(BATTLESHIP_SIZE - 1, `${axis} must be between 0 and ${BATTLESHIP_SIZE - 1}`);

export const shotBody = z.object({
  x: coordinate('x'),
  y: coordinate('y')
});

export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export const avatarForm = z.object({
  avatar: z
    .instanceof(File, 'Choose an image to upload')
    .refine((file) => AVATAR_TYPES.includes(file.type), 'Use a PNG, JPEG, WebP or GIF image')
    .refine((file) => file.size <= AVATAR_MAX_BYTES, 'Images can be at most 5 MB')
});

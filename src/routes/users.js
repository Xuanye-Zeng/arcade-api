import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import sharp from 'sharp';
import { query } from '../db.js';
import { requireUser } from '../session.js';
import { AVATAR_MAX_BYTES, avatarForm, idParam, validate } from '../validate.js';

// Avatars are shown at 50x50, so 100x100 covers high-density screens.
const AVATAR_SIZE = 100;

const users = new Hono();

users.get('/:id/avatar', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await query('select avatar, avatar_type from users where id = $1', [id]);

  if (!row?.avatar) {
    throw new HTTPException(404, { message: 'That user has no avatar' });
  }

  return c.body(row.avatar, 200, {
    'Content-Type': row.avatar_type,
    'Cache-Control': 'public, max-age=3600'
  });
});

users.put(
  '/:id/avatar',
  requireUser,
  validate('param', idParam),
  bodyLimit({
    // A little over the image limit to leave room for the multipart wrapping.
    maxSize: AVATAR_MAX_BYTES + 64 * 1024,
    onError: (c) => c.json({ error: 'Images can be at most 5 MB' }, 413)
  }),
  validate('form', avatarForm),
  async (c) => {
    const { id } = c.req.valid('param');
    const { avatar } = c.req.valid('form');
    const user = c.get('user');

    if (id !== user.id) {
      throw new HTTPException(403, { message: 'You can only change your own avatar' });
    }

    // Re-encoding also throws away anything that isn't really an image,
    // whatever its Content-Type said.
    let image;
    try {
      image = await sharp(Buffer.from(await avatar.arrayBuffer()))
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw new HTTPException(400, { message: "That file couldn't be read as an image" });
    }

    await query('update users set avatar = $2, avatar_type = $3 where id = $1', [
      id,
      image,
      'image/webp'
    ]);

    return c.json({ user: { ...user, hasAvatar: true } }, 200);
  }
);

export default users;

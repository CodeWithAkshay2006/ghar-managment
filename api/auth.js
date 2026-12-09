import {
  isRequestAuthorized,
  verifyPasscodeString,
  createSessionCookieHeader
} from '../lib/security.js';

export default async function handler(req, res) {
  const expected = String(process.env.APP_PASSCODE || '').trim();

  if (req.method === 'GET') {
    const aiEnabled = !!String(process.env.GEMINI_API_KEY || '').trim();
    return res.status(200).json({
      passcodeRequired: !!expected,
      authorized: isRequestAuthorized(req, process.env),
      aiEnabled
    });
  }

  if (req.method === 'POST') {
    if (!expected) {
      return res.status(200).json({ ok: true, passcodeRequired: false });
    }
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const passcode = String(body.passcode || '').trim();
    if (!verifyPasscodeString(passcode, expected)) {
      return res.status(401).json({ error: 'Incorrect household passcode.' });
    }
    const isHttps = req.headers?.['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
    res.setHeader('Set-Cookie', createSessionCookieHeader(expected, isHttps));
    return res.status(200).json({ ok: true, passcodeRequired: true });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', 'ghar_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

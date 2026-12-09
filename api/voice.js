import { isRequestAuthorized } from '../lib/security.js';
import { createSheetsRepo } from '../lib/sheetsClient.js';
import { createInventoryService } from '../lib/inventoryService.js';
import { createVoiceService } from '../lib/geminiService.js';

export default async function handler(req, res) {
  if (!isRequestAuthorized(req, process.env)) {
    return res.status(401).json({ error: 'Passcode required', code: 'AUTH_REQUIRED' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
    const body = typeof rawBody === 'string' ? JSON.parse(rawBody || '{}') : (rawBody || {});
    const repo = createSheetsRepo({ env: process.env });
    const inventoryService = createInventoryService(repo);
    const voiceService = createVoiceService(inventoryService, { env: process.env });

    if (body.action === 'confirm') {
      const result = await voiceService.executeConfirmedVoiceAction(body.confirmedAction);
      return res.status(200).json(result);
    }

    if (body.action === 'interpretAudio') {
      const result = await voiceService.interpretVoiceAudio(
        body.audioBase64,
        body.mimeType,
        String(body.languageHint || 'hinglish')
      );
      return res.status(200).json(result);
    }

    const transcript = String(body.transcript || '');
    const languageHint = String(body.languageHint || 'hinglish');
    const result = await voiceService.interpretVoiceCommand(transcript, languageHint);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Could not process voice command.' });
  }
}

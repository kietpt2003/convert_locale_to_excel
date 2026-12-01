import type { Request, Response } from 'express';

import { createLanguageKeyExport, LanguageKeyExportValidationError } from '../utils/exportLanguageKeys.js';

export async function exportLanguageKeys(req: Request, res: Response) {
  try {
    const file = await createLanguageKeyExport(req.body);
    res.attachment(file.fileName);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    return res.send(file.body);
  } catch (error) {
    if (error instanceof LanguageKeyExportValidationError) return res.status(400).json({ message: error.message });
    console.error('Language key export failed:', error);
    return res.status(500).json({ message: 'Cannot export language keys.' });
  }
}

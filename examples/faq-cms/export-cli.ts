import { getPayload } from 'payload';
import { exportFaq } from './export';

const [target] = process.argv.slice(2);
if (!target || process.argv.length !== 3) {
  console.error('Aufruf: npm run export:faq -- /pfad/zur/content.json');
  process.exitCode = 1;
} else {
  try {
    const { default: config } = await import('./payload.config');
    const payload = await getPayload({ config });
    try {
      await exportFaq(payload, target);
      console.log(`FAQ exportiert: ${target}`);
    } finally {
      await payload.destroy();
    }
  } catch {
    console.error(
      'FAQ-Export fehlgeschlagen. Prüfe Datenbank, Migration, Leserechte und Inhaltsdatei.',
    );
    process.exitCode = 1;
  }
}

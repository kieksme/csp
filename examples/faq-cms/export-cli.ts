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
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

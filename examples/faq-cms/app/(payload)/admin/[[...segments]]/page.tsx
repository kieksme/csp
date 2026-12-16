import { generatePageMetadata, RootPage } from '@payloadcms/next/views';
import config from '../../../../payload.config';
import { importMap } from '../importMap';

type Props = {
  params: Promise<{ segments: string[] }>;
  searchParams: Promise<Record<string, string | string[]>>;
};

export const generateMetadata = ({ params, searchParams }: Props) =>
  generatePageMetadata({ config, params, searchParams });

export default function Admin({ params, searchParams }: Props) {
  return RootPage({ config, importMap, params, searchParams });
}

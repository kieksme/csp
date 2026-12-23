import { generatePageMetadata, RootPage } from '@payloadcms/next/views';
import { redirect } from 'next/navigation';
import { getPayload } from 'payload';
import config from '../../../../payload.config';
import { importMap } from '../importMap';

type Props = {
  params: Promise<{ segments?: string[] }>;
  searchParams: Promise<Record<string, string | string[]>>;
};

const adminParams = (params: Props['params']) =>
  params.then(({ segments }) => ({ segments: segments ?? [] }));

export const generateMetadata = ({ params, searchParams }: Props) =>
  generatePageMetadata({ config, params: adminParams(params), searchParams });

export default async function Admin({ params, searchParams }: Props) {
  const { segments } = await params;
  if (!segments?.length) {
    const payload = await getPayload({ config });
    const firstUser = await payload.db.findOne({ collection: 'users' });
    if (!firstUser) redirect('/admin/create-first-user');
  }

  return RootPage({
    config,
    importMap,
    params: adminParams(params),
    searchParams,
  });
}

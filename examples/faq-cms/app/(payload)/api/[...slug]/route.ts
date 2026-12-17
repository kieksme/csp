import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from '@payloadcms/next/routes';
import { acceptsWriteOrigin } from '../../../../origin';
import config from '../../../../payload.config';

type Handler = ReturnType<typeof REST_POST>;

function protectWrite(handler: Handler): Handler {
  return async (request, args) => {
    if (!acceptsWriteOrigin(request.headers, (await config).serverURL))
      return Response.json({ error: 'Forbidden origin' }, { status: 403 });
    return handler(request, args);
  };
}

export const GET = REST_GET(config);
export const POST = protectWrite(REST_POST(config));
export const PATCH = protectWrite(REST_PATCH(config));
export const DELETE = protectWrite(REST_DELETE(config));
export const PUT = protectWrite(REST_PUT(config));
export const OPTIONS = REST_OPTIONS(config);

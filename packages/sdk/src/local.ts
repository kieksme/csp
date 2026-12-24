import type { ServerContext } from './index.js';

/** GETs one of the instance's own API routes in process and returns its JSON; throws on any other status than 200. */
export async function localJson(ctx: Pick<ServerContext, 'app'>, url: string) {
  const response = await ctx.app.inject({ method: 'GET', url });
  if (response.statusCode !== 200) throw new Error('Backend unavailable');
  return response.json();
}

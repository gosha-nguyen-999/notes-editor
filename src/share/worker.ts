import { handleShareRequest, type ShareKvStore } from "./handler";

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface ShareWorkerEnv {
  ASSETS?: AssetsBinding;
  PUBLIC_SHARES?: ShareKvStore;
}

export async function handleWorkerFetch(
  request: Request,
  env: ShareWorkerEnv,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/share" || pathname.startsWith("/api/share/")) {
    return handleShareRequest(request, env.PUBLIC_SHARES ?? null);
  }
  if (env.ASSETS) {
    return env.ASSETS.fetch(request);
  }
  return new Response("Not found", { status: 404 });
}

export default {
  fetch: handleWorkerFetch,
};

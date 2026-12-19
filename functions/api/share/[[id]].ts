import {
  handleShareRequest,
  type ShareKvStore,
} from "../../../src/share/handler";

interface PagesFunctionEnv {
  PUBLIC_SHARES?: ShareKvStore;
}

interface PagesFunctionContext {
  request: Request;
  env?: PagesFunctionEnv;
}

export async function onRequest(
  context: PagesFunctionContext,
): Promise<Response> {
  return handleShareRequest(
    context.request,
    context.env?.PUBLIC_SHARES ?? null,
  );
}

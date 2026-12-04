import { invoke } from "@tauri-apps/api/core";

const TOKEN_KEY = "notes_editor_stage0_github_token";

interface GetItemResponse {
  data: string | null;
}

export async function saveSecureToken(token: string): Promise<void> {
  await invoke("plugin:secure-storage|set_item", {
    payload: {
      prefixedKey: TOKEN_KEY,
      data: token,
    },
  });
}

export async function loadSecureToken(): Promise<string | null> {
  const res = await invoke<GetItemResponse>("plugin:secure-storage|get_item", {
    payload: {
      prefixedKey: TOKEN_KEY,
    },
  });
  return res?.data ?? null;
}

export function maskTokenTail(token: string): string {
  if (token.length < 4) {
    return "****";
  }
  return `…${token.slice(-4)}`;
}

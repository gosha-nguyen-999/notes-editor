/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { resolveEffectiveWebUrl } from "../src/core/public-shares";
import appSource from "../src/ui/App.tsx?raw";
import shareDialogSource from "../src/ui/ShareDialog.tsx?raw";
import connectGitHubSource from "../src/ui/ConnectGitHubScreen.tsx?raw";
import connectGoogleSource from "../src/ui/ConnectGoogleScreen.tsx?raw";
import webDeployDocRaw from "../docs/WEB-DEPLOY.md?raw";

describe("resolveEffectiveWebUrl (src/core/public-shares.ts)", () => {
  it("uses current browser href on web and ignores desktop defaults", () => {
    expect(
      resolveEffectiveWebUrl({
        isWeb: true,
        currentHref: "https://live.example.workers.dev/#/page/Welcome",
        syncedWebUrl: "https://old.example.workers.dev",
        defaultWebUrl: "https://default.example.workers.dev",
      }),
    ).toBe("https://live.example.workers.dev");
  });

  it("prefers syncedWebUrl over defaultWebUrl on desktop/Android", () => {
    expect(
      resolveEffectiveWebUrl({
        isWeb: false,
        currentHref: "http://tauri.localhost/",
        syncedWebUrl: "https://custom.example.com/",
        defaultWebUrl: "https://default.example.workers.dev",
      }),
    ).toBe("https://custom.example.com");
  });

  it("falls back to defaultWebUrl when syncedWebUrl is absent or invalid", () => {
    expect(
      resolveEffectiveWebUrl({
        isWeb: false,
        currentHref: "http://tauri.localhost/",
        syncedWebUrl: null,
        defaultWebUrl: "https://default.example.workers.dev/",
      }),
    ).toBe("https://default.example.workers.dev");

    expect(
      resolveEffectiveWebUrl({
        isWeb: false,
        syncedWebUrl: "not-a-url",
        defaultWebUrl: "https://default.example.workers.dev",
      }),
    ).toBe("https://default.example.workers.dev");

    expect(
      resolveEffectiveWebUrl({
        isWeb: false,
        syncedWebUrl: null,
        defaultWebUrl: null,
      }),
    ).toBeNull();
  });
});

describe("Default web URL, origin auto-update & compact ShareDialog footer", () => {
  it("App wires VITE_DEFAULT_WEB_APP_URL, resolveEffectiveWebUrl, and origin change auto-update", () => {
    expect(appSource).toContain("VITE_DEFAULT_WEB_APP_URL");
    expect(appSource).toContain("resolveEffectiveWebUrl");
    // Must not skip updating webUrl when a different https:// origin is visited
    expect(appSource).not.toMatch(
      /if\s*\(\s*!publicSharesLoadedRef\.current\s*\|\|\s*publicSharesData\.webUrl\s*\)\s*return/,
    );
  });

  it("ShareDialog renders configured webUrl in a compact footer after Personal and Public sections", () => {
    expect(shareDialogSource).toContain("share-web-url-footer");
    const publicIdx = shareDialogSource.indexOf("Public link (anyone with the link)");
    const footerIdx = shareDialogSource.indexOf("share-web-url-footer");
    expect(publicIdx).toBeGreaterThan(-1);
    expect(footerIdx).toBeGreaterThan(publicIdx);
  });

  it("docs/WEB-DEPLOY.md documents VITE_DEFAULT_WEB_APP_URL", () => {
    expect(webDeployDocRaw).toContain("VITE_DEFAULT_WEB_APP_URL");
  });

  it("ConnectGitHubScreen and ConnectGoogleScreen do not reset deviceName after user clears it", () => {
    expect(connectGitHubSource).toContain("deviceNameEdited");
    expect(connectGitHubSource).not.toMatch(
      /if\s*\(\s*!initialAccount\s*&&\s*defaultDeviceNameValue\s*&&\s*!deviceName\s*\)/,
    );
    expect(connectGoogleSource).toContain("deviceNameEdited");
    expect(connectGoogleSource).not.toMatch(
      /if\s*\(\s*defaultDeviceNameValue\s*&&\s*!deviceName\s*\)/,
    );
  });

  it("ConnectGitHubScreen Step 2 clarifies reusing a saved token is allowed", () => {
    expect(connectGitHubSource).toContain("Use an existing token, or create one");
    expect(connectGitHubSource).toContain("Skip straight to Step 3");
    expect(connectGitHubSource).not.toContain("don&apos;t reuse it on another device");
  });
});

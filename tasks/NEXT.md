# Next Builder Instruction

Status: ready
Action: Fix review comments on PR 77
Updated: 2026-12-27
Notes: Move temp wrangler config in scripts/deploy-worker.mjs out of dist/ into .wrangler/deploy-config.json (with assets.directory: "../dist") so it can never be uploaded as a public static asset, and move process.exit() after try/finally so cleanup runs. (PR 78 is already approved and will merge right after PR 77!)

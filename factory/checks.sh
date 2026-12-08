#!/usr/bin/env bash
# The repo's checks. Exit 0 only when the branch is fit to review.
#
# The gate runs this script from the main checkout with the job's worktree as
# the working directory. Keep it fast, deterministic and non-interactive: no
# watch modes, no prompts, nothing that rewrites files.
set -euo pipefail

# A fresh worktree has no node_modules of its own.
pnpm install --frozen-lockfile

# check:versions, Prettier, TypeScript, Vitest, Doku-Abgleich und alle Builds.
# Deckungsgleich mit dem Validate-Job in .github/workflows/ci.yml.
pnpm check

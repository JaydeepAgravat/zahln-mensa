# Commands

Every command run while building this repo, with what it does in plain English. Newest commits append at the bottom.

## T1: scaffold the workspace

| Command | What it does |
|---|---|
| `node -v` | Prints the installed Node.js version (here v24.16.0), to check it matches `.node-version`. |
| `pnpm -v` | Prints the installed pnpm version (here 12.6.0), which is the version we pin in `packageManager`. |
| `mkdir -p apps packages docs/journal` | Creates the folders. `-p` creates missing parent folders and does not fail if a folder already exists. |
| `git init -b main` | Turns the current folder into a new Git repository. `-b main` names the first branch `main` instead of the old default `master`. |
| `git config user.name "Jaydeep Agravat"` | Sets the author name for commits **in this repo only** (stored in `.git/config`). Without `--global` it does not touch your other repos. |
| `git config user.email "117134691+JaydeepAgravat@users.noreply.github.com"` | Sets the author email for this repo only. The GitHub `noreply` address links commits to the account without exposing a real email. |
| `touch apps/.gitkeep packages/.gitkeep` | Creates empty files. Git does not track empty folders, so a placeholder file keeps `apps/` and `packages/` in the repo. |
| `pnpm install` | Reads `package.json` and `pnpm-workspace.yaml`, downloads dependencies into the global pnpm store, links them into `node_modules/`, and writes `pnpm-lock.yaml`. Run after cloning or after changing any dependency. |
| `pnpm check` | Runs the `check` script from the root `package.json`, which is `turbo run typecheck lint test`: Turborepo runs those three tasks in every workspace package that defines them. Run before every commit. |
| `git add -A` | Stages every change in the working tree (new, modified and deleted files) for the next commit. `-A` means "all". |
| `git status --short` | Shows which files are staged or changed, one line per file. `--short` gives the compact two-letter form (`A ` = added to the stage). |
| `git diff --cached --stat` | Shows a summary of what is staged: files and lines added or removed. `--cached` means "compare the stage with the last commit", `--stat` means "summary only". |

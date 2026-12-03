#!/usr/bin/env bash
set -euo pipefail
branch=automation/npm-release-catalog
proposal="$RUNNER_TEMP/npm-releases.json"
node scripts/registry.mjs check
node scripts/npm-auto-release.mjs catalog "$proposal"
[[ -f "$proposal" ]] || exit 0
cp "$proposal" repository/npm-releases.json
node scripts/registry.mjs check
git diff --check
gh auth setup-git
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
old=$(git ls-remote --heads origin "refs/heads/$branch" | cut -f1)
if [[ -n "$old" ]]; then
  git fetch --no-tags origin "refs/heads/$branch"
  [[ "$(git rev-parse FETCH_HEAD)" == "$old" ]]
  [[ "$(git log -1 --format=%ae "$old")" == '41898282+github-actions[bot]@users.noreply.github.com' ]]
  if ! git merge-base --is-ancestor "$old" HEAD; then
    [[ "$(git diff --name-only HEAD..."$old")" == 'repository/npm-releases.json' ]]
  fi
fi
if [[ -z "$old" ]] || ! git diff --quiet "$old" -- repository/npm-releases.json; then
  git add repository/npm-releases.json
  git commit -m 'chore: register verified npm releases'
  git push --force-with-lease="refs/heads/$branch:$old" origin "HEAD:refs/heads/$branch"
fi
if [[ -z "$(gh pr list --repo "$GITHUB_REPOSITORY" --state open --base main --head "$branch" --json number --jq '.[0].number // empty')" ]]; then
  gh pr create --repo "$GITHUB_REPOSITORY" --base main --head "$branch" \
    --title 'Register verified npm plugin releases' \
    --body 'Generated from explicit release requests after verifying the exact public npm tarball and embedded ZIP length/SHA-256. Review before merging. No host deployment.'
fi
[[ ! -f "$proposal.blocked" ]]

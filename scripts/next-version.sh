#!/usr/bin/env bash
# Prints the version of the next release, without a leading v: the newest
# release tag (vX.Y.Z) of the repository in the current directory, bumped by
# patch, minor or major. Fails when there is no release tag yet: the first one
# (v0.2.2, the last image published by hand) is created by hand.
# Used by .github/workflows/release.yml.
set -euo pipefail

bump="${1:-}"
case "$bump" in
  patch | minor | major) ;;
  *)
    echo "usage: next-version.sh patch|minor|major" >&2
    exit 2
    ;;
esac

latest="$(git tag --list 'v*' | grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' | sort -V | tail -n 1 || true)"
if [ -z "$latest" ]; then
  echo "no vX.Y.Z tag yet: tag the current release first, e.g. git tag v0.2.2 <commit> && git push origin v0.2.2" >&2
  exit 1
fi
IFS=. read -r major minor patch <<<"${latest#v}"

case "$bump" in
  patch) patch=$((patch + 1)) ;;
  minor) minor=$((minor + 1)) patch=0 ;;
  major) major=$((major + 1)) minor=0 patch=0 ;;
esac
echo "${major}.${minor}.${patch}"

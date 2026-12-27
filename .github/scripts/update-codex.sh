#!/usr/bin/env bash
# Check for a newer stable Codex CLI release and, when one exists, update the
# add-on to it: the CODEX_VERSION pin in the Dockerfile, a patch bump of the add-on
# version in config.yaml, and a new CHANGELOG section. Nothing is committed here.
#
# A release counts only when it is published (not a draft or prerelease), its
# tag is a plain rust-vX.Y.Z, and it already has the Linux musl archives the
# Dockerfile downloads for every supported architecture, since assets can be
# uploaded after a release appears.
#
# Writes update=true|false, and on an update codex_version, previous_version,
# and addon_version, to GITHUB_OUTPUT when it is set.
set -euo pipefail

readonly DOCKERFILE="codex_habitat/Dockerfile"
readonly CONFIG="codex_habitat/config.yaml"
readonly CHANGELOG="codex_habitat/CHANGELOG.md"
readonly OUTPUT="${GITHUB_OUTPUT:-/dev/null}"

current="$(sed -n 's/^ARG CODEX_VERSION="\(.*\)"$/\1/p' "${DOCKERFILE}")"
addon_current="$(sed -n 's/^version: "\(.*\)"$/\1/p' "${CONFIG}")"
if ! [[ "${current}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
   ! [[ "${addon_current}" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "::error::Could not read CODEX_VERSION from ${DOCKERFILE} or version from ${CONFIG}."
  exit 1
fi

# Require verified digests for every downloaded binary, and update the version
# and its checksum pins together. Releases missing a digest cannot be built.
readonly RELEASES_FILTER='
  def digest($name): [.assets[] | select(.name == $name) | .digest // ""][0] // "";
  .[]
  | select((.draft | not) and (.prerelease | not))
  | select(.tag_name | test("^rust-v[0-9]+\\.[0-9]+\\.[0-9]+$"))
  | [(.tag_name | ltrimstr("rust-v")),
     digest("codex-x86_64-unknown-linux-musl.tar.gz"),
     digest("codex-aarch64-unknown-linux-musl.tar.gz"),
     digest("codex-code-mode-host-x86_64-unknown-linux-musl.tar.gz"),
     digest("codex-code-mode-host-aarch64-unknown-linux-musl.tar.gz")]
  | select(.[1:] | all(test("^sha256:[a-f0-9]{64}$")))
  | @tsv
'
# The releases listing is large, and GitHub sometimes drops the connection
# partway through ("stream error: ... CANCEL"). Retry before failing the run.
readonly RELEASES_ATTEMPTS=4
for attempt in $(seq 1 "${RELEASES_ATTEMPTS}"); do
  if release="$(gh api 'repos/openai/codex/releases?per_page=50' --jq "${RELEASES_FILTER}" | sort -V | tail -n 1)"; then
    break
  fi
  if [ "${attempt}" -eq "${RELEASES_ATTEMPTS}" ]; then
    echo "::error::Could not list Codex releases after ${RELEASES_ATTEMPTS} attempts."
    exit 1
  fi
  echo "::warning::Listing Codex releases failed (attempt ${attempt} of ${RELEASES_ATTEMPTS}); retrying."
  sleep "$((attempt * 15))"
done
if [ -z "${release}" ]; then
  echo "::error::Found no stable Codex release with all Linux musl archive digests."
  exit 1
fi

IFS=$'\t' read -r latest codex_x86 codex_arm host_x86 host_arm <<< "${release}"
if ! [[ "$latest" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || ! [[ "$codex_x86" =~ ^sha256:[a-f0-9]{64}$ && "$codex_arm" =~ ^sha256:[a-f0-9]{64}$ && "$host_x86" =~ ^sha256:[a-f0-9]{64}$ && "$host_arm" =~ ^sha256:[a-f0-9]{64}$ ]]; then
  echo '::error::Release checksum metadata is invalid.'
  exit 1
fi
newest="$(printf '%s\n%s\n' "${current}" "${latest}" | sort -V | tail -n 1)"
if [ "${latest}" = "${current}" ] || [ "${newest}" != "${latest}" ]; then
  echo "Codex ${current} is up to date (latest stable release: ${latest})."
  echo "update=false" >> "${OUTPUT}"
  exit 0
fi

IFS=. read -r major minor patch <<< "${addon_current}"
addon_next="${major}.${minor}.$((patch + 1))"

sed -i "s/^ARG CODEX_VERSION=\"${current}\"$/ARG CODEX_VERSION=\"${latest}\"/" "${DOCKERFILE}"
for pair in "CODEX_X86_SHA:${codex_x86#sha256:}" "CODEX_ARM_SHA:${codex_arm#sha256:}" \
            "CODEX_HOST_X86_SHA:${host_x86#sha256:}" "CODEX_HOST_ARM_SHA:${host_arm#sha256:}"; do
  arg="${pair%%:*}"
  digest="${pair#*:}"
  grep -Eq "^ARG ${arg}=\"[0-9a-f]{64}\"$" "$DOCKERFILE" || exit 1
  sed -i "s/^ARG ${arg}=\"[0-9a-f]*\"$/ARG ${arg}=\"${digest}\"/" "$DOCKERFILE"
  grep -Fxq "ARG ${arg}=\"${digest}\"" "$DOCKERFILE" || exit 1
done
sed -i "s/^version: \"${addon_current}\"$/version: \"${addon_next}\"/" "${CONFIG}"

entry="- Codex CLI ${current} → [${latest}](https://github.com/openai/codex/releases/tag/rust-v${latest})."
changelog_updated="$(mktemp)"
# Move pending notes into this release once; leave an empty Unreleased section.
ENTRY="${entry}" awk -v version="${addon_next}" '
  !done && /^## / {
    print "## Unreleased"
    print ""
    print "## " version
    print ""
    print ENVIRON["ENTRY"]
    done = 1
    if ($0 == "## Unreleased") next
    print ""
  }
  { print }
' "${CHANGELOG}" > "${changelog_updated}"
cat "${changelog_updated}" > "${CHANGELOG}"
rm -f "${changelog_updated}"

if ! grep -qx "ARG CODEX_VERSION=\"${latest}\"" "${DOCKERFILE}" \
  || ! grep -qx "version: \"${addon_next}\"" "${CONFIG}" \
  || ! grep -qx "## ${addon_next}" "${CHANGELOG}"; then
  echo "::error::Failed to apply the Codex ${latest} update."
  exit 1
fi

echo "Updating Codex ${current} -> ${latest}; add-on ${addon_current} -> ${addon_next}."
{
  echo "update=true"
  echo "codex_version=${latest}"
  echo "previous_version=${current}"
  echo "addon_version=${addon_next}"
} >> "${OUTPUT}"

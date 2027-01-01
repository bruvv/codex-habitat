# Build settings live in this file rather than build.yaml, which Home Assistant
# retired in April 2026 (Supervisor logs a deprecation warning when it finds
# one). The base image is Home Assistant's multi-arch manifest, so this one
# FROM serves both amd64 and aarch64.
ARG BUILD_FROM=ghcr.io/home-assistant/base:3.23@sha256:b9916671d3df931e47f2f90a219520e091b364c3a05a6d54dc5c9e1545bccf0b
FROM --platform=$BUILDPLATFORM ${BUILD_FROM} AS terminal-builder
# Compile the pinned browser frontend during the image build, never on a user's HA.
# Only the self-contained HTML is copied into the runtime image.
RUN apk add --no-cache ca-certificates curl npm patch
COPY terminal-client /build/terminal-client
RUN sh /build/terminal-client/build.sh /tmp/ttyd-xterm6.html

FROM ${BUILD_FROM}

# Supervisor passes BUILD_ARCH. BuildKit sets TARGETARCH, which lets a plain
# local "docker build" work without extra arguments.
ARG BUILD_ARCH
ARG TARGETARCH
# Pinned versions. The Codex auto-update workflow bumps CODEX_VERSION.
ARG TTYD_VERSION="1.7.7"
ARG TRZSZ_VERSION="1.2.0"
ARG CODEX_VERSION="0.180.0"
# SHA-256 from the official release asset metadata / upstream SHA256SUMS.
ARG TTYD_X86_SHA="8a217c968aba172e0dbf3f34447218dc015bc4d5e59bf51db2f2cd12b7be4f55"
ARG TTYD_ARM_SHA="b38acadd89d1d396a0f5649aa52c539edbad07f4bc7348b27b4f4b7219dd4165"
ARG TRZSZ_X86_SHA="70e3e0847177d4c7b681a8ec19fa00092e422a6c628ef9d8a5db6dfbf4612add"
ARG TRZSZ_ARM_SHA="9a73c237b6b12af267e878591ff22a01c97ca9d1cd8125f9ff4ffd6df4fea97c"
ARG CODEX_X86_SHA="5e71d014a798f154f0bf569f7b3b580b6506ddc3981fadbe8c7947c9bb8ea008"
ARG CODEX_ARM_SHA="4ed8e88d543f90fb5d695303f739f3ec50a515cf1d8cf04f6c24e3d5c9b7409c"
ARG CODEX_HOST_X86_SHA="2de8c46ca180946201e04e0ccbdadc595c859b95a4530310ae07b9e6a9636c98"
ARG CODEX_HOST_ARM_SHA="e8bf862489d767f387807ddfd3b1c2c5fd51ecfba38d9fc432a35c83b92590e8"

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TERM=xterm-256color

# Codex is installed from a pinned GitHub release (CODEX_VERSION) rather than the
# always-latest installer, so a new Codex release cannot change the add-on's
# behavior until the pin is bumped. ttyd provides the terminal that Home
# Assistant exposes through Ingress. trzsz supplies the trz/tsz commands; ttyd's
# bundled client turns them into a browser file picker so files can be attached
# to (and downloaded from) the terminal.
#
# BUILD_ARCH is the Home Assistant architecture name (amd64, aarch64); BuildKit's
# TARGETARCH spells Arm as arm64. Each upstream spells the CPU architecture
# differently in its release assets, so it is mapped per project.
RUN case "${BUILD_ARCH:-${TARGETARCH}}" in \
      amd64) TTYD_ARCH=x86_64; TRZSZ_ARCH=x86_64; CODEX_TARGET=x86_64-unknown-linux-musl; TTYD_SHA=$TTYD_X86_SHA; TRZSZ_SHA=$TRZSZ_X86_SHA; CODEX_SHA=$CODEX_X86_SHA; CODEX_HOST_SHA=$CODEX_HOST_X86_SHA ;; \
      aarch64|arm64) TTYD_ARCH=aarch64; TRZSZ_ARCH=aarch64; CODEX_TARGET=aarch64-unknown-linux-musl; TTYD_SHA=$TTYD_ARM_SHA; TRZSZ_SHA=$TRZSZ_ARM_SHA; CODEX_SHA=$CODEX_ARM_SHA; CODEX_HOST_SHA=$CODEX_HOST_ARM_SHA ;; \
      *) echo "Unsupported architecture: BUILD_ARCH='${BUILD_ARCH}' TARGETARCH='${TARGETARCH}'" >&2; exit 1 ;; \
    esac \
  && apk add --no-cache \
      bash \
      bubblewrap \
      ca-certificates \
      curl \
      git \
      grep \
      gzip \
      jq \
      nodejs \
      ripgrep \
      tar \
      tmux \
  && update-ca-certificates \
  && curl -fsSL "https://github.com/tsl0922/ttyd/releases/download/${TTYD_VERSION}/ttyd.${TTYD_ARCH}" -o /usr/local/bin/ttyd \
  && echo "${TTYD_SHA}  /usr/local/bin/ttyd" | sha256sum -c - \
  && chmod 0755 /usr/local/bin/ttyd \
  && curl -fsSL "https://github.com/trzsz/trzsz-go/releases/download/v${TRZSZ_VERSION}/trzsz_${TRZSZ_VERSION}_linux_${TRZSZ_ARCH}.tar.gz" -o /tmp/trzsz.tar.gz \
  && echo "${TRZSZ_SHA}  /tmp/trzsz.tar.gz" | sha256sum -c - \
  && mkdir -p /tmp/trzsz \
  && tar -xzf /tmp/trzsz.tar.gz -C /tmp/trzsz \
  && find /tmp/trzsz -type f \( -name trz -o -name tsz -o -name trzsz \) -exec install -m 0755 {} /usr/local/bin/ \; \
  && rm -rf /tmp/trzsz /tmp/trzsz.tar.gz \
  && trz --version \
  && curl -fsSL "https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-${CODEX_TARGET}.tar.gz" -o /tmp/codex.tar.gz \
  && echo "${CODEX_SHA}  /tmp/codex.tar.gz" | sha256sum -c - \
  && mkdir -p /tmp/codex \
  && tar -xzf /tmp/codex.tar.gz -C /tmp/codex \
  && install -m 0755 "$(find /tmp/codex -type f -name 'codex*' ! -name '*.sigstore' | head -n 1)" /usr/local/bin/codex \
  && rm -rf /tmp/codex /tmp/codex.tar.gz \
  && curl -fsSL "https://github.com/openai/codex/releases/download/rust-v${CODEX_VERSION}/codex-code-mode-host-${CODEX_TARGET}.tar.gz" -o /tmp/codex-code-mode-host.tar.gz \
  && echo "${CODEX_HOST_SHA}  /tmp/codex-code-mode-host.tar.gz" | sha256sum -c - \
  && mkdir -p /tmp/codex-code-mode-host \
  && tar -xzf /tmp/codex-code-mode-host.tar.gz -C /tmp/codex-code-mode-host \
  && set -- $(find /tmp/codex-code-mode-host -type f -perm /111 -name 'codex-code-mode-host*' \
      ! -name '*.sigstore' ! -name '*.sha256' ! -name '*.checksum'); \
     [ "$#" -eq 1 ] \
  && install -m 0755 "$1" /usr/local/bin/codex-code-mode-host \
  && rm -rf /tmp/codex-code-mode-host /tmp/codex-code-mode-host.tar.gz \
  && codex --version \
  && command -v codex-code-mode-host \
  && test -x /usr/local/bin/codex-code-mode-host \
  && codex-code-mode-host --help \
  && command -v node \
  && node --version

COPY run.sh /run.sh
COPY migrate-memory.sh /usr/local/bin/codex-habitat-migrate-memory
COPY session.sh /usr/local/bin/codex-habitat-session
COPY AGENTS.md.template /usr/local/share/codex-habitat/AGENTS.md.template
COPY prepare-terminal-client.mjs terminal-history-rail.js /usr/local/share/codex-habitat/
COPY --from=terminal-builder /tmp/ttyd-xterm6.html /usr/local/share/codex-habitat/ttyd-xterm6.html
COPY codex-habitat-ha /usr/local/bin/codex-habitat-ha
COPY codex-habitat-bluetooth.mjs codex-habitat-registry.mjs codex-habitat-dashboard.mjs codex-habitat-diagnostics.mjs /usr/local/bin/
COPY codex-habitat-mcp.mjs /usr/local/bin/
COPY tmux.conf /etc/codex-habitat-tmux.conf
RUN chmod 0755 /run.sh /usr/local/bin/codex-habitat-session /usr/local/bin/codex-habitat-ha \
  && mkdir -p /homeassistant /config/codex

WORKDIR /homeassistant

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD curl --fail --silent http://127.0.0.1:7681/ >/dev/null || exit 1

CMD [ "/run.sh" ]

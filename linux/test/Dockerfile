# The Linux side of Pastille on a Mac (or anywhere Docker runs): Ubuntu 24.04 as the CI's linux job,
# with what linux/test/run.sh needs, and GNOME Shell for its --shell mode. scripts/linux-check.sh
# builds and runs it.
FROM node:24-bookworm-slim AS node

FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 LC_ALL=C.UTF-8
RUN apt-get update && apt-get install -y --no-install-recommends \
        gjs libglib2.0-bin gir1.2-gtk-4.0 gir1.2-adw-1 gir1.2-secret-1 gir1.2-gdkpixbuf-2.0 gnome-shell gnome-keyring \
        dbus dbus-user-session desktop-file-utils \
        mesa-utils libgl1-mesa-dri rsync ca-certificates strace \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
# No systemd-logind in a container: without /run/systemd/seats, GNOME Shell uses its stand-in
# login manager instead of failing to reach logind.
RUN rm -rf /run/systemd/seats
RUN useradd -m tester
WORKDIR /home/tester

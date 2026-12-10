---
layout: page
title: Podman
permalink: /setup/podman
parent: Setup
nav_order: 5
---

# Running MMGIS with Podman

MMGIS's container image runs under Podman as it does under Docker. This guide runs it rootless, as a regular user, with [quadlets](https://docs.podman.io/en/latest/markdown/podman-systemd.unit.5.html): unit files that have systemd start and restart the containers. It uses the units in [`examples/podman-quadlet/`](https://github.com/NASA-AMMOS/MMGIS/tree/development/examples/podman-quadlet), which run MMGIS, PostGIS, TiTiler and STAC each in their own container.

This guide covers **rootless only**. For a rootful (system-wide) install, follow the steps in [`examples/podman-quadlet/README.md`](https://github.com/NASA-AMMOS/MMGIS/tree/development/examples/podman-quadlet/README.md) instead. The two are not interchangeable: removing `--user` from the commands below does not give you a rootful install. The steps here rewrite the unit paths to `%h/...`, which in a system unit means `/root`, and enable `UserNS=`, which a rootful install doesn't use. Don't copy units edited for rootless into `/etc/containers/systemd/`.

## Requirements

- A host that uses systemd.
- Podman 4.5 or newer with the netavark network backend, which lets the containers reach each other by name. RHEL 8 point releases ship different Podman versions, so check:

  ```bash
  podman --version
  ```

  {% raw %}
  ```bash
  podman info --format '{{.Host.NetworkBackend}}'
  ```
  {% endraw %}

- cgroup v2, ideally with the crun runtime. Quadlet runs rootless containers in the service's own cgroup, which systemd only lets a regular user do on cgroup v2. On cgroup v1 the units crash-loop. RHEL 9 uses cgroup v2 with crun by default. RHEL 8 uses cgroup v1 with runc by default; see [RHEL 8 and cgroup v1](#rhel-8-and-cgroup-v1). Check (you want `v2 crun`):

  {% raw %}
  ```bash
  podman info --format '{{.Host.CgroupsVersion}} {{.Host.OCIRuntime.Name}}'
  ```
  {% endraw %}

- Your user has subordinate ID ranges in `/etc/subuid` and `/etc/subgid` (usually 65536 IDs each). An admin adds them if they are missing.

## Before you start

- **Don't use `sudo` for any step.** Every command runs as the user who will own MMGIS. `sudo systemctl --user ...` talks to root's user manager, which isn't running, and fails with `Failed to connect to bus`. Other steps run with `sudo` put files in root's home or make them root-owned.
- **Log in as that user directly**, for example over SSH. If you switch to the account with `su` or `sudo -iu`, the shell has no user session, and `systemctl --user` fails with `Failed to connect to bus` even without `sudo`. See [Troubleshooting](#systemctl---user-fails-with-failed-to-connect-to-bus).
- The commands work in both bash and tcsh/csh.

## Install

1. Clone the repo and enter the example directory. Use the clone URL as written; a `github.com/.../tree/<branch>` address is a web page and can't be cloned.

   ```bash
   git clone https://github.com/NASA-AMMOS/MMGIS.git
   ```

   ```bash
   cd MMGIS/examples/podman-quadlet
   ```

   Until the Podman example is merged into `development`, it exists only on the `feature/podman-adjacent-servers` branch. Clone that branch instead:

   ```bash
   git clone -b feature/podman-adjacent-servers https://github.com/NASA-AMMOS/MMGIS.git
   ```

   To switch an existing clone, run `git checkout feature/podman-adjacent-servers` from inside the `MMGIS` directory. Run outside it, git fails with `not a git repository`.

1. Create the settings, data and unit directories.

   ```bash
   mkdir -p ~/mmgis/env ~/mmgis/Missions ~/mmgis/resources ~/.config/containers/systemd
   ```

1. Copy the env files, then edit them in `~/mmgis/env/`. Set `SECRET` in `mmgis.env`, and use the same database user and password in all three files. More settings from [ENVs](/MMGIS/setup/envs) can go in `mmgis.env`; write values without the quotes `sample.env` uses.

   ```bash
   install -m 600 env/*.env ~/mmgis/env/
   ```

   Choose the database user and password now. PostGIS creates them from `db.env` only the first time it initializes its data volume. Changing `db.env` later has no effect unless you delete the volume with `podman volume rm systemd-mmgis-db`, which **deletes the database**, and start again.

1. Copy the tile matrix sets TiTiler uses for planetary projections out of the MMGIS image. Rootless, `--user 0` is your own user on the host.

   ```bash
   podman run --rm --user 0 -v ~/mmgis/resources:/out:Z ghcr.io/nasa-ammos/mmgis:development cp -r /usr/src/app/adjacent-servers/resources/. /out/
   ```

1. Install the units.

   ```bash
   cp *.container *.network *.volume ~/.config/containers/systemd/
   ```

1. Point the units at your directories and have MMGIS write `Missions` as your user. `%h` is your home directory.

   ```bash
   sed -i -e 's#/etc/mmgis#%h/mmgis/env#' -e 's#/var/lib/mmgis#%h/mmgis#' -e 's/^# UserNS=/UserNS=/' ~/.config/containers/systemd/mmgis*.container
   ```

   Check that everything is owned by you, not root:

   ```bash
   ls -la ~/.config/containers/systemd/ ~/mmgis/env/
   ```

1. Generate the services and start MMGIS.

   ```bash
   systemctl --user daemon-reload
   ```

   ```bash
   systemctl --user start mmgis.service
   ```

   You don't write `mmgis.service` yourself. On `daemon-reload`, Podman's quadlet generator turns each `X.container` in `~/.config/containers/systemd/` into `X.service`. To see a generated unit, run `systemctl --user cat mmgis.service`.

   Starting `mmgis.service` starts the other three. MMGIS requires the database (`Requires=` and `After=mmgis-db.service`), so `mmgis.service` stays `inactive` while `mmgis-db` is failing. On first start, `mmgis.service` and `mmgis-stac.service` may restart a few times while the database comes up.

1. Let the services start at boot without you logging in.

   ```bash
   loginctl enable-linger $USER
   ```

1. Open `http://<host>:8888/configure` and create the first SuperAdmin account. The one-time setup code is in the log:

   ```bash
   journalctl --user -u mmgis.service | grep "setup code"
   ```

   If `journalctl` reports `insufficient permissions`, read it from the container instead:

   ```bash
   podman logs mmgis | grep "setup code"
   ```

## Check

```bash
systemctl --user list-units 'mmgis*' --all
```

```bash
curl -s http://localhost:8888/titiler/healthz
```

```bash
curl -s http://localhost:8888/stac/_mgmt/ping
```

## RHEL 8 and cgroup v1

RHEL 8 boots with cgroup v1 and uses runc. Quadlet runs every container with `--cgroups=split`, which needs the cgroup delegation that a regular user gets only on cgroup v2. The units then crash-loop: `systemctl --user start mmgis.service` reports `A dependency job for mmgis.service failed`, and `mmgis-db`, `mmgis-stac` and `mmgis-titiler` sit in `activating auto-restart`. A plain `podman run` still works, which makes this easy to mistake for a configuration problem.

### Fix: switch the host to cgroup v2 with crun

This needs an admin and a reboot.

```bash
sudo grubby --update-kernel=ALL --args="systemd.unified_cgroup_hierarchy=1"
```

```bash
sudo reboot
```

```bash
sudo dnf install crun
```

(or `sudo dnf module install container-tools`). RHEL 8's Podman configuration selects runc, so installing crun isn't enough. Set it as the runtime in `/etc/containers/containers.conf` for every user, or in `~/.config/containers/containers.conf` for yours:

```toml
[engine]
runtime = "crun"
```

Then {% raw %}`podman info --format '{{.Host.CgroupsVersion}} {{.Host.OCIRuntime.Name}}'`{% endraw %} prints `v2 crun`, and the units work unchanged. This is the combination RHEL 9 uses.

If the host can't be changed, a rootful install works on cgroup v1, because root can manage v1 cgroups. See [`examples/podman-quadlet/README.md`](https://github.com/NASA-AMMOS/MMGIS/tree/development/examples/podman-quadlet/README.md).

### Stopgap: run without the service cgroup

If the host can't move to cgroup v2 yet, override quadlet's `--cgroups=split` in your installed units. Quadlet adds `PodmanArgs` after its own flags, so this one takes effect. Run it **once**, because running it again adds the line twice:

```bash
sed -i '/^\[Container\]/a PodmanArgs=--cgroups=enabled' ~/.config/containers/systemd/mmgis*.container
```

```bash
systemctl --user daemon-reload
```

Know what this gives up:

- Rootless cgroup v1 has no memory, CPU or process limits. TiTiler's `MemoryMax=8G` does nothing, so a heavy TiTiler or Postgres workload can starve the host. `podman stats` shows nothing, and cleanup after a crash is less reliable.
- Podman 5 warns that cgroup v1 is deprecated.

Don't use `--cgroups=disabled`: runc doesn't support it. Don't add the override to the shipped units, and **remove it once the host is on cgroup v2**. On v2 it moves each container out of its service's cgroup, so systemd tracks only Podman's monitor process, and limits such as `MemoryMax` stop applying:

```bash
sed -i '/^PodmanArgs=--cgroups=enabled$/d' ~/.config/containers/systemd/mmgis*.container
```

```bash
systemctl --user daemon-reload
```

## Troubleshooting

### What the error means

- `Unit mmgis.service not found`: the units were never generated. Check that the `.container` files are in `~/.config/containers/systemd/` and run `systemctl --user daemon-reload`. If a unit is still missing, the generator prints why:

  ```bash
  /usr/libexec/podman/quadlet -dryrun -user
  ```

- `A dependency job for mmgis.service failed`: `mmgis.service` exists, but a unit it requires failed, usually `mmgis-db`. `systemctl --user list-units 'mmgis*' --all` shows which one.
- If several unrelated units crash-loop together, for example db, stac and titiler (titiler doesn't even have an env file), look for a cause on the host, such as [cgroup v1](#rhel-8-and-cgroup-v1), not in one unit's settings.

### `systemctl --user` fails with `Failed to connect to bus`

- With `sudo`: drop `sudo`. See [Before you start](#before-you-start).
- Without `sudo`: the shell has no user session, which is typical after `su` or `sudo -iu`. Log in as the user directly over SSH, or open a session with `sudo machinectl shell <user>@`. Setting `XDG_RUNTIME_DIR` can also work: `export XDG_RUNTIME_DIR=/run/user/$(id -u)` in bash, or ``setenv XDG_RUNTIME_DIR /run/user/`id -u` `` in tcsh. Running `loginctl enable-linger <user>` (as an admin if needed) also starts the user's service manager.

### Seeing the error when you can't read the journal

If you aren't in the `systemd-journal` group, `journalctl --user` and `journalctl -xe` may report `No journal files were opened due to insufficient permissions`. The units run containers with `--rm`, so a failed container also deletes itself, and `podman ps -a` and `podman logs` show nothing. Run the generated command yourself to see the error:

1. Stop the services, so their restart loop doesn't collide with your run:

   ```bash
   systemctl --user stop mmgis.service mmgis-db.service mmgis-stac.service mmgis-titiler.service
   ```

1. Print the unit and copy its `ExecStart=` command (`/usr/libexec/podman/quadlet -dryrun -user` prints it too):

   ```bash
   systemctl --user cat mmgis-db.service
   ```

1. Edit the command before running it, because a shell doesn't expand systemd specifiers: replace `%h` with your home directory, and remove `--cidfile=%t/%N.cid`. Also remove `-d` and `--sdnotify=conmon` so it runs in the foreground.
1. Run it. Podman's or the container's error prints to the terminal. Press Ctrl+C to stop it, then start the services again.

An admin can read your services' logs with `sudo journalctl _UID=<your uid> -n 100 --no-pager`, or add you to the `systemd-journal` group.

### Messages you can ignore

- `quadlet -dryrun -user` prints `Error occurred resolving path "/etc/containers/systemd/users": lstat ... no such file or directory`. That directory is optional; admins use it to provide units for users.
- On cgroup v1: `failed to move the rootless netns slirp4netns process to the systemd user.slice: Process org.freedesktop.systemd1 exited with status 1`. It isn't fatal, and container networking still works.

## Adjacent servers

The example sets [`ADJACENT_SERVERS_MODE=external`](/MMGIS/setup/envs): MMGIS starts no adjacent servers itself and proxies to the TiTiler and STAC containers by their network aliases (`titiler`, `stac-fastapi`). Only MMGIS publishes a port. Keep it that way, because TiTiler and STAC do no access checks of their own. See [Adjacent Servers](/MMGIS/setup/adjacent-servers) for the modes.

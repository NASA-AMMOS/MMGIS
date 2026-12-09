# MMGIS with Podman quadlets

Example [quadlet](https://docs.podman.io/en/latest/markdown/podman-systemd.unit.5.html) units that run MMGIS under systemd with Podman, with PostGIS, TiTiler and STAC each in their own container. tipg, titiler-pgstac and Veloserver are left out.

| Unit | Image | Reached as |
| --- | --- | --- |
| `mmgis.container` | `ghcr.io/nasa-ammos/mmgis` | host port `8888` |
| `mmgis-db.container` | `postgis/postgis` | `db:5432` |
| `mmgis-titiler.container` | `developmentseed/titiler` | `titiler:8883`, through MMGIS at `/titiler` |
| `mmgis-stac.container` | `stac-utils/stac-fastapi-pgstac` | `stac-fastapi:8881`, through MMGIS at `/stac` |
| `mmgis.network`, `mmgis-db.volume` | | |

MMGIS runs with `ADJACENT_SERVERS_MODE=external`: it starts no adjacent servers itself and proxies to the TiTiler and STAC containers by name. Only MMGIS publishes a port; keep it that way, because TiTiler and STAC do no access checks of their own.

Requires Podman 4.5 or newer with the netavark network backend (`podman info --format '{{.Host.NetworkBackend}}'`), which provides name resolution between containers. Rootless also requires cgroup v2 (`podman info --format '{{.Host.CgroupsVersion}}'`); RHEL 8 defaults to cgroup v1, see the [Podman guide](../../docs/pages/Setup/Podman/Podman.md#rhel-8-and-cgroup-v1).

The steps below are for a rootful (system-wide) install. For rootless, follow the [Podman guide](../../docs/pages/Setup/Podman/Podman.md) ([on the docs site](https://nasa-ammos.github.io/MMGIS/setup/podman)). The two use different unit paths, so don't put units edited for rootless in `/etc/containers/systemd/`, or rootful units in `~/.config/containers/systemd/`.

## Install (rootful)

Run from this directory.

1. Create the settings and data directories. MMGIS runs as uid/gid `10001` and must be able to write `Missions`.

   ```bash
   sudo mkdir -p /etc/mmgis /var/lib/mmgis/Missions /var/lib/mmgis/resources
   ```

   ```bash
   sudo chown -R 10001:10001 /var/lib/mmgis/Missions
   ```

2. Copy the env files and fill them in. Set `SECRET`, and use the same database user and password in all three files.

   ```bash
   sudo install -m 600 env/*.env /etc/mmgis/
   ```

3. Copy the tile matrix sets TiTiler uses for planetary projections out of the MMGIS image.

   ```bash
   sudo podman run --rm --user 0 -v /var/lib/mmgis/resources:/out:Z ghcr.io/nasa-ammos/mmgis:development cp -r /usr/src/app/adjacent-servers/resources/. /out/
   ```

4. Install the units and start MMGIS. Starting `mmgis.service` starts the other three.

   ```bash
   sudo cp *.container *.network *.volume /etc/containers/systemd/
   ```

   ```bash
   sudo systemctl daemon-reload
   ```

   ```bash
   sudo systemctl start mmgis.service
   ```

5. Open `http://<host>:8888/configure` and create the first SuperAdmin account. The one-time setup code is in the log:

   ```bash
   sudo journalctl -u mmgis.service | grep "setup code"
   ```

You don't write the `.service` files: on `daemon-reload`, Podman's quadlet generator turns each `X.container` into `X.service` (see it with `systemctl cat mmgis.service`). Generated units have no `systemctl enable`; the `[Install]` section in each file starts them at boot.

PostGIS creates the database user and password from `db.env` only when it first initializes the `systemd-mmgis-db` volume. Changing `db.env` afterwards has no effect unless that volume is removed, which deletes the database.

On first start, `mmgis.service` and `mmgis-stac.service` may restart a few times while the database comes up and MMGIS creates the `mmgis-stac` database. MMGIS requires the database (`Requires=`/`After=mmgis-db.service`), so `mmgis.service` stays `inactive` while `mmgis-db` is failing; `systemctl list-units 'mmgis*' --all` shows which unit is.

## Check

```bash
curl -s http://localhost:8888/titiler/healthz
```

```bash
curl -s http://localhost:8888/stac/_mgmt/ping
```

The MMGIS log states the mode it runs in (`Adjacent servers mode: external (from ADJACENT_SERVERS_MODE).`).

If a unit does not appear after `daemon-reload`, the generator prints why:

```bash
/usr/libexec/podman/quadlet -dryrun
```

The [Podman guide's troubleshooting](../../docs/pages/Setup/Podman/Podman.md#troubleshooting) also applies here, without `--user`: for example, running a unit's generated `ExecStart=` command by hand to see why it fails.

## Rootless

The [Podman guide](../../docs/pages/Setup/Podman/Podman.md) has the rootless install as commands, with requirements and troubleshooting; follow it rather than adapting the rootful steps above. How it differs from the rootful install:

- Put the units in `~/.config/containers/systemd/` and use `systemctl --user` (and `journalctl --user`).
- Replace `/etc/mmgis` and `/var/lib/mmgis` in the units with directories you own. `%h` is your home directory, for example `EnvironmentFile=%h/mmgis/env/mmgis.env` and `Volume=%h/mmgis/Missions:/usr/src/app/Missions:z`.
- Uncomment `UserNS=keep-id:uid=10001,gid=10001` in `mmgis.container` so MMGIS writes `Missions` as your user. Skip the `chown` step and drop `sudo` elsewhere. Keep `--user 0` when copying the tile matrix sets: rootless, it is your own user on the host.
- Run `loginctl enable-linger $USER` so the services start at boot without a login.
- Use a host with cgroup v2, preferably with crun. On cgroup v1 (RHEL 8's default) the units crash-loop; the guide explains how to switch the host and a stopgap if it can't be switched. Don't add that stopgap to the units in this directory.
- Run every command as that user, never with `sudo`: `sudo systemctl --user` fails with `Failed to connect to bus`.

## Changing it

- Pin `Image=` in `mmgis.container` to a release tag rather than `development` for production.
- More MMGIS settings go in `mmgis.env`; see [ENVs](https://nasa-ammos.github.io/MMGIS/setup/envs). Podman env files are literal, so write values without the quotes `sample.env` uses.
- To add tipg or titiler-pgstac, copy `mmgis-stac.container`, take the image, environment and command from `docker-compose.sample.yml`, give it the network alias MMGIS expects (`tipg`, `titiler-pgstac`), and set the matching `WITH_*=true`.

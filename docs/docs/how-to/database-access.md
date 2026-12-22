---
sidebar_position: 13
title: Database Access
---

# Database Access

You shouldn't need to touch the database to use Sproot, but sometimes it's handy to poke around in your data. The `docker-compose.yaml` file includes [pgAdmin](https://www.pgadmin.org/), a web page for browsing and querying the database.

## pgAdmin

pgAdmin doesn't start with the rest of Sproot. To start it, run this in the same directory as the `docker-compose.yaml` file:

```
docker compose up -d pgadmin
```

It can take a minute to start. You can then open it from any computer on your network at `http://<device-address>:3001`. Log in with:

- Email: `admin@local.host`
- Password: the `x-pgadmin-password` value from your `docker-compose.yaml` file

The Sproot database is already set up under `Servers`. When you open it, pgAdmin asks for the database's password too, which is the `x-database-password` value.

- Anyone who can log in to pgAdmin can read, change or delete all of your data, so set `x-pgadmin-password` to something of your own before you start it.
- `x-pgadmin-password` is only used the first time pgAdmin starts. To change the password after that, use pgAdmin's own user menu.
- pgAdmin doesn't encrypt its connection, so someone able to capture your network's traffic could read the password. To avoid that, use an [SSH tunnel](#other-database-tools) for port `3001` instead of opening it directly.

When you're done, stop it and remove its container. Your pgAdmin settings are kept.

```
docker compose rm -sf pgadmin
```

## Other database tools

The database itself only accepts connections from the device it runs on. To use a tool on another computer, like `psql` or DBeaver, connect through an SSH tunnel. This makes a port on your Sproot device available on the computer you're sitting at, for as long as the SSH connection is open. You'll need to be able to log in to the device with SSH.

Run this on your computer, using your own username and your device's address:

```
ssh -L 5432:127.0.0.1:5432 <user>@<device-address>
```

Leave it running, and connect to:

- Host: `127.0.0.1`
- Port: `5432`
- User: `postgres`
- Password: the `x-database-password` value from your `docker-compose.yaml` file
- Database: `sproot`

If your computer already uses port `5432`, change the first number, like `-L 15432:127.0.0.1:5432`, and connect to that port instead.

## Updating from an older version

Older versions of the `docker-compose.yaml` file started pgAdmin along with Sproot, and let anyone on your network use it without logging in. After you switch to the new file, run `docker compose up -d` to apply it, and then remove the old pgAdmin, which otherwise keeps running:

```
docker compose rm -sf pgadmin
```

The next time you start it, pgAdmin asks you to log in and starts with fresh settings.

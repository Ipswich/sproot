---
sidebar_position: 2
title: Setup
---

# Setup

## Configuration

Once you've grabbed the docker compose file, you should update some of the values in it. There are some comments at the top of the file saying as much. Take a look at these variables at the top, and update the strings at the end to something different.

- `x-database-password: &db_password "root"`
- `x-pgadmin-password: &pgadmin_password "root"`
- `x-encryption-key: &encryption_key "CHANGE ME"`
- `x-interservice-authentication-key: &interservice_authentication_key "CHANGE ME"`
- `x-default-user-name: &default_user_name "dev-test"`
- `x-default-user-email: &default_user_email "dev-test@example.com"`
- `x-default-user-password: &default_user_password "password"`

### Authentication

Out of the box, anyone who can reach Sproot on your network can use it. To make people log in instead, change `AUTHENTICATION_ENABLED` to `"true"` in the compose file. See [Users and login](/how-to/users) for the details.

### Notifications

The compose file also runs [Apprise](https://github.com/caronc/apprise), which Sproot uses to send notifications to your phone, a chat, email or SMS. It works without any changes. To use an Apprise you already run on another machine instead, see [Running Apprise on another machine](/how-to/notifications#running-apprise-on-another-machine).

## Running

### Production

Run `docker compose up -d` in the same directory as the `docker-compose.yaml` file. This'll pull images and run Sproot in the background.

### Development

Run `docker compose -f docker-compose.yaml.development up -d` from the root of the project. You'll need to manually start the backend server by connecting to the running container. This can be done by executing `docker exec -it sproot-server-1 /bin/bash` to connect, and then navigating to `/sproot/server` and running `npm run start`. This should start the backend service on `localhost:3000`.

Conversely, it's probably easiest to modify the client by just editing the project files locally (not in a container). You can easily view your changes by running `npm run start:dev` from the `./client` directory. The dev server forwards API calls to `localhost:3000` by default. To use an already existing instance instead, create `.env.development.local` and set `API_PROXY_TARGET` to the address you open it at (e.g. `http://192.168.1.1`). It is git-ignored, so your edit won't dirty the working tree, and it takes precedence over `.env.development` - `.env.local` would not.

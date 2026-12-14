# Guardly

Run the parent dashboard, API, and Expo development server together from the repository root with Docker Compose.

## Run Guardly

1. Keep your existing `apps/api/.env`. The API container reads it at runtime for Supabase and JWT configuration. See the [API setup guide](apps/api/README.md) for required values.
2. Run:

   ```sh
   docker compose up --build -d
   docker compose ps
   ```

3. Open the parent dashboard at `http://localhost:3000`. See the [dashboard demo guide](apps/dashboard/README.md).
4. In Requestly, use `http://localhost:8001` as the API base URL. Send `GET /health` to check the API and `GET /ready` to check that the container can reach Supabase. Follow the [Requestly walkthrough](apps/api/TESTING.md) for authenticated requests.

The API uses port 8000 inside its container and port 8001 on the host. If a local Guardly process already uses 8001, stop it or run `GUARDLY_API_PORT=8002 docker compose up --build -d` and use port 8002 in Requestly.

## Open the Expo app on a phone

The mobile container serves the JavaScript bundle through Metro on localhost by default. The native app runs on a phone or emulator. The current mobile project is an Expo starter, and the dashboard directory is empty.

For a phone on the same Wi-Fi network, use the Docker host's LAN IPv4 address. Replace the sample address below with yours:

```sh
GUARDLY_MOBILE_HOST=192.168.1.50 GUARDLY_METRO_BIND=192.168.1.50 docker compose up -d mobile
docker compose logs -f mobile
```

Open the `exp://192.168.1.50:8081` link in a compatible Expo Go app, or scan the QR code if the logs display one. If the phone cannot connect, check whether the host firewall allows TCP port 8081 from your local network. Host port 8081 can be changed with `GUARDLY_METRO_PORT`. [Expo development connection guide](https://docs.expo.dev/get-started/start-developing/)

The API binds to host loopback by default. If a future mobile flow needs to call it from a phone, set `GUARDLY_API_BIND` to the same host LAN address and point the mobile client at that address and the host API port.

## Manage the containers

```sh
docker compose logs -f dashboard api mobile
docker compose up --build -d
docker compose down
```

The image contains a copy of the source. Rebuild it after changing the code. A container shutdown leaves Supabase data intact. Migrations run separately from startup. To review migration status from the API image, run `docker compose run --rm --no-deps api bun x --no-install prisma migrate status --config prisma7.config.ts`.

The Docker build excludes `.env` files. Compose injects the API environment at runtime. If you use a persistent policy signing key, keep it in the API environment so device policy signatures remain valid across container restarts.

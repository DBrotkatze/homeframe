# A domain name and HTTPS

HTTPS encrypts the connection between a phone and Homeframe. A domain name (for example `home.example.com`) is what the certificate is issued for.

## What it adds

- Phones can use the microphone for the intercom; browsers allow it only over HTTPS.
- Safe sign-in away from home, and Homeframe's offline start-up on phones.

## Do you need it?

For remote access, yes. At home, it is optional.

## What to set up, and where

- **With a tunnel or Tailscale**, HTTPS comes with it (Tailscale: turn on HTTPS certificates in its admin).
- **With your own domain**: point it at your home (your router forwards ports 80 and 443 to the server), then set `HOMEFRAME_HOSTNAME` to the domain and `HOMEFRAME_TLS` to your email in `.env`, and run the included Caddy (`docker compose --profile tls up -d`). Caddy gets a free certificate from [Let's Encrypt](https://letsencrypt.org/getting-started/) and renews it.
- **At home only, no domain**: set just `HOMEFRAME_HOSTNAME` and run the same command. Caddy makes its own certificate; copy its root (`docker compose cp reverse-proxy:/data/caddy/pki/authorities/local/root.crt .`) and install it once on each screen and phone, or they show a warning.

## Common problems

- **Certificate errors**: port 80 is not reachable from the internet, so Let's Encrypt cannot check the domain.

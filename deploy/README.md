# TrainiApp on a Raspberry Pi

Run the production server on a trusted, single-user Pi. The laptop runs Bluetooth and stores rides and calibration. The Pi serves the app and handles connected services. Riding needs no internet, but keep the SSH tunnel and local network available for page loads and reconnects. There is no service worker.

## Install on the Pi

Use Raspberry Pi OS with systemd, Git, curl, sudo, Node.js 22.12 or newer and npm. Activate the desired Node version first if using nvm. Use a checkout owned by your normal account with no spaces in the path. Stop any previous server listening on port 5173.

```sh
cd ~/traini
git pull --ff-only
node --version
cp -n .env.example .env
chmod 600 .env
nano .env
./deploy/install.sh
```

Change the path if you cloned elsewhere. The copy preserves an existing root `.env`. Git does not transfer secrets. Fill in the credentials on the Pi for the services you use. For Suunto keep `SUUNTO_REDIRECT_URI=http://localhost:5173/api/traini/suunto/callback`. For Strava use the callback domain `localhost`. See [connected services](../README.md#connected-services-and-activity-uploads). A blank configuration still supports local rides.

Run the installer **without sudo**. It runs `npm ci --include=dev`, builds and checks the site, then uses sudo to install and enable `traini.service`. Node runs as your normal account with an absolute executable path. The installer checks the running service and `/health`. It leaves Python, cron, tokens and the sync database alone. Re-run it if the checkout moves or the Node path changes.

## Connect from your laptop

Stop any local dev or preview server using 5173. Replace the SSH destination with your Pi login and hostname or IP address.

```sh
ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:5173:127.0.0.1:5173 serchu@raspberrypi.local
```

Keep the terminal open. Visit [http://localhost:5173](http://localhost:5173) in the same Chrome or Edge profile you used before. Using this exact origin keeps browser history and calibration available. The Bluetooth adapter belongs to the laptop. The Pi only listens on IPv4 loopback. Do not expose this single-user API through a public proxy.

When moving from another machine, reconnect Strava and Suunto because server sessions stay on the original machine. Review pending uploads before reconnecting. Remembered sessions on the Pi survive restarts with the same account, credentials and browser cookies. Intervals.icu upload authorization remains per tab.

## Optional automatic tunnel on a Linux laptop

Add a host alias to `~/.ssh/config` on the laptop. Edit the host and user for your Pi.

```sshconfig
Host traini-pi
    HostName raspberrypi.local
    User serchu
```

Verify the Pi host key and configure SSH key authentication. Close any manual tunnel. From the laptop checkout run the following commands. The second command must succeed without a password prompt.

```sh
ssh traini-pi true
ssh -o BatchMode=yes traini-pi true
install -Dm644 deploy/traini-tunnel.service ~/.config/systemd/user/traini-tunnel.service
systemctl --user daemon-reload
systemctl --user enable --now traini-tunnel.service
curl -fsS http://localhost:5173/health
```

The tunnel starts on login and retries if the Pi or network goes away. Check `journalctl --user -u traini-tunnel -n 40` for SSH errors. To free the laptop port for development, run `systemctl --user stop traini-tunnel`. Use `systemctl --user start traini-tunnel` to reconnect.

## Updates and troubleshooting on the Pi

Update between rides and after uploads finish. The update script fast-forwards the current branch and reruns the installer. It needs registry access or a populated npm cache.

```sh
cd ~/traini
./deploy/update.sh
```

After editing only credentials, use `sudo systemctl restart traini`. For diagnostics run the following on the Pi.

```sh
systemctl status traini
curl -fsS http://127.0.0.1:5173/health
sudo journalctl -u traini -n 40 --no-pager
```

Expect `{"status":"ok"}`. This checks the running HTTP server and loaded build. It does not test Bluetooth or provider access. If the Pi responds but the laptop fails, check SSH and local port conflicts. If the service repeatedly fails, inspect the journal, correct the cause, then use `sudo systemctl reset-failed traini` and `sudo systemctl restart traini`.

To stop automatic startup, run `sudo systemctl disable --now traini` on the Pi and `systemctl --user disable --now traini-tunnel` on the laptop if installed. You can also run the built server in the foreground with `npm start` while the system service is stopped.

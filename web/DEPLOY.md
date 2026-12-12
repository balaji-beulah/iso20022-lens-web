# Deploying the ISO 20022 Lens website on EC2

The website is a set of static files. There is no server code, database or API: everything runs in the visitor's browser. Any web server can host it.

You get two folders from `npm run build:web`:

| Folder | What it is | Where it goes |
|---|---|---|
| `dist-web/` | The site: `index.html`, `app.js`, `app.css`, `flow-player.js`, `favicon.svg`, `robots.txt` | The web server's root folder |
| `dist-web-deploy/` | This guide, `nginx.conf`, `apache.conf`, `Dockerfile`, `nginx.container.conf`, `headers.json` | Server configuration only. Do not put it in the web root. |

## Option 1: nginx on the instance (recommended)

These steps are for Amazon Linux 2023. On Ubuntu, use `apt` instead of `dnf`, and the config folder is the same.

1. **Security group:** allow inbound TCP 80 (and 443 if you add HTTPS) from the visitors you want. Keep SSH (22) limited to your own IP.

2. **Install nginx** on the instance:

   ```sh
   sudo dnf install -y nginx
   sudo systemctl enable --now nginx
   ```

3. **Copy the files** from your computer (replace the key, user and host):

   ```sh
   scp -i my-key.pem -r dist-web dist-web-deploy ec2-user@EC2_HOST:/tmp/
   ```

4. **Put them in place** on the instance:

   ```sh
   sudo mkdir -p /var/www/iso20022-lens
   sudo cp -r /tmp/dist-web/. /var/www/iso20022-lens/
   sudo cp /tmp/dist-web-deploy/nginx.conf /etc/nginx/conf.d/iso20022-lens.conf
   sudo chown -R root:root /var/www/iso20022-lens
   sudo chmod -R a+rX /var/www/iso20022-lens
   ```

   Amazon Linux's default `nginx.conf` also has a `server` block for port 80. If nginx says the port is taken, or you still see the nginx welcome page, remove that default block or the default site: on Ubuntu, `sudo rm /etc/nginx/sites-enabled/default`.

   If SELinux is enforcing (`getenforce` prints `Enforcing`), let nginx read the folder:

   ```sh
   sudo chcon -R -t httpd_sys_content_t /var/www/iso20022-lens
   ```

5. **Set your domain** (optional): edit `server_name _;` in `/etc/nginx/conf.d/iso20022-lens.conf` to your domain.

6. **Check and reload:**

   ```sh
   sudo nginx -t && sudo systemctl reload nginx
   ```

7. **Test** from your computer: open `http://EC2_HOST/`. Check the headers too:

   ```sh
   curl -sI http://EC2_HOST/ | grep -i -E "content-security-policy|x-content-type-options"
   ```

### HTTPS

The site works over plain HTTP. HTTPS is recommended; without it, the browser's clipboard API is not available, and the site falls back to an older copy method.

- **With a domain on the instance:** install certbot and run `sudo certbot --nginx -d your.domain`. It adds the certificate to the nginx config and renews it.
- **With AWS in front:** put an Application Load Balancer or CloudFront in front of the instance, attach an ACM certificate there, and keep nginx on port 80 behind it.

If you add HTTPS, you can also add this line to the nginx `server` block (and to each `location` block that has `add_header` lines):
`add_header Strict-Transport-Security "max-age=31536000" always;`
Add it only once HTTPS works, because browsers remember it.

## Updating to a new version

Build again, copy `dist-web` again, and replace the files:

```sh
sudo rm -rf /var/www/iso20022-lens/*
sudo cp -r /tmp/dist-web/. /var/www/iso20022-lens/
```

No restart is needed. `index.html` is never cached, and the scripts and styles have the version in their URL, so visitors get the new version on their next visit.

## Option 2: Docker

Docker must be installed on the instance. Make a build folder:

```
build/
  Dockerfile               (from dist-web-deploy)
  nginx.container.conf     (from dist-web-deploy)
  site/                    (the contents of dist-web)
```

Then, from `build/`:

```sh
docker build -t iso20022-lens .
docker run -d -p 80:8080 --restart unless-stopped --name iso20022-lens iso20022-lens
```

The container runs nginx as a non-root user on port 8080, with the same headers as Option 1.

## Option 3: Apache

Copy `dist-web` into the site's document root. Then add `apache.conf` to the site's `<VirtualHost>`, or save it as `.htaccess` in the document root. Enable the modules it needs with `sudo a2enmod headers deflate`.

## Serving under a path

The site uses relative paths, so it also works at `https://example.com/iso20022/`. With nginx, use `location /iso20022/ { alias /var/www/iso20022-lens/; }` in place of `root`, and keep the `add_header` lines.

## Privacy and security notes

- The site makes no requests to other servers and collects no data. Nothing a visitor types or pastes leaves their browser.
- The only thing it stores is the visitor's light or dark theme choice, in the browser's local storage.
- The Content-Security-Policy in the configs allows scripts and styles only from the site itself. Keep it when you change the config.
- The official ISO 20022 XSD schemas are not part of the site.

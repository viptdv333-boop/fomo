"""Preview/apply lossless JSON compression at the two FOMO reverse proxies."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import re
import shutil
import subprocess


def updated(text):
    root = r'(location / \{\s*proxy_pass http://127\.0\.0\.1:(?:3000|3120);)'
    if 'proxy_set_header Accept-Encoding identity;' not in text:
        text, n = re.subn(root, r'\1\n        proxy_set_header Accept-Encoding identity;', text)
        if n != 1:
            raise ValueError('Expected exactly one FOMO application proxy')
    if not re.search(r'^\s*gzip on;', text, re.M):
        text, n = re.subn(r'(client_max_body_size [^;]+;)', r'\1\n\n    gzip on;\n    gzip_vary on;\n    gzip_comp_level 5;\n    gzip_min_length 1024;\n    gzip_proxied any;\n    gzip_types text/plain text/css text/xml application/json application/javascript application/xml image/svg+xml;', text, count=1)
        if n != 1:
            raise ValueError('Expected a FOMO server block')
    return text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    files = [Path('/etc/nginx/sites-enabled') / name for name in ('fomo.spot', 'terminal.fomo.spot')]
    changes = [(p.resolve(), p.read_text(), updated(p.read_text())) for p in files]
    changes = [(p, old, new) for p, old, new in changes if old != new]
    if not args.apply:
        print('Changes required:', ', '.join(p.name for p, _, _ in changes) or 'none')
        return
    if not changes:
        print('Compression proxy settings already applied')
        return
    backup = Path('/var/backups') / ('fomo-json-proxy-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
    backup.mkdir(mode=0o700)
    for p, _, _ in changes:
        shutil.copy2(p, backup / p.name)
    try:
        for p, _, new in changes:
            p.write_text(new)
        subprocess.run(['nginx', '-t'], check=True)
        subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
    except BaseException:
        for p, _, _ in changes:
            shutil.copy2(backup / p.name, p)
        subprocess.run(['nginx', '-t'], check=True)
        subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
        raise
    print('Applied proxy compression; backup:', backup)


if __name__ == '__main__':
    main()

"""Avoid inheriting a dead local desktop proxy into the dedicated collector process."""
import socket
from urllib.parse import urlparse


def local_proxy_reachable(host, port):
    try:
        with socket.create_connection((host, port), timeout=0.5):
            return True
    except OSError:
        return False


def remove_dead_local_proxies(environment, reachable=local_proxy_reachable):
    removed = []
    for key in list(environment):
        if key.upper() not in ('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'):
            continue
        try:
            url = urlparse(environment[key])
            if url.hostname not in ('127.0.0.1', 'localhost', '::1'):
                continue
            if reachable(url.hostname, url.port or (443 if url.scheme == 'https' else 80)):
                continue
            del environment[key]
            removed.append(key)
        except (ValueError, TypeError):
            continue
    return removed

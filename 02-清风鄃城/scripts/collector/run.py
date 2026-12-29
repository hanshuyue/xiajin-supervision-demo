"""Run an independently installed MediaCrawler with a dedicated browser profile.

No upstream source is bundled here. MediaCrawler retains its own license.
"""
import os
import runpy
import sys
import asyncio
from manual_login import emit, error_code, install_login_adapters, login_only
from network_config import remove_dead_local_proxies

if remove_dead_local_proxies(os.environ):
    emit('network_proxy_unavailable')

root = os.getcwd()
sys.path.insert(0, root)
import config  # noqa: E402

def _configured_sleep(default=5.0):
    raw = os.environ.get('OPINION_SLEEP_SECONDS')
    if not raw:
        return default
    try:
        return max(1.0, min(60.0, float(raw)))
    except ValueError:
        return default


# Do not connect to the operator's everyday browser or reuse its cookies.
config.ENABLE_CDP_MODE = False
config.CDP_CONNECT_EXISTING = False
config.USER_DATA_DIR = os.path.join(os.environ['OPINION_PROFILE_DIR'], '%s')
config.SAVE_LOGIN_STATE = True
config.ENABLE_GET_WORDCLOUD = False
config.CRAWLER_MAX_SLEEP_SEC = _configured_sleep()
config.DISABLE_SSL_VERIFY = False
config.AUTO_CLOSE_BROWSER = True
# Avoid waiting for all third-party resources on login pages before showing them.
from playwright.async_api import Page
original_goto = Page.goto
async def goto_dom_ready(page, url, **kwargs):
    kwargs.setdefault('wait_until', 'domcontentloaded')
    kwargs.setdefault('timeout', 60000)
    return await original_goto(page, url, **kwargs)
Page.goto = goto_dom_ready
sys.argv[0] = os.path.join(root, 'main.py')
try:
    if os.environ.get('OPINION_JOB_KIND') == 'login':
        asyncio.run(login_only())
    else:
        install_login_adapters()
        from platform_adapters import install_platform_adapters
        install_platform_adapters()
        runpy.run_path(sys.argv[0], run_name='__main__')
except Exception as exc:
    emit('error', code=error_code(exc))
    raise

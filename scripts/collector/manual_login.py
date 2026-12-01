"""Interactive login adapter. All credentials and challenges are handled by the operator."""
import asyncio
import json
import os
import time
from pathlib import Path

EVENT_PREFIX = 'OPINION_EVENT '
LOGIN_URLS = {
    'dy': 'https://www.douyin.com/',
    'wb': 'https://passport.weibo.com/sso/signin?entry=miniblog&source=miniblog',
    'tieba': 'https://tieba.baidu.com/',
    'xhs': 'https://www.xiaohongshu.com/explore',
}


def emit(kind, **fields):
    print(EVENT_PREFIX + json.dumps({'kind': kind, **fields}, ensure_ascii=False), flush=True)


def session_cookie_present(platform, cookies, now=None):
    """Only inspect names/domains locally; never transmit cookie values to the console."""
    domains = {'dy': 'douyin.com', 'wb': ('weibo.com', 'weibo.cn'), 'tieba': 'baidu.com', 'xhs': 'xiaohongshu.com'}
    expected = domains[platform]
    expected = (expected,) if isinstance(expected, str) else expected
    now = time.time() if now is None else now
    allowed = [c for c in cookies if (c.get('expires', -1) <= 0 or c['expires'] > now) and any(c.get('domain', '').lstrip('.') == d or c.get('domain', '').lstrip('.').endswith('.' + d) for d in expected)]
    names = {c.get('name') for c in allowed if c.get('value')}
    if platform == 'dy':
        return bool(names & {'sessionid', 'sessionid_ss', 'sid_guard'}) or any(c.get('name') == 'LOGIN_STATUS' and c.get('value') == '1' for c in allowed)
    if platform == 'wb':
        return 'SUB' in names
    if platform == 'xhs':
        return 'web_session' in names
    return bool(names & {'BDUSS', 'STOKEN', 'PTOKEN'})


async def xhs_api_session(context, page):
    """Use the installed collector's own session endpoint and signing implementation."""
    from media_platform.xhs.core import XiaoHongShuCrawler
    crawler = XiaoHongShuCrawler()
    crawler.browser_context = context
    crawler.context_page = page
    client = await crawler.create_xhs_client(None)
    response = await asyncio.wait_for(client.query_self(), timeout=20)
    if not isinstance(response, dict) or not isinstance(response.get('data', {}).get('result'), dict):
        raise RuntimeError('OPINION_SESSION_RESPONSE_CHANGED')
    return bool(isinstance(response, dict) and response.get('data', {}).get('result', {}).get('success') is True)


async def verify_session(context, platform, xhs_probe=None):
    if not session_cookie_present(platform, await context.cookies()):
        emit('login_diagnostic', code='session_cookie_missing')
        return False
    if platform == 'xhs':
        # web_session can exist for guests. Do not accept it alone or require a single DOM match.
        from urllib.parse import urlparse
        candidates = []
        for page in context.pages:
            try:
                if urlparse(page.url).hostname not in ('www.xiaohongshu.com', 'xiaohongshu.com'):
                    continue
                candidates.append(page)
                entry = page.locator('a[href*="/user/profile/"]').get_by_text('我', exact=True)
                for index in range(await entry.count()):
                    candidate = entry.nth(index) if hasattr(entry, 'nth') else entry
                    if await candidate.is_visible():
                        return True
            except Exception:
                continue
        if not candidates:
            emit('login_diagnostic', code='page_not_ready')
            return False
        try:
            probe = xhs_probe or xhs_api_session
            if await probe(context, candidates[-1]):
                return True
            emit('login_diagnostic', code='site_not_authenticated')
        except Exception as exc:
            emit('login_diagnostic', code='session_query_failed', reason=error_code(exc))
        return False
    if platform == 'wb':
        # Validate the mobile session used by MediaCrawler, not just the passport login domain.
        try:
            response = await context.request.get('https://m.weibo.cn/api/config', timeout=15000)
            data = await response.json()
            ok = response.ok and data.get('login') is True
            if not ok:
                emit('login_diagnostic', code='site_not_authenticated')
            return ok
        except Exception:
            emit('login_diagnostic', code='session_query_failed')
            return False
    # Other platforms: local unexpired session signal; final access is checked during collection.
    return True


async def select_preferred_method(page, method):
    # Only switch an explicitly labelled login tab. Never fill credentials or submit a form.
    labels = ('扫码登录', '二维码登录') if method == 'qrcode' else ('短信登录', '验证码登录', '账号登录', '账号密码登录')
    for label in labels:
        try:
            tab = page.get_by_text(label, exact=True)
            if await tab.count() == 1 and await tab.is_visible():
                await tab.click(timeout=1500)
                return True
        except Exception:
            continue
    return False


def read_login_settings():
    value = json.loads(os.environ.get('OPINION_LOGIN_SETTINGS', '{}'))
    method = value.get('method', 'qrcode')
    timeout = value.get('timeoutSeconds', 600)
    reuse = value.get('reuseSession', True)
    if method not in ('qrcode', 'manual') or timeout not in (300, 600, 900) or not isinstance(reuse, bool):
        raise ValueError('Invalid platform login settings')
    return method, timeout, reuse


async def interactive_login(login, platform, command_path, timeout=600, sleep=asyncio.sleep, clock=time.monotonic, reuse=False, method='qrcode'):
    """Wait for an explicit UI confirmation, keeping the same browser alive on failed checks."""
    page = login.context_page
    context = login.browser_context
    command_file = Path(command_path)
    await page.bring_to_front()
    try:
        await page.goto(LOGIN_URLS[platform], wait_until='domcontentloaded', timeout=60000)
    except Exception as exc:
        # A load timeout may leave a perfectly usable login page. Let the operator inspect it.
        if type(exc).__name__ != 'TimeoutError':
            raise
        emit('navigation_slow')
    # Validate restored sessions only after the platform document is loaded (not about:blank).
    if reuse and await verify_session(context, platform):
        emit('login_confirmed', platform=platform, reused=True)
        return
    selected = await select_preferred_method(page, method)
    emit('waiting_login', platform=platform, method=method, timeoutSeconds=timeout, methodSelected=selected)
    started = clock()
    while clock() - started < timeout:
        if page.is_closed():
            emit('error', code='browser_closed')
            raise RuntimeError('OPINION_BROWSER_CLOSED')
        if command_file.exists():
            try:
                command = json.loads(command_file.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                await sleep(0.2)
                continue
            command_file.unlink(missing_ok=True)
            if command.get('action') == 'reopen_login':
                await page.bring_to_front()
                try:
                    await page.goto(LOGIN_URLS[platform], wait_until='domcontentloaded', timeout=60000)
                except Exception as exc:
                    if type(exc).__name__ != 'TimeoutError':
                        raise
                    emit('navigation_slow')
                selected = await select_preferred_method(page, method)
                emit('waiting_login', platform=platform, method=method, timeoutSeconds=timeout, methodSelected=selected)
            elif command.get('action') == 'confirm_login':
                if platform == 'wb' and session_cookie_present(platform, await context.cookies()):
                    # Let the official browser flow synchronize the passport session to m.weibo.cn.
                    try:
                        await page.goto('https://m.weibo.cn/', wait_until='domcontentloaded', timeout=60000)
                    except Exception as exc:
                        if type(exc).__name__ != 'TimeoutError':
                            raise
                if await verify_session(context, platform):
                    emit('login_confirmed', platform=platform)
                    return
                event = 'login_verification_failed' if session_cookie_present(platform, await context.cookies()) else 'login_not_ready'
                emit(event, platform=platform)
                await page.bring_to_front()
        await sleep(0.5)
    emit('error', code='login_timeout')
    raise TimeoutError('OPINION_LOGIN_TIMEOUT')


def preserve_search_page(result):
    if isinstance(result, dict) and result.get('items') and not result.get('has_more'):
        return {**result, 'has_more': True}
    return result


def limit_search_page(result, limit):
    if not isinstance(result, dict):
        return result
    items = [item for item in (result.get('items') or []) if item.get('model_type') not in ('rec_query', 'hot_query')][:limit]
    return preserve_search_page({**result, 'items': items})


def install_login_adapters():
    from media_platform.douyin.login import DouYinLogin
    from media_platform.weibo.login import WeiboLogin
    from media_platform.tieba.login import BaiduTieBaLogin
    from media_platform.xhs.login import XiaoHongShuLogin

    for cls, platform in ((DouYinLogin, 'dy'), (WeiboLogin, 'wb'), (BaiduTieBaLogin, 'tieba'), (XiaoHongShuLogin, 'xhs')):
        def adapter(current_platform):
            async def begin(login):
                method, timeout, reuse = read_login_settings()
                await interactive_login(login, current_platform, os.environ['OPINION_COMMAND_FILE'], timeout=timeout, reuse=reuse, method=method)
            return begin
        cls.begin = adapter(platform)

    # Preserve last-page search items: the upstream loop otherwise drops an entire
    # response when it has items but has_more=False. Its existing item limit still applies.
    from media_platform.xhs.client import XiaoHongShuClient
    import sys
    requested = 10
    if '--crawler_max_notes_count' in sys.argv:
        requested = int(sys.argv[sys.argv.index('--crawler_max_notes_count') + 1])
    remaining = {}
    original_search = XiaoHongShuClient.get_note_by_keyword
    original_pong = XiaoHongShuClient.pong
    async def bounded_pong(client):
        try:
            return await asyncio.wait_for(original_pong(client), timeout=20)
        except Exception as exc:
            emit('login_diagnostic', code='session_query_failed', reason=error_code(exc))
            return False
    XiaoHongShuClient.pong = bounded_pong
    async def search_with_diagnostics(client, *args, **kwargs):
        keyword = kwargs.get('keyword', args[0] if args else '')
        budget = remaining.setdefault(keyword, requested)
        if budget <= 0:
            return {'items': [], 'has_more': False}
        emit('stage', platform='xhs', stage='search', keyword=keyword)
        try:
            result = await asyncio.wait_for(original_search(client, *args, **kwargs), timeout=45)
        except Exception as exc:
            emit('error', code='search_timeout' if isinstance(exc, asyncio.TimeoutError) else error_code(exc))
            if isinstance(exc, asyncio.TimeoutError):
                raise RuntimeError('OPINION_SEARCH_TIMEOUT') from exc
            raise
        if not isinstance(result, dict) or not isinstance(result.get('items'), list):
            emit('error', code='search_invalid_response')
            raise RuntimeError('OPINION_SEARCH_INVALID_RESPONSE')
        result = limit_search_page(result, budget)
        if isinstance(result, dict):
            remaining[keyword] -= len(result.get('items') or [])
            emit('search_results', platform='xhs', keyword=keyword, count=len(result.get('items') or []))
        return result
    XiaoHongShuClient.get_note_by_keyword = search_with_diagnostics
    from xhs_progress import install_xhs_progress
    install_xhs_progress(emit, error_code)


async def login_only():
    from playwright.async_api import async_playwright
    from types import SimpleNamespace
    platform = os.environ['OPINION_PLATFORM']
    if platform not in LOGIN_URLS:
        raise ValueError('Unsupported platform')
    method, timeout, reuse = read_login_settings()
    profile = Path(os.environ['OPINION_PROFILE_DIR']) / platform
    profile.parent.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as playwright:
        context = await playwright.chromium.launch_persistent_context(str(profile), headless=False, viewport={'width': 1280, 'height': 900})
        try:
            page = await context.new_page()
            await interactive_login(SimpleNamespace(context_page=page, browser_context=context), platform, os.environ['OPINION_COMMAND_FILE'], timeout=timeout, reuse=reuse, method=method)
        finally:
            await context.close()


def error_code(exc):
    reported = getattr(exc, 'collector_code', None)
    if reported in ('search_timeout', 'detail_timeout', 'comments_timeout', 'search_invalid_response', 'detail_invalid_response', 'detail_unavailable', 'comments_unavailable', 'platform_restricted', 'network_error', 'browser_closed', 'profile_busy', 'engine_error', 'session_response_changed', 'missing_dependency', 'login_timeout', 'page_timeout'):
        return reported
    if type(exc).__name__ == 'RetryError':
        try:
            cause = exc.last_attempt.exception()
            if cause is not None and cause is not exc:
                return error_code(cause)
        except Exception:
            pass
    value = str(exc)
    if 'OPINION_SEARCH_TIMEOUT' in value:
        return 'search_timeout'
    if 'OPINION_SEARCH_INVALID_RESPONSE' in value:
        return 'search_invalid_response'
    if 'OPINION_SESSION_RESPONSE_CHANGED' in value:
        return 'session_response_changed'
    if any(marker in value for marker in ('ProcessSingleton', 'SingletonLock', 'user data directory is already in use')):
        return 'profile_busy'
    if 'OPINION_LOGIN_TIMEOUT' in value:
        return 'login_timeout'
    if 'OPINION_BROWSER_CLOSED' in value or type(exc).__name__ == 'TargetClosedError':
        return 'browser_closed'
    if type(exc).__name__ == 'ModuleNotFoundError':
        return 'missing_dependency'
    if type(exc).__name__ in ('PlatformAccessError', 'IPBlockError') or any(marker in value for marker in ('HTTP 403', 'HTTP 429', 'HTTP 461', 'HTTP 471', 'CAPTCHA appeared')):
        return 'platform_restricted'
    if 'ERR_' in value:
        return 'network_error'
    if type(exc).__name__ in ('ConnectError', 'ConnectTimeout', 'ReadTimeout', 'ReadError', 'ProxyError'):
        return 'network_error'
    if type(exc).__name__ == 'TimeoutError':
        return 'page_timeout'
    return 'engine_error'

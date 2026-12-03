"""Interactive login adapter. All credentials and challenges are handled by the operator."""
import asyncio
import json
import os
import re
import time
from pathlib import Path

EVENT_PREFIX = 'OPINION_EVENT '
LOGIN_URLS = {
    'dy': 'https://www.douyin.com/',
    'wb': 'https://passport.weibo.com/sso/signin?entry=miniblog&source=miniblog',
    'tieba': 'https://tieba.baidu.com/',
    'xhs': 'https://www.xiaohongshu.com/explore',
}

QR_SELECTORS = {
    'dy': (
        "#animate_qrcode_container img",
        "#animate_qrcode_container canvas",
        ".web-login-scan-code__content__qrcode-wrapper img",
        ".web-login-scan-code__content__qrcode-wrapper canvas",
        "#login-panel-new img[src^='data:image']",
        "#login-panel-new canvas",
        "img[aria-label*='二维码']",
    ),
    'wb': (
        "img.w-full.h-full",
        "img[src*='qrcode']",
        "img[alt*='二维码']",
        "canvas[class*='qr']",
    ),
    'tieba': (
        "img.tang-pass-qrcode-img",
        ".tang-pass-qrcode img",
        "img[src*='qrcode']",
        ".tang-pass-qrcode canvas",
    ),
    'xhs': (
        "img.qrcode-img",
        ".login-container .qrcode img",
        ".login-container img[src^='data:image']",
        ".qrcode canvas",
        "img[alt*='二维码']",
    ),
}


class OfficialWindowRequested(Exception):
    pass


async def publish_login_qr(page, platform, command_file):
    """Find the visible official QR (img or canvas) in the document or its login iframe."""
    target = Path(command_file).with_name('login-qr.png')
    selectors = QR_SELECTORS[platform]
    if isinstance(selectors, str):
        selectors = (selectors,)
    for frame in getattr(page, 'frames', None) or [page]:
        for selector in selectors:
            try:
                candidates = frame.locator(selector)
                if candidates is None:
                    continue
                for index in range(await candidates.count()):
                    candidate = candidates.nth(index)
                    if not await candidate.is_visible():
                        continue
                    # Do not publish a blank image or empty canvas while the official QR is loading.
                    if not await candidate.evaluate('(el) => el.tagName === "CANVAS" ? (el.width >= 60 && el.height >= 60) : (el.complete && el.naturalWidth >= 60 && el.naturalHeight >= 60)'):
                        continue
                    pending = target.with_suffix('.tmp')
                    await candidate.screenshot(path=str(pending), type='png', timeout=2000)
                    pending.replace(target)
                    return True
            except Exception:
                continue
    target.unlink(missing_ok=True)
    return False


async def login_page_issue(page):
    try:
        title = await page.title()
        if any(label in title for label in ('安全验证', '访问验证', '访问受限', '验证码', '安全限制', '滑动验证', '人机验证')):
            return 'platform_verification_required'
        url = str(getattr(page, 'url', '') or '').lower()
        if any(marker in url for marker in ('captcha', 'website-login/error', 'sec.baidu.com', 'verifycenter')):
            return 'platform_verification_required'
    except Exception:
        pass
    return None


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


async def verify_session(context, platform, xhs_probe=None, quiet=False, allow_api_probe=True):
    def diagnostic(**fields):
        if not quiet:
            emit('login_diagnostic', **fields)
    cookies = await context.cookies()
    has_cookie = session_cookie_present(platform, cookies)
    if not has_cookie and platform == 'dy':
        for page in getattr(context, 'pages', None) or []:
            try:
                if await page.evaluate('() => window.localStorage && window.localStorage.getItem("HasUserLogin") === "1"'):
                    has_cookie = True
                    break
            except Exception:
                continue
    if not has_cookie:
        diagnostic(code='session_cookie_missing')
        return False
    if platform == 'xhs':
        # web_session can exist for guests. Do not accept it alone or spam query_self on unchanged guest cookies.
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
            diagnostic(code='page_not_ready')
            return False
        if not allow_api_probe:
            return False
        try:
            probe = xhs_probe or xhs_api_session
            if await probe(context, candidates[-1]):
                return True
            diagnostic(code='site_not_authenticated')
        except Exception as exc:
            diagnostic(code='session_query_failed', reason=error_code(exc))
        return False
    if platform == 'wb':
        # Validate the mobile session used by MediaCrawler, not just the passport login domain.
        try:
            response = await context.request.get('https://m.weibo.cn/api/config', timeout=15000)
            data = await response.json()
            payload = data.get('data', data) if isinstance(data, dict) else {}
            ok = response.ok and isinstance(payload, dict) and payload.get('login') in (True, 1)
            if not ok:
                diagnostic(code='site_not_authenticated')
            return ok
        except Exception:
            diagnostic(code='session_query_failed')
            return False
    # Other platforms: local unexpired session signal; final access is checked during collection.
    return True


async def _sync_weibo_mobile_session(context, page):
    """Synchronize Weibo passport SSO cookies to m.weibo.cn without disrupting active login pages."""
    if hasattr(context, 'new_page'):
        sync_page = None
        try:
            sync_page = await context.new_page()
            await sync_page.goto('https://m.weibo.cn/', wait_until='load', timeout=15000)
            await asyncio.sleep(1.5)
        except Exception:
            pass
        finally:
            if sync_page is not None:
                try:
                    await sync_page.close()
                except Exception:
                    pass
    else:
        try:
            await page.goto('https://m.weibo.cn/', wait_until='domcontentloaded', timeout=15000)
        except Exception:
            pass


async def select_preferred_method(page, method):
    # Switch only explicit official login tabs, including login dialogs in frames.
    labels = ('扫码登录', '二维码登录') if method == 'qrcode' else ('短信登录', '验证码登录', '账号登录', '账号密码登录')
    for frame in getattr(page, 'frames', None) or [page]:
        for label in labels:
            try:
                tabs = frame.get_by_text(label, exact=True)
                for index in range(await tabs.count()):
                    tab = tabs.nth(index) if hasattr(tabs, 'nth') else tabs
                    if await tab.is_visible():
                        await tab.click(timeout=1500)
                        return True
            except Exception:
                continue
    return False


async def open_login_entry(page, platform=None):
    """Support official link/list entries as well as buttons; never submit credentials."""
    selectors = {
        'tieba': ('li.u_login', '.u_login a', 'a[href*="passport.baidu.com"]'),
        'dy': ('[data-e2e="top-login-button"]', 'p:text-is("登录")', 'button:text-is("登录")'),
        'xhs': ('#app button.login-button', '.login-btn', 'button:has-text("登录")'),
    }
    for frame in getattr(page, 'frames', None) or [page]:
        entries = []
        if platform in selectors:
            for selector in selectors[platform]:
                try:
                    locator = frame.locator(selector)
                    if locator is not None:
                        entries.append(locator)
                except Exception:
                    pass
        for role in ('button', 'link'):
            try:
                entries.append(frame.get_by_role(role, name='登录', exact=True))
            except Exception:
                pass
        for matches in entries:
            try:
                for index in range(await matches.count()):
                    entry = matches.nth(index) if hasattr(matches, 'nth') else matches
                    if await entry.is_visible():
                        await entry.click(timeout=2000)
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
    """Detect completed official login automatically; manual retry and official window remain available."""
    page = login.context_page
    context = login.browser_context
    command_file = Path(command_path)
    show_official = os.environ.get('OPINION_SHOW_OFFICIAL') == '1'
    if show_official:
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
    opened_entry = await open_login_entry(page, platform)
    selected = await select_preferred_method(page, method)
    emit('waiting_login', platform=platform, method=method, timeoutSeconds=timeout, methodSelected=selected, officialWindow=show_official)
    started = clock()
    last_probe = started
    last_qr = started - 3
    last_entry_retry = started
    last_wb_sync = started - 10
    entry_retries = 0
    qr_missing_since = started
    qr_missing_reported = False
    last_page_issue = None
    initial_cookies = await context.cookies() if context is not None else []
    initial_signature = tuple(sorted((c.get('name', ''), c.get('value', '')) for c in initial_cookies))
    last_api_signature = initial_signature
    while clock() - started < timeout:
        pages_list = list(getattr(context, 'pages', None) or [])
        all_closed = page.is_closed() and (not pages_list or all(p.is_closed() for p in pages_list))
        if all_closed:
            emit('error', code='browser_closed')
            raise RuntimeError('OPINION_BROWSER_CLOSED')
        if page.is_closed() and pages_list:
            page = next((p for p in pages_list if not p.is_closed()), page)
        if os.environ.get('OPINION_JOB_KIND') == 'login' and not show_official and clock() - last_qr >= 3:
            last_qr = clock()
            issue = await login_page_issue(page)
            if issue and issue != last_page_issue:
                emit('login_diagnostic', code=issue)
            last_page_issue = issue
            available = await publish_login_qr(page, platform, command_file)
            if not available and not issue and entry_retries < 4 and clock() - last_entry_retry >= 4:
                # Retry opening the login modal after SPA hydration completes.
                last_entry_retry = clock()
                entry_retries += 1
                if not opened_entry:
                    opened_entry = await open_login_entry(page, platform)
                await select_preferred_method(page, method)
                available = await publish_login_qr(page, platform, command_file)
            if available:
                qr_missing_since = clock()
                qr_missing_reported = False
            elif not issue and clock() - qr_missing_since >= 15 and not qr_missing_reported:
                emit('login_diagnostic', code='qr_unavailable')
                qr_missing_reported = True
        if clock() - last_probe >= 5 and context is not None:
            last_probe = clock()
            cookies = await context.cookies()
            signature = tuple(sorted((c.get('name', ''), c.get('value', '')) for c in cookies))
            cookie_changed = signature != last_api_signature
            has_session = session_cookie_present(platform, cookies)
            if has_session or platform == 'dy':
                if platform == 'wb' and has_session and signature != initial_signature and clock() - last_wb_sync >= 10:
                    last_wb_sync = clock()
                    await _sync_weibo_mobile_session(context, page)
                allow_api = cookie_changed if platform == 'xhs' else True
                if cookie_changed:
                    last_api_signature = signature
                if await verify_session(context, platform, quiet=True, allow_api_probe=allow_api):
                    emit('login_confirmed', platform=platform, automatic=True)
                    return
        if command_file.exists():
            try:
                command = json.loads(command_file.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                await sleep(0.2)
                continue
            command_file.unlink(missing_ok=True)
            if command.get('action') == 'open_official':
                raise OfficialWindowRequested()
            if command.get('action') == 'reopen_login':
                try:
                    await page.goto(LOGIN_URLS[platform], wait_until='domcontentloaded', timeout=60000)
                except Exception as exc:
                    if type(exc).__name__ != 'TimeoutError':
                        raise
                    emit('navigation_slow')
                opened_entry = await open_login_entry(page, platform)
                selected = await select_preferred_method(page, method)
                entry_retries = 0
                qr_missing_since = clock()
                qr_missing_reported = False
                last_page_issue = None
                emit('waiting_login', platform=platform, method=method, timeoutSeconds=timeout, methodSelected=selected, officialWindow=show_official)
            elif command.get('action') == 'confirm_login':
                if platform == 'wb' and session_cookie_present(platform, await context.cookies()):
                    # Let the official browser flow synchronize the passport session to m.weibo.cn.
                    await _sync_weibo_mobile_session(context, page)
                if await verify_session(context, platform, allow_api_probe=True):
                    emit('login_confirmed', platform=platform)
                    return
                event = 'login_verification_failed' if session_cookie_present(platform, await context.cookies()) else 'login_not_ready'
                emit(event, platform=platform)
                if show_official:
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
                if os.environ.get('OPINION_JOB_KIND') != 'login':
                    raise RuntimeError('OPINION_LOGIN_REQUIRED')
                method, timeout, reuse = read_login_settings()
                await interactive_login(login, current_platform, os.environ['OPINION_COMMAND_FILE'], timeout=timeout, reuse=reuse, method=method)
            return begin
        cls.begin = adapter(platform)

    # Preserve last-page search items: the upstream loop otherwise drops an entire
    # response when it has items but has_more=False. Support both bounded and unlimited modes.
    from media_platform.xhs.client import XiaoHongShuClient
    import sys
    requested = 10
    if '--crawler_max_notes_count' in sys.argv:
        requested = int(sys.argv[sys.argv.index('--crawler_max_notes_count') + 1])
    unlimited_notes = os.environ.get('OPINION_UNLIMITED_NOTES') == '1' or requested <= 0
    remaining = {}
    exhausted_keywords = set()
    seen_xhs_ids = set()
    dup_pages = {}
    irrelevant_pages = {}
    page_stats = {
        'keyword': '',
        'page': 0,
        'saved': 0,
        'keyword_saved': 0,
        'keyword_limit': None if unlimited_notes else requested,
        'irrelevant': 0,
        'consecutive_irrelevant': 0,
        'page_short_circuited': False,
        'excluded_date': 0,
    }
    filtering_relevance = os.environ.get('OPINION_STRICT_REGION') == '1' or os.environ.get('OPINION_REQUIRE_ALL_KEYWORDS') == '1'
    fatal_codes = {'platform_restricted', 'login_required', 'browser_closed', 'profile_busy', 'missing_dependency'}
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
        import config as mc_config
        import random
        keyword = kwargs.get('keyword', args[0] if args else '')
        page = kwargs.get('page', args[2] if len(args) > 2 else 1)
        prev_keyword = page_stats['keyword']
        if prev_keyword == keyword and page_stats['page'] > 0:
            if not unlimited_notes and filtering_relevance:
                remaining[keyword] = remaining.get(keyword, requested) - page_stats['saved']
            if filtering_relevance or page_stats['excluded_date'] > 0:
                emit('page_filtered', platform='xhs', index=page_stats['page'], count=page_stats['saved'], excluded=page_stats['excluded_date'], duplicates=0, irrelevant=page_stats['irrelevant'])
            if filtering_relevance:
                if page_stats['saved'] == 0 and page_stats['page_short_circuited']:
                    emit('warning', platform='xhs', code='irrelevant_pages_reached', keyword=keyword, index=page_stats['page'])
                    exhausted_keywords.add(keyword)
                elif page_stats['saved'] == 0 and page_stats['irrelevant'] > 0 and page_stats['excluded_date'] == 0:
                    irrelevant_pages[keyword] = irrelevant_pages.get(keyword, 0) + 1
                    if irrelevant_pages[keyword] >= 2:
                        emit('warning', platform='xhs', code='irrelevant_pages_reached', keyword=keyword, index=page_stats['page'])
                        exhausted_keywords.add(keyword)
                elif page_stats['saved'] > 0:
                    irrelevant_pages[keyword] = 0
        elif prev_keyword and prev_keyword != keyword:
            # Flush previous keyword's final page summary and cool down before switching keywords.
            if page_stats['page'] > 0 and (filtering_relevance or page_stats['excluded_date'] > 0):
                emit('page_filtered', platform='xhs', index=page_stats['page'], count=page_stats['saved'], excluded=page_stats['excluded_date'], duplicates=0, irrelevant=page_stats['irrelevant'])
            base_sleep = float(getattr(mc_config, 'CRAWLER_MAX_SLEEP_SEC', 5.0))
            await asyncio.sleep(max(base_sleep * 2.0, 10.0) + random.uniform(0.5, 3.0))
        page_stats.update({
            'keyword': keyword,
            'page': page if isinstance(page, int) else 0,
            'saved': 0,
            'keyword_saved': 0 if prev_keyword != keyword else page_stats['keyword_saved'],
            'keyword_limit': None if unlimited_notes else requested,
            'irrelevant': 0,
            'consecutive_irrelevant': 0,
            'page_short_circuited': False,
            'excluded_date': 0,
        })
        if keyword in exhausted_keywords:
            return {'items': [], 'has_more': False}
        budget = None if unlimited_notes else remaining.setdefault(keyword, requested)
        if budget is not None and budget <= 0:
            return {'items': [], 'has_more': False}
        emit('stage', platform='xhs', stage='search', keyword=keyword, index=page if isinstance(page, int) else 1, total=0)
        try:
            result = await asyncio.wait_for(original_search(client, *args, **kwargs), timeout=45)
        except Exception as exc:
            code = 'search_timeout' if isinstance(exc, asyncio.TimeoutError) else error_code(exc)
            if code in fatal_codes:
                emit('error', code=code)
                if isinstance(exc, asyncio.TimeoutError):
                    raise RuntimeError('OPINION_SEARCH_TIMEOUT') from exc
                raise
            emit('warning', platform='xhs', code='keyword_skipped', keyword=keyword, index=page if isinstance(page, int) else 0, reason=code)
            exhausted_keywords.add(keyword)
            return {'items': [], 'has_more': False}
        if isinstance(result, dict) and result.get('items') is None and not result.get('has_more'):
            # XHS omits `items` when a keyword legitimately returns zero matches.
            exhausted_keywords.add(keyword)
            emit('search_results', platform='xhs', keyword=keyword, count=0)
            return {'items': [], 'has_more': False}
        if not isinstance(result, dict) or not isinstance(result.get('items'), list):
            emit('warning', platform='xhs', code='keyword_skipped', keyword=keyword, index=page if isinstance(page, int) else 0, reason='search_invalid_response')
            exhausted_keywords.add(keyword)
            return {'items': [], 'has_more': False}
        had_more = bool(result.get('has_more'))
        raw_items = [item for item in (result.get('items') or []) if item.get('model_type') not in ('rec_query', 'hot_query')]
        fresh_items = []
        for item in raw_items:
            item_id = item.get('id')
            if item_id and item_id in seen_xhs_ids:
                continue
            if item_id:
                seen_xhs_ids.add(item_id)
            fresh_items.append(item)
        if raw_items and not fresh_items:
            dup_pages[keyword] = dup_pages.get(keyword, 0) + 1
            if dup_pages[keyword] >= 2:
                emit('warning', platform='xhs', code='duplicate_page_reached', keyword=keyword, index=page if isinstance(page, int) else 0)
                exhausted_keywords.add(keyword)
                return {'items': [], 'has_more': False}
        elif fresh_items:
            dup_pages[keyword] = 0
        if budget is not None and not filtering_relevance:
            fresh_items = fresh_items[:budget]
            remaining[keyword] -= len(fresh_items)
        if not had_more:
            exhausted_keywords.add(keyword)
        adapted = preserve_search_page({**result, 'items': fresh_items, 'has_more': had_more})
        emit('search_results', platform='xhs', keyword=keyword, count=len(adapted.get('items') or []))
        return adapted
    XiaoHongShuClient.get_note_by_keyword = search_with_diagnostics
    from xhs_progress import install_xhs_progress
    install_xhs_progress(emit, error_code, page_stats=page_stats)


PLATFORM_COOKIE_DOMAINS = {
    'dy': ('.douyin.com',),
    'wb': ('.weibo.cn', '.weibo.com'),
    'tieba': ('.baidu.com',),
    'xhs': ('.xiaohongshu.com',),
}

PLATFORM_REQUIRED_COOKIE_HINT = {
    'dy': 'sessionid / sessionid_ss / LOGIN_STATUS',
    'wb': 'SUB',
    'tieba': 'BDUSS / STOKEN / PTOKEN',
    'xhs': 'web_session',
}


def _extract_cookie_header_from_curl(raw):
    # Support pasting "Copy as cURL" (bash / cmd / PowerShell) from Chrome or Edge DevTools.
    patterns = (
        r"(?:^|\s)(?:-H|--header)\s+['\"^]*[Cc]ookie:\s*([^'\"\r\n]+)",
        r"(?:^|\s)(?:-b|--cookie)\s+['\"^]*([^'\"\r\n]+)",
    )
    for pattern in patterns:
        match = re.search(pattern, raw)
        if match:
            return match.group(1).strip().rstrip('^"\'')
    return None


def parse_cookie_input(raw, platform):
    """Parse raw Cookie header, cURL command, JSON cookie array, or DevTools table into Playwright cookies."""
    if platform not in PLATFORM_COOKIE_DOMAINS:
        raise ValueError('Unsupported platform')
    text = str(raw or '').strip()
    if not text:
        return []
    default_domains = PLATFORM_COOKIE_DOMAINS[platform]
    primary_domain = default_domains[0]
    parsed = []

    # Format 1: JSON array (e.g. Cookie-Editor / EditThisCookie export)
    if text.startswith('['):
        try:
            items = json.loads(text)
            if isinstance(items, list):
                for item in items:
                    if not isinstance(item, dict):
                        continue
                    name = str(item.get('name') or '').strip()
                    value = str(item.get('value') or '')
                    if not name:
                        continue
                    domain = str(item.get('domain') or primary_domain).strip() or primary_domain
                    path = str(item.get('path') or '/').strip() or '/'
                    cookie = {'name': name, 'value': value, 'domain': domain, 'path': path, 'secure': bool(item.get('secure', True))}
                    exp = item.get('expirationDate') or item.get('expires')
                    if isinstance(exp, (int, float)) and exp > 0:
                        cookie['expires'] = float(exp)
                    parsed.append(cookie)
                if parsed:
                    return _expand_platform_cookies(parsed, platform)
        except ValueError:
            pass

    # Format 2: cURL command
    if re.match(r'^\s*curl(?:\.exe)?\s+', text, re.IGNORECASE):
        extracted = _extract_cookie_header_from_curl(text)
        if extracted:
            text = extracted

    # Strip optional leading "Cookie:" header label
    text = re.sub(r'^\s*cookie\s*:\s*', '', text, flags=re.IGNORECASE).strip()

    # Format 3: DevTools Application -> Cookies tab-separated rows
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if lines and any('\t' in line for line in lines):
        for line in lines:
            cols = line.split('\t')
            if len(cols) >= 2:
                name = cols[0].strip()
                value = cols[1].strip()
                domain = cols[2].strip() if len(cols) >= 3 and '.' in cols[2] else primary_domain
                path = cols[3].strip() if len(cols) >= 4 and cols[3].startswith('/') else '/'
                if name and not name.lower() == 'name':
                    parsed.append({'name': name, 'value': value, 'domain': domain, 'path': path, 'secure': True})
        if parsed:
            return _expand_platform_cookies(parsed, platform)

    # Format 4: Standard semicolon-separated Cookie header string (or multi-line key=value)
    joined = '; '.join(lines)
    for part in joined.split(';'):
        chunk = part.strip()
        if not chunk or '=' not in chunk:
            continue
        name, value = chunk.split('=', 1)
        name = name.strip()
        value = value.strip()
        if not name or name.lower() in ('path', 'domain', 'expires', 'max-age', 'samesite', 'secure', 'httponly'):
            continue
        parsed.append({'name': name, 'value': value, 'domain': primary_domain, 'path': '/', 'secure': True})
    return _expand_platform_cookies(parsed, platform)


def _expand_platform_cookies(cookies, platform):
    """Ensure imported cookies cover all subdomains used by MediaCrawler for this platform."""
    result = []
    seen = set()
    target_domains = PLATFORM_COOKIE_DOMAINS[platform]

    def add_one(cookie, domain):
        key = (cookie['name'], domain, cookie.get('path', '/'))
        if key in seen:
            return
        seen.add(key)
        entry = {
            'name': cookie['name'],
            'value': cookie['value'],
            'domain': domain,
            'path': cookie.get('path') or '/',
            'secure': bool(cookie.get('secure', True)),
        }
        if 'expires' in cookie:
            entry['expires'] = cookie['expires']
        result.append(entry)

    for c in cookies:
        domain = c.get('domain') or target_domains[0]
        # Keep valid platform domains; mirror Weibo cookies across .weibo.cn and .weibo.com
        if platform == 'wb':
            for wb_domain in target_domains:
                add_one(c, wb_domain)
        elif platform == 'tieba':
            if any(domain.lstrip('.').endswith(suffix) for suffix in ('baidu.com',)):
                add_one(c, domain)
            else:
                add_one(c, '.baidu.com')
            if c['name'].upper() == 'STOKEN':
                add_one(c, '.tieba.baidu.com')
        else:
            allowed_root = target_domains[0].lstrip('.')
            clean = domain.lstrip('.')
            use_domain = domain if (clean == allowed_root or clean.endswith('.' + allowed_root)) else target_domains[0]
            add_one(c, use_domain)
    return result


async def import_cookies_into_profile(context, page, platform, raw_cookie):
    """Import operator-pasted cookies into the dedicated profile and verify the resulting session."""
    cookies = parse_cookie_input(raw_cookie, platform)
    if not cookies or not session_cookie_present(platform, cookies):
        emit('login_diagnostic', code='cookie_missing_required', platform=platform)
        raise RuntimeError('OPINION_COOKIE_INVALID')
    await context.clear_cookies()
    await context.add_cookies(cookies)
    target_url = 'https://m.weibo.cn/' if platform == 'wb' else LOGIN_URLS[platform]
    try:
        await page.goto(target_url, wait_until='domcontentloaded', timeout=30000)
    except Exception as exc:
        if type(exc).__name__ != 'TimeoutError':
            raise
        emit('navigation_slow')
    if platform == 'wb':
        await _sync_weibo_mobile_session(context, page)
    if not await verify_session(context, platform, allow_api_probe=True):
        raise RuntimeError('OPINION_COOKIE_UNVERIFIED')
    emit('login_confirmed', platform=platform, imported=True)
    return True


async def login_only():
    from playwright.async_api import async_playwright
    from types import SimpleNamespace
    platform = os.environ['OPINION_PLATFORM']
    if platform not in LOGIN_URLS:
        raise ValueError('Unsupported platform')
    method, timeout, reuse = read_login_settings()
    profile = Path(os.environ['OPINION_PROFILE_DIR']) / platform
    profile.parent.mkdir(parents=True, exist_ok=True)
    action = os.environ.get('OPINION_ACCOUNT_ACTION', 'login')
    show_official = action == 'window'
    if action == 'window':
        reuse = False
    command = Path(os.environ['OPINION_COMMAND_FILE'])
    cookie_file = Path(os.environ['OPINION_COOKIE_FILE']) if os.environ.get('OPINION_COOKIE_FILE') else None
    raw_cookie = ''
    if action == 'cookie':
        try:
            if cookie_file and cookie_file.exists():
                raw_cookie = cookie_file.read_text(encoding='utf-8')
        finally:
            if cookie_file:
                cookie_file.unlink(missing_ok=True)
    async with async_playwright() as playwright:
        while True:
            launch_kwargs = dict(
                headless=not show_official,
                locale='zh-CN',
                viewport={'width': 1280, 'height': 860},
            )
            if show_official:
                launch_kwargs['args'] = ['--window-position=120,60']
            context = await playwright.chromium.launch_persistent_context(str(profile), **launch_kwargs)
            try:
                page = context.pages[0] if context.pages else await context.new_page()
                if action == 'verify':
                    await page.goto('https://m.weibo.cn/' if platform == 'wb' else LOGIN_URLS[platform], wait_until='domcontentloaded', timeout=30000)
                    if not await verify_session(context, platform):
                        raise RuntimeError('OPINION_LOGIN_REQUIRED')
                    emit('login_confirmed', platform=platform)
                    return
                if action == 'cookie':
                    await import_cookies_into_profile(context, page, platform, raw_cookie)
                    return
                if action == 'replace':
                    # Clear authentication only after explicit account replacement.
                    await page.goto(LOGIN_URLS[platform], wait_until='domcontentloaded', timeout=30000)
                    try:
                        await page.evaluate('() => { localStorage.clear(); sessionStorage.clear() }')
                    except Exception:
                        pass
                    await context.clear_cookies()
                    reuse = False
                    action = 'login'
                os.environ['OPINION_SHOW_OFFICIAL'] = '1' if show_official else '0'
                await interactive_login(SimpleNamespace(context_page=page, browser_context=context), platform, command, timeout=timeout, reuse=reuse, method=method)
                return
            except OfficialWindowRequested:
                show_official = True
                reuse = False
            finally:
                command.with_name('login-qr.png').unlink(missing_ok=True)
                await context.close()


def error_code(exc):
    reported = getattr(exc, 'collector_code', None)
    if reported in ('search_exhausted', 'search_unavailable', 'search_timeout', 'detail_timeout', 'comments_timeout', 'search_invalid_response', 'detail_invalid_response', 'detail_unavailable', 'comments_unavailable', 'platform_restricted', 'network_error', 'browser_closed', 'profile_busy', 'engine_error', 'session_response_changed', 'missing_dependency', 'login_timeout', 'page_timeout'):
        return reported
    if type(exc).__name__ == 'RetryError':
        try:
            cause = exc.last_attempt.exception()
            if cause is not None and cause is not exc:
                return error_code(cause)
        except Exception:
            pass
    value = str(exc)
    if type(exc).__name__ == 'DataFetchError':
        if any(marker in value for marker in ('暂无数据', '暂无内容', '这里还没有内容', '没有更多', '无搜索结果', '暂无评论', '暂时没有评论')):
            return 'search_exhausted'
        if any(marker in value for marker in ('频繁', '访问受限', '403', '429', '418', '432', '461', '471', '验证', '风控')):
            return 'platform_restricted'
        return 'search_unavailable'
    if 'OPINION_LOGIN_REQUIRED' in value:
        return 'login_required'
    if 'OPINION_COOKIE_INVALID' in value:
        return 'cookie_invalid'
    if 'OPINION_COOKIE_UNVERIFIED' in value:
        return 'cookie_unverified'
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

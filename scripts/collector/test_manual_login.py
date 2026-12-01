import asyncio
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from unittest.mock import patch
from manual_login import error_code, interactive_login, session_cookie_present, read_login_settings, verify_session, select_preferred_method, preserve_search_page, limit_search_page


class FakePage:
    def __init__(self):
        self.closed = False
        self.urls = []

    async def bring_to_front(self):
        pass

    async def goto(self, url, **kwargs):
        self.urls.append((url, kwargs))

    def is_closed(self):
        return self.closed


class ManualLoginTests(unittest.TestCase):
    def test_last_page_items_are_not_dropped_by_the_upstream_search_loop(self):
        self.assertEqual(limit_search_page({'items': [{'id': 'a'}, {'id': 'b'}], 'has_more': True}, 1)['items'], [{'id': 'a'}])
        response = {'items': [{'id': 'note-one'}], 'has_more': False}
        adapted = preserve_search_page(response)
        self.assertTrue(adapted['has_more'])
        self.assertEqual(adapted['items'], response['items'])
        self.assertFalse(response['has_more'])
        self.assertEqual(preserve_search_page({'items': [], 'has_more': False}), {'items': [], 'has_more': False})
    def test_cookie_checks_use_platform_domains_and_authenticated_session_names(self):
        self.assertFalse(session_cookie_present('wb', [{'name': 'SUB', 'value': 'x', 'domain': 'weibo.com.evil.test'}]))
        self.assertFalse(session_cookie_present('dy', [{'name': 'webid', 'value': 'x', 'domain': '.douyin.com'}]))
        self.assertFalse(session_cookie_present('wb', [{'name': 'SSOLoginState', 'value': 'x', 'domain': '.weibo.com'}]))
        for platform, name, domain in [('dy', 'sessionid', '.douyin.com'), ('wb', 'SUB', '.weibo.cn'), ('tieba', 'BDUSS', '.baidu.com')]:
            self.assertTrue(session_cookie_present(platform, [{'name': name, 'value': 'secret-not-emitted', 'domain': domain}]))

    def test_unconfirmed_or_unsuccessful_login_keeps_the_same_browser_waiting(self):
        async def run():
            with tempfile.TemporaryDirectory() as directory:
                command = Path(directory) / 'login.json'
                ticks = [0]
                cookies = []
                page = FakePage()
                async def read_cookies():
                    return cookies
                async def get_session(*args, **kwargs):
                    async def data():
                        return {'login': True}
                    return SimpleNamespace(ok=True, json=data)
                async def sleep(seconds):
                    ticks[0] += seconds
                    if ticks[0] == 0.5:
                        command.write_text(json.dumps({'action': 'confirm_login'}))
                    if ticks[0] == 1:
                        cookies.append({'name': 'SUB', 'value': 'private', 'domain': '.weibo.com'})
                    if ticks[0] == 1.5:
                        command.write_text(json.dumps({'action': 'confirm_login'}))
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    await interactive_login(SimpleNamespace(context_page=page, browser_context=SimpleNamespace(cookies=read_cookies, request=SimpleNamespace(get=get_session))), 'wb', command, sleep=sleep, clock=lambda: ticks[0])
                events = [json.loads(line.split(' ', 1)[1])['kind'] for line in output.getvalue().splitlines()]
                self.assertEqual(events, ['waiting_login', 'login_diagnostic', 'login_not_ready', 'login_confirmed'])
                self.assertFalse(page.closed)
                self.assertEqual(len(page.urls), 2)
                self.assertNotIn('private', output.getvalue())
        asyncio.run(run())

    def test_expired_sessions_are_not_reused(self):
        self.assertFalse(session_cookie_present('dy', [{'name': 'sessionid', 'value': 'expired', 'domain': '.douyin.com', 'expires': 20}], now=30))

    def test_xiaohongshu_session_requires_authenticated_profile_in_addition_to_cookie(self):
        async def run():
            async def cookies():
                return [{'name': 'web_session', 'value': 'session-or-guest', 'domain': '.xiaohongshu.com'}]
            self.assertFalse(await verify_session(SimpleNamespace(cookies=cookies, pages=[]), 'xhs'))
            class Profile:
                async def count(self):
                    return 1
                async def is_visible(self):
                    return True
            class Page:
                url = 'https://www.xiaohongshu.com/explore'
                def locator(self, selector):
                    return self
                def get_by_text(self, text, exact):
                    return Profile()
            self.assertTrue(await verify_session(SimpleNamespace(cookies=cookies, pages=[Page()]), 'xhs'))
            self.assertFalse(session_cookie_present('xhs', [{'name': 'web_session', 'value': 'bad-domain', 'domain': 'xiaohongshu.com.evil.test'}]))
            self.assertFalse(session_cookie_present('xhs', [{'name': 'web_session', 'value': 'expired', 'domain': '.xiaohongshu.com', 'expires': 10}], now=20))
        asyncio.run(run())

    def test_xiaohongshu_accepts_any_visible_profile_entry_and_falls_back_to_session_api(self):
        async def run():
            async def cookies():
                return [{'name': 'web_session', 'value': 'local-secret', 'domain': '.xiaohongshu.com'}]
            class Entry:
                async def count(self):
                    return 2
                def nth(self, index):
                    return self
                async def is_visible(self):
                    return True
            class Page:
                url = 'https://www.xiaohongshu.com/explore'
                def locator(self, selector):
                    return self
                def get_by_text(self, label, exact):
                    return Entry()
            self.assertTrue(await verify_session(SimpleNamespace(cookies=cookies, pages=[Page()]), 'xhs'))
            class ChangedPage(Page):
                def locator(self, selector):
                    raise RuntimeError('UI changed')
            calls = []
            async def probe(context, page):
                calls.append(page.url)
                return True
            self.assertTrue(await verify_session(SimpleNamespace(cookies=cookies, pages=[ChangedPage()]), 'xhs', xhs_probe=probe))
            self.assertEqual(calls, ['https://www.xiaohongshu.com/explore'])
        asyncio.run(run())

    def test_settings_are_validated_before_using_the_browser(self):
        with patch.dict('os.environ', {'OPINION_LOGIN_SETTINGS': json.dumps({'method': 'manual', 'timeoutSeconds': 900, 'reuseSession': False})}):
            self.assertEqual(read_login_settings(), ('manual', 900, False))
        with patch.dict('os.environ', {'OPINION_LOGIN_SETTINGS': json.dumps({'method': 'cookie', 'timeoutSeconds': 999999})}):
            with self.assertRaises(ValueError):
                read_login_settings()

    def test_weibo_requires_platform_validation_and_does_not_trust_a_sub_cookie_alone(self):
        async def run():
            async def cookies():
                return [{'name': 'SUB', 'value': 'old', 'domain': '.weibo.com'}]
            async def request(*args, **kwargs):
                async def data():
                    return {'login': False}
                return SimpleNamespace(ok=True, json=data)
            self.assertFalse(await verify_session(SimpleNamespace(cookies=cookies, request=SimpleNamespace(get=request)), 'wb'))
        asyncio.run(run())

    def test_timeout_is_explicit_and_never_claims_login_success(self):
        async def run():
            with tempfile.TemporaryDirectory() as directory:
                ticks = [0]
                async def sleep(seconds):
                    ticks[0] += seconds
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    with self.assertRaisesRegex(TimeoutError, 'OPINION_LOGIN_TIMEOUT'):
                        await interactive_login(SimpleNamespace(context_page=FakePage(), browser_context=None), 'dy', Path(directory) / 'command.json', timeout=1, sleep=sleep, clock=lambda: ticks[0])
                self.assertNotIn('login_confirmed', output.getvalue())
                self.assertIn('login_timeout', output.getvalue())
        asyncio.run(run())

    def test_error_codes_do_not_expose_exception_contents(self):
        self.assertEqual(error_code(RuntimeError('net::ERR_CONNECTION_RESET secret=value')), 'network_error')
        self.assertEqual(error_code(TimeoutError('Page.goto timed out')), 'page_timeout')
        self.assertEqual(error_code(RuntimeError('ProcessSingleton profile already used')), 'profile_busy')

    def test_preferred_method_only_switches_an_explicit_login_tab(self):
        async def run():
            calls = []
            class Tab:
                async def count(self):
                    return 1
                async def is_visible(self):
                    return True
                async def click(self, **kwargs):
                    calls.append('clicked')
            class Page:
                def get_by_text(self, label, exact):
                    calls.append((label, exact))
                    return Tab()
            self.assertTrue(await select_preferred_method(Page(), 'manual'))
            self.assertEqual(calls, [('短信登录', True), 'clicked'])
        asyncio.run(run())


if __name__ == '__main__':
    unittest.main()

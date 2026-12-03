import asyncio
import contextlib
import io
import json
import tempfile
import unittest
from contextvars import ContextVar
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from platform_adapters import (CollectorStageError, bounded_call, launch_dedicated_browser,
                               search_douyin, search_weibo, search_tieba, tieba_first_level_comments,
                               weibo_first_level_comments, douyin_first_level_comments, weibo_smart_request)


def configuration(**changes):
    return SimpleNamespace(**{**dict(KEYWORDS='test', CRAWLER_MAX_NOTES_COUNT=1, START_PAGE=1,
        ENABLE_GET_COMMENTS=False, CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES=10,
        CRAWLER_MAX_SLEEP_SEC=5, PUBLISH_TIME_TYPE=0, WEIBO_SEARCH_TYPE='default',
        ENABLE_WEIBO_FULL_TEXT=True), **changes})


def events(output):
    return [json.loads(line.split(' ', 1)[1]) for line in output.getvalue().splitlines()]


async def no_sleep(seconds):
    pass


class PlatformAdapterTests(unittest.TestCase):
    def test_douyin_date_filter_counts_matching_posts_and_continues_paging(self):
        async def run():
            client = SimpleNamespace(search_info_by_keyword=AsyncMock(side_effect=[
                {'data': [{'aweme_info': {'aweme_id': 'old', 'create_time': 1704067200}}], 'has_more': 1},
                {'data': [{'aweme_info': {'aweme_id': 'new', 'create_time': 1767225600}}], 'has_more': 0}]))
            store = SimpleNamespace(update_douyin_aweme=AsyncMock())
            with patch.dict('os.environ', {'OPINION_START_DATE': '2026-01-01'}), contextlib.redirect_stdout(io.StringIO()):
                await search_douyin(SimpleNamespace(dy_client=client), configuration(), store,
                    ContextVar('keyword'), ContextVar('request'), lambda value: value, sleep=no_sleep)
            self.assertEqual(client.search_info_by_keyword.await_count, 2)
            self.assertEqual(store.update_douyin_aweme.await_count, 1)
            self.assertEqual(store.update_douyin_aweme.await_args.kwargs['aweme_item']['aweme_id'], 'new')
        asyncio.run(run())

    def test_douyin_honors_one_note_limit_before_comment_requests(self):
        async def run():
            calls = []
            async def store_note(**kwargs):
                calls.append(('save', kwargs['aweme_item']['aweme_id']))
            async def comments(**kwargs):
                calls.append(('comments', kwargs['aweme_id']))
            client = SimpleNamespace(search_info_by_keyword=AsyncMock(return_value={'status_code': 0, 'data': [
                {'aweme_info': {'aweme_id': str(i)}} for i in range(15)]}),
                get_aweme_all_comments=comments)
            store = SimpleNamespace(update_douyin_aweme=store_note, batch_update_dy_aweme_comments=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                await search_douyin(SimpleNamespace(dy_client=client), configuration(ENABLE_GET_COMMENTS=True),
                    store, ContextVar('keyword'), ContextVar('request'), lambda value: value, sleep=no_sleep)
            self.assertEqual(calls, [('save', '0'), ('comments', '0')])
            self.assertEqual(client.search_info_by_keyword.await_count, 1)
            progress = events(output)
            self.assertTrue(any(e['kind'] == 'search_results' and e['count'] == 15 for e in progress))
            self.assertTrue(any(e['kind'] == 'result_saved' and e['count'] == 1 for e in progress))
        asyncio.run(run())

    def test_douyin_invalid_response_is_not_an_empty_success(self):
        async def run():
            client = SimpleNamespace(search_info_by_keyword=AsyncMock(return_value={'status_code': 1, 'data': []}))
            with contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaises(CollectorStageError) as failure:
                    await search_douyin(SimpleNamespace(dy_client=client), configuration(), SimpleNamespace(),
                        ContextVar('keyword'), ContextVar('request'), lambda value: value, sleep=no_sleep)
            self.assertEqual(failure.exception.collector_code, 'platform_restricted')
        asyncio.run(run())

    def test_weibo_retrieves_full_text_only_for_selected_note(self):
        async def run():
            rows = [{'mblog': {'id': str(i), 'isLongText': True}} for i in range(10)]
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(return_value={'cards': rows}),
                get_note_info_by_id=AsyncMock(return_value={'mblog': {'id': '0', 'text': 'full text'}}))
            store = SimpleNamespace(update_weibo_note=AsyncMock())
            types = SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4)
            with contextlib.redirect_stdout(io.StringIO()):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(), store,
                    ContextVar('keyword'), lambda cards: cards, types, sleep=no_sleep)
            client.get_note_info_by_id.assert_awaited_once_with('0')
            store.update_weibo_note.assert_awaited_once_with({'mblog': {'id': '0', 'text': 'full text'}})
        asyncio.run(run())

    def test_comment_failure_preserves_saved_text_emits_warning_and_continues(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(return_value={'cards': [{'mblog': {'id': '1'}}]}),
                get_note_all_comments=AsyncMock(side_effect=TimeoutError('private details must not be emitted')))
            store = SimpleNamespace(update_weibo_note=AsyncMock(), batch_update_weibo_note_comments=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(ENABLE_GET_COMMENTS=True),
                    store, ContextVar('keyword'), lambda cards: cards,
                    SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual(store.update_weibo_note.await_count, 1)
            self.assertTrue(any(e['kind'] == 'warning' and e['code'] == 'comments_skipped' and e['reason'] == 'comments_timeout' for e in events(output)))
            self.assertNotIn('private details', output.getvalue())
        asyncio.run(run())

    def test_weibo_fatal_restriction_during_comments_stops_immediately(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(return_value={'cards': [{'mblog': {'id': '1'}}, {'mblog': {'id': '2'}}]}),
                get_note_all_comments=AsyncMock(side_effect=CollectorStageError('platform_restricted')))
            store = SimpleNamespace(update_weibo_note=AsyncMock(), batch_update_weibo_note_comments=AsyncMock())
            with contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaises(CollectorStageError) as failure:
                    await search_weibo(SimpleNamespace(wb_client=client), configuration(CRAWLER_MAX_NOTES_COUNT=2, ENABLE_GET_COMMENTS=True),
                        store, ContextVar('keyword'), lambda cards: cards,
                        SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual(failure.exception.collector_code, 'platform_restricted')
            self.assertEqual(store.update_weibo_note.await_count, 2)
            self.assertEqual(client.get_note_all_comments.await_count, 1)
        asyncio.run(run())

    def test_weibo_comment_timeout_does_not_truncate_requested_text_count(self):
        async def run():
            rows = [{'mblog': {'id': str(i)}} for i in range(9)]
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(return_value={'cards': rows}),
                get_note_all_comments=AsyncMock(side_effect=TimeoutError()))
            store = SimpleNamespace(update_weibo_note=AsyncMock(), batch_update_weibo_note_comments=AsyncMock())
            async def fail_comments(**kwargs):
                self.assertEqual(store.update_weibo_note.await_count, 5)
                raise TimeoutError()
            client.get_note_all_comments.side_effect = fail_comments
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(CRAWLER_MAX_NOTES_COUNT=5, ENABLE_GET_COMMENTS=True), store,
                    ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual(store.update_weibo_note.await_count, 5)
            self.assertEqual(client.get_note_all_comments.await_count, 5)
            self.assertEqual([call.args[0]['mblog']['id'] for call in store.update_weibo_note.await_args_list], ['0', '1', '2', '3', '4'])
            self.assertTrue(any(e['kind'] == 'warning' and e['code'] == 'comments_skipped' for e in events(output)))
        asyncio.run(run())

    def test_weibo_skips_zero_comment_posts_and_deduplicates_across_keywords(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(side_effect=[
                {'cards': [{'mblog': {'id': 'a', 'comments_count': 0}}, {'mblog': {'id': 'b', 'comments_count': 2}}]},
                CollectorStageError('search_exhausted'),
                {'cards': [{'mblog': {'id': 'b', 'comments_count': 2}}, {'mblog': {'id': 'c', 'comments_count': '0'}}]},
                CollectorStageError('search_exhausted'),
            ]), get_note_all_comments=AsyncMock())
            store = SimpleNamespace(update_weibo_note=AsyncMock(), batch_update_weibo_note_comments=AsyncMock())
            with contextlib.redirect_stdout(io.StringIO()):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(KEYWORDS='k1,k2', CRAWLER_MAX_NOTES_COUNT=0, ENABLE_GET_COMMENTS=True),
                    store, ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual([call.args[0]['mblog']['id'] for call in store.update_weibo_note.await_args_list], ['a', 'b', 'c'])
            client.get_note_all_comments.assert_awaited_once()
            self.assertEqual(client.get_note_all_comments.await_args.kwargs['note_id'], 'b')
        asyncio.run(run())

    def test_weibo_realtime_stops_early_after_two_older_pages_and_continues_next_keyword(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(side_effect=[
                {'cards': [{'mblog': {'id': 'k1-new', 'created_at': '2026-06-01'}}]},
                {'cards': [{'mblog': {'id': 'k1-old1', 'created_at': '2025-12-01'}}]},
                {'cards': [{'mblog': {'id': 'k1-old2', 'created_at': '2025-11-01'}}]},
                {'cards': [{'mblog': {'id': 'k2-new', 'created_at': '2026-07-01'}}]},
                CollectorStageError('search_exhausted'),
            ]))
            store = SimpleNamespace(update_weibo_note=AsyncMock())
            output = io.StringIO()
            with patch.dict('os.environ', {'OPINION_START_DATE': '2026-01-01', 'OPINION_UNLIMITED_NOTES': '1'}), contextlib.redirect_stdout(output):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(KEYWORDS='k1,k2', CRAWLER_MAX_NOTES_COUNT=0),
                    store, ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual([call.args[0]['mblog']['id'] for call in store.update_weibo_note.await_args_list], ['k1-new', 'k2-new'])
            self.assertTrue(any(e['kind'] == 'warning' and e['code'] == 'date_cutoff_reached' and e['keyword'] == 'k1' for e in events(output)))
        asyncio.run(run())

    def test_weibo_non_fatal_keyword_error_warns_and_continues_next_keyword(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(side_effect=[
                {'cards': [{'mblog': {'id': 'p1'}}]},
                CollectorStageError('search_unavailable'),
                {'cards': [{'mblog': {'id': 'p2'}}]},
                CollectorStageError('search_exhausted'),
            ]))
            store = SimpleNamespace(update_weibo_note=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(KEYWORDS='k1,k2', CRAWLER_MAX_NOTES_COUNT=0),
                    store, ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual([call.args[0]['mblog']['id'] for call in store.update_weibo_note.await_args_list], ['p1', 'p2'])
            self.assertTrue(any(e['kind'] == 'warning' and e['code'] == 'keyword_skipped' and e['keyword'] == 'k1' for e in events(output)))
        asyncio.run(run())

    def test_weibo_unlimited_comments_paginates_until_end_and_stops_on_exhausted(self):
        async def run():
            client = SimpleNamespace(get_note_comments=AsyncMock(side_effect=[
                {'data': [{'id': 'c1'}, {'id': 'c2'}], 'max_id': 100, 'max_id_type': 0},
                {'data': [{'id': 'c3'}], 'max_id': 200, 'max_id_type': 0},
                CollectorStageError('search_exhausted'),
            ]))
            store = SimpleNamespace(batch_update_weibo_note_comments=AsyncMock())
            with patch.dict('os.environ', {'OPINION_UNLIMITED_COMMENTS': '1'}):
                result = await weibo_first_level_comments(client, 'n1', configuration(ENABLE_GET_COMMENTS=True, CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES=0), store, sleep=no_sleep)
            self.assertEqual([item['id'] for item in result], ['c1', 'c2', 'c3'])
            self.assertEqual(store.batch_update_weibo_note_comments.await_count, 2)
        asyncio.run(run())

    def test_douyin_unlimited_notes_and_comments_paginate_until_has_more_zero(self):
        async def run():
            client = SimpleNamespace(
                search_info_by_keyword=AsyncMock(side_effect=[
                    {'status_code': 0, 'data': [{'aweme_info': {'aweme_id': 'd1'}}], 'has_more': 1},
                    {'status_code': 0, 'data': [{'aweme_info': {'aweme_id': 'd2'}}], 'has_more': 0},
                ]),
                get_aweme_comments=AsyncMock(side_effect=[
                    {'comments': [{'cid': 'dc1'}], 'has_more': 1, 'cursor': 20},
                    {'comments': [{'cid': 'dc2'}], 'has_more': 0, 'cursor': 40},
                    {'comments': [{'cid': 'dc3'}], 'has_more': 0, 'cursor': 20},
                ]),
            )
            store = SimpleNamespace(update_douyin_aweme=AsyncMock(), batch_update_dy_aweme_comments=AsyncMock())
            with patch.dict('os.environ', {'OPINION_UNLIMITED_NOTES': '1', 'OPINION_UNLIMITED_COMMENTS': '1'}), contextlib.redirect_stdout(io.StringIO()):
                await search_douyin(SimpleNamespace(dy_client=client), configuration(CRAWLER_MAX_NOTES_COUNT=0, ENABLE_GET_COMMENTS=True, CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES=0),
                    store, ContextVar('keyword'), ContextVar('request'), lambda value: value, sleep=no_sleep)
            self.assertEqual(store.update_douyin_aweme.await_count, 2)
            self.assertEqual(store.batch_update_dy_aweme_comments.await_count, 3)
        asyncio.run(run())

    def test_weibo_date_search_uses_realtime_and_waits_between_filtered_pages(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(side_effect=[
                {'cards': [{'mblog': {'id': 'old', 'created_at': '2025-01-01'}}]},
                {'cards': [{'mblog': {'id': 'new', 'created_at': '2026-01-02'}}]}]))
            store = SimpleNamespace(update_weibo_note=AsyncMock())
            sleep = AsyncMock()
            with patch.dict('os.environ', {'OPINION_START_DATE': '2026-01-01'}), contextlib.redirect_stdout(io.StringIO()):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(), store,
                    ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=sleep)
            self.assertEqual(client.get_note_by_keyword.await_count, 2)
            self.assertEqual(client.get_note_by_keyword.await_args.kwargs['search_type'], 2)
            self.assertEqual(store.update_weibo_note.await_args.args[0]['mblog']['id'], 'new')
            self.assertGreaterEqual(sleep.await_count, 2)
        asyncio.run(run())

    def test_weibo_fetches_more_pages_when_first_page_contains_fewer_than_limit(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(side_effect=[{'cards': [{'mblog': {'id': str(i)}} for i in range(2)]}, {'cards': [{'mblog': {'id': str(i)}} for i in range(2, 6)]}]))
            store = SimpleNamespace(update_weibo_note=AsyncMock())
            with contextlib.redirect_stdout(io.StringIO()):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(CRAWLER_MAX_NOTES_COUNT=5), store,
                    ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual(store.update_weibo_note.await_count, 5)
            self.assertEqual(client.get_note_by_keyword.await_count, 2)
        asyncio.run(run())

    def test_tieba_fetches_and_stores_only_requested_detail(self):
        async def run():
            rows = [SimpleNamespace(note_id=str(i)) for i in range(20)]
            client = SimpleNamespace(get_notes_by_keyword=AsyncMock(return_value=rows),
                get_note_by_id=AsyncMock(return_value=rows[0]))
            store = SimpleNamespace(update_tieba_note=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                await search_tieba(SimpleNamespace(tieba_client=client), configuration(), store, ContextVar('keyword'),
                    SimpleNamespace(TIME_DESC=1), SimpleNamespace(FIXED_THREAD=0), sleep=no_sleep)
            client.get_note_by_id.assert_awaited_once_with('0')
            store.update_tieba_note.assert_awaited_once_with(rows[0])
            self.assertTrue(any(e['kind'] == 'result_saved' and e['count'] == 1 for e in events(output)))
        asyncio.run(run())

    def test_tieba_limit_above_page_size_fetches_the_last_partial_page(self):
        async def run():
            first = [SimpleNamespace(note_id=str(i)) for i in range(20)]
            second = [SimpleNamespace(note_id=str(i)) for i in range(20, 40)]
            client = SimpleNamespace(get_notes_by_keyword=AsyncMock(side_effect=[first, second]),
                get_note_by_id=AsyncMock(side_effect=lambda note_id: SimpleNamespace(note_id=note_id)))
            store = SimpleNamespace(update_tieba_note=AsyncMock())
            with contextlib.redirect_stdout(io.StringIO()):
                await search_tieba(SimpleNamespace(tieba_client=client), configuration(CRAWLER_MAX_NOTES_COUNT=21),
                    store, ContextVar('keyword'), SimpleNamespace(TIME_DESC=1), SimpleNamespace(FIXED_THREAD=0), sleep=no_sleep)
            self.assertEqual(client.get_notes_by_keyword.await_count, 2)
            self.assertEqual(client.get_note_by_id.await_count, 21)
            self.assertEqual(store.update_tieba_note.await_count, 21)
        asyncio.run(run())

    def test_weibo_malformed_cards_are_not_an_empty_success(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(return_value={'unexpected': []}))
            with contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaises(CollectorStageError) as failure:
                    await search_weibo(SimpleNamespace(wb_client=client), configuration(), SimpleNamespace(),
                        ContextVar('keyword'), lambda cards: cards,
                        SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual(failure.exception.collector_code, 'search_invalid_response')
        asyncio.run(run())

    def test_tieba_comment_api_failure_emits_warning_and_preserves_text(self):
        async def run():
            detail = SimpleNamespace(note_id='1', total_replay_page=1)
            client = SimpleNamespace(get_notes_by_keyword=AsyncMock(return_value=[detail]),
                get_note_by_id=AsyncMock(return_value=detail),
                _get_pc_page_data=AsyncMock(side_effect=TimeoutError('private network body')))
            store = SimpleNamespace(update_tieba_note=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                await search_tieba(SimpleNamespace(tieba_client=client), configuration(ENABLE_GET_COMMENTS=True),
                    store, ContextVar('keyword'), SimpleNamespace(TIME_DESC=1), SimpleNamespace(FIXED_THREAD=0), sleep=no_sleep)
            self.assertEqual(store.update_tieba_note.await_count, 1)
            self.assertTrue(any(e['kind'] == 'warning' and e['code'] == 'comments_skipped' and e['reason'] == 'comments_timeout' for e in events(output)))
            self.assertNotIn('private network body', output.getvalue())
        asyncio.run(run())

    def test_tieba_comments_are_first_level_deduplicated_and_bounded(self):
        async def run():
            first = SimpleNamespace(comment_id='first')
            second = SimpleNamespace(comment_id='second')
            detail = SimpleNamespace(note_id='1', total_replay_page=100)
            client = SimpleNamespace(_get_pc_page_data=AsyncMock(return_value={}),
                _page_extractor=SimpleNamespace(extract_tieba_note_parent_comments_from_api=lambda *a, **kw: [first, first, second]))
            store = SimpleNamespace(batch_update_tieba_note_comments=AsyncMock())
            result = await tieba_first_level_comments(client, detail,
                configuration(CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES=1), store, sleep=no_sleep)
            self.assertEqual(result, [first])
            self.assertEqual(client._get_pc_page_data.await_count, 1)
            store.batch_update_tieba_note_comments.assert_awaited_once_with('1', [first])
        asyncio.run(run())

    def test_browser_launch_uses_installed_chromium_and_matching_platform_profile(self):
        async def run():
            with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {'OPINION_PROFILE_DIR': directory}):
                for name, platform in [('WeiboCrawler', 'wb'), ('TieBaCrawler', 'tieba')]:
                    chromium = SimpleNamespace(launch_persistent_context=AsyncMock(return_value='context'))
                    crawler = type(name, (), {})()
                    self.assertEqual(await launch_dedicated_browser(crawler, chromium, None, headless=False), 'context')
                    args, kwargs = chromium.launch_persistent_context.await_args
                    self.assertEqual(Path(args[0]), Path(directory) / platform)
                    self.assertNotIn('channel', kwargs)
                    self.assertFalse(kwargs['headless'])
        import os
        asyncio.run(run())

    def test_tieba_unlimited_notes_and_comments_paginate_until_empty(self):
        async def run():
            d1 = SimpleNamespace(note_id='t1', total_replay_page=2)
            d2 = SimpleNamespace(note_id='t2', total_replay_page=0)
            c1 = SimpleNamespace(comment_id='tc1')
            c2 = SimpleNamespace(comment_id='tc2')
            client = SimpleNamespace(
                get_notes_by_keyword=AsyncMock(side_effect=[[d1], [d2], []]),
                get_note_by_id=AsyncMock(side_effect=[d1, d2]),
                _get_pc_page_data=AsyncMock(side_effect=[{'page': 1}, {'page': 2}]),
                _page_extractor=SimpleNamespace(extract_tieba_note_parent_comments_from_api=lambda resp, note_detail: [c1] if resp['page'] == 1 else [c2]),
            )
            store = SimpleNamespace(update_tieba_note=AsyncMock(), batch_update_tieba_note_comments=AsyncMock())
            with patch.dict('os.environ', {'OPINION_UNLIMITED_NOTES': '1', 'OPINION_UNLIMITED_COMMENTS': '1'}), contextlib.redirect_stdout(io.StringIO()):
                await search_tieba(SimpleNamespace(tieba_client=client), configuration(CRAWLER_MAX_NOTES_COUNT=0, ENABLE_GET_COMMENTS=True, CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES=0),
                    store, ContextVar('keyword'), SimpleNamespace(TIME_DESC=1), SimpleNamespace(FIXED_THREAD=0), sleep=no_sleep)
            self.assertEqual(store.update_tieba_note.await_count, 2)
            self.assertEqual(store.batch_update_tieba_note_comments.await_count, 2)
        asyncio.run(run())

    def test_weibo_smart_request_exhausts_without_retrying_ok_zero_empty(self):
        async def run():
            import sys
            calls = 0
            class FakeResponse:
                status_code = 200
                def json(self):
                    return {'ok': 0, 'msg': ''}
            class FakeHttpClient:
                async def __aenter__(self):
                    return self
                async def __aexit__(self, *args):
                    return False
                async def request(self, *args, **kwargs):
                    nonlocal calls
                    calls += 1
                    return FakeResponse()
            fake_httpx_util = SimpleNamespace(make_async_client=lambda proxy=None: FakeHttpClient())
            fake_tools = SimpleNamespace(httpx_util=fake_httpx_util)
            client = SimpleNamespace(proxy=None, timeout=10, _refresh_proxy_if_expired=AsyncMock(), _host='https://m.weibo.cn')
            with patch.dict(sys.modules, {'tools': fake_tools, 'tools.httpx_util': fake_httpx_util}):
                with self.assertRaises(CollectorStageError) as failure:
                    await weibo_smart_request(client, 'GET', 'https://m.weibo.cn/api/container/getIndex')
            self.assertEqual(failure.exception.collector_code, 'search_exhausted')
            self.assertEqual(calls, 1)
        asyncio.run(run())

    def test_strict_region_filters_unrelated_posts_and_stops_after_two_irrelevant_pages(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(side_effect=[
                {'cards': [
                    {'mblog': {'id': 'local-1', 'text': '夏津县苏留庄补贴发放公示'}},
                    {'mblog': {'id': 'noise-1', 'text': '#今日辟谣# 海南万宁与北京警方通报'}},
                ]},
                {'cards': [{'mblog': {'id': 'noise-2', 'text': '全国通用社保卡谣言辟谣'}}]},
                {'cards': [{'mblog': {'id': 'noise-3', 'text': '外省拆迁律师科普广告'}}]},
                {'cards': [{'mblog': {'id': 'should-not-reach', 'text': '夏津晚到的测试'}}]},
            ]))
            store = SimpleNamespace(update_weibo_note=AsyncMock())
            output = io.StringIO()
            with patch.dict('os.environ', {'OPINION_STRICT_REGION': '1', 'OPINION_REGION': '夏津', 'OPINION_UNLIMITED_NOTES': '1'}), contextlib.redirect_stdout(output):
                await search_weibo(SimpleNamespace(wb_client=client), configuration(KEYWORDS='夏津 补贴', CRAWLER_MAX_NOTES_COUNT=0),
                    store, ContextVar('keyword'), lambda cards: cards, SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual([call.args[0]['mblog']['id'] for call in store.update_weibo_note.await_args_list], ['local-1'])
            self.assertEqual(client.get_note_by_keyword.await_count, 3)
            self.assertTrue(any(e['kind'] == 'warning' and e['code'] == 'irrelevant_pages_reached' for e in events(output)))
        asyncio.run(run())

    def test_tieba_forum_scan_and_strict_region_skip_irrelevant_before_detail(self):
        async def run():
            forum_row = SimpleNamespace(note_id='bar-1', title='村里合作医疗补贴怎么领', desc='聊聊今年补贴', tieba_name='夏津吧', publish_time='')
            spam_row = SimpleNamespace(note_id='spam-1', title='辽宁拆迁怎么补偿', desc='沈阳律师', tieba_name='公义瞭望吧', publish_time='')
            local_search_row = SimpleNamespace(note_id='local-2', title='郑保屯镇村务咨询', desc='请问进展', tieba_name='德州吧', publish_time='')
            client = SimpleNamespace(
                get_notes_by_tieba_name=AsyncMock(side_effect=[[forum_row], []]),
                get_notes_by_keyword=AsyncMock(side_effect=[[spam_row, local_search_row], []]),
                get_note_by_id=AsyncMock(side_effect=lambda nid: forum_row if nid == 'bar-1' else local_search_row),
            )
            store = SimpleNamespace(update_tieba_note=AsyncMock())
            with patch.dict('os.environ', {'OPINION_STRICT_REGION': '1', 'OPINION_REGION': '夏津', 'OPINION_TIEBA_FORUM_SCAN': '1', 'OPINION_UNLIMITED_NOTES': '1'}), contextlib.redirect_stdout(io.StringIO()):
                await search_tieba(SimpleNamespace(tieba_client=client), configuration(KEYWORDS='夏津 补贴', CRAWLER_MAX_NOTES_COUNT=0),
                    store, ContextVar('keyword'), SimpleNamespace(TIME_DESC=1), SimpleNamespace(FIXED_THREAD=0), sleep=no_sleep)
            self.assertEqual([call.args[0].note_id for call in store.update_tieba_note.await_args_list], ['bar-1', 'local-2'])
            self.assertEqual(client.get_note_by_id.await_count, 2)
            self.assertEqual(client.get_notes_by_tieba_name.await_args_list[0].kwargs, {'tieba_name': '夏津', 'page_num': 0})
            self.assertEqual(client.get_notes_by_tieba_name.await_args_list[1].kwargs, {'tieba_name': '夏津', 'page_num': 30})
        asyncio.run(run())

    def test_network_timeout_is_bounded_and_does_not_emit_exception_payload(self):
        async def run():
            async def stalled():
                await asyncio.sleep(100)
            with self.assertRaises(CollectorStageError) as failure:
                await bounded_call(stalled(), timeout=0.001)
            self.assertEqual(failure.exception.collector_code, 'search_timeout')
        asyncio.run(run())


if __name__ == '__main__':
    unittest.main()

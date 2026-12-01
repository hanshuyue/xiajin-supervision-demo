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
                               search_douyin, search_weibo, search_tieba, tieba_first_level_comments)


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

    def test_comment_failure_preserves_saved_text_and_is_reported(self):
        async def run():
            client = SimpleNamespace(get_note_by_keyword=AsyncMock(return_value={'cards': [{'mblog': {'id': '1'}}]}),
                get_note_all_comments=AsyncMock(side_effect=TimeoutError('private details must not be emitted')))
            store = SimpleNamespace(update_weibo_note=AsyncMock(), batch_update_weibo_note_comments=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                with self.assertRaises(CollectorStageError) as failure:
                    await search_weibo(SimpleNamespace(wb_client=client), configuration(ENABLE_GET_COMMENTS=True),
                        store, ContextVar('keyword'), lambda cards: cards,
                        SimpleNamespace(DEFAULT=1, REAL_TIME=2, POPULAR=3, VIDEO=4), sleep=no_sleep)
            self.assertEqual(store.update_weibo_note.await_count, 1)
            self.assertEqual(failure.exception.collector_code, 'comments_timeout')
            self.assertTrue(any(e['kind'] == 'item_failed' and e['stage'] == 'comments' for e in events(output)))
            self.assertNotIn('private details', output.getvalue())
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

    def test_tieba_comment_api_failure_is_not_swallowed_after_text_is_saved(self):
        async def run():
            detail = SimpleNamespace(note_id='1', total_replay_page=1)
            client = SimpleNamespace(get_notes_by_keyword=AsyncMock(return_value=[detail]),
                get_note_by_id=AsyncMock(return_value=detail),
                _get_pc_page_data=AsyncMock(side_effect=TimeoutError('private network body')))
            store = SimpleNamespace(update_tieba_note=AsyncMock())
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                with self.assertRaises(CollectorStageError) as failure:
                    await search_tieba(SimpleNamespace(tieba_client=client), configuration(ENABLE_GET_COMMENTS=True),
                        store, ContextVar('keyword'), SimpleNamespace(TIME_DESC=1), SimpleNamespace(FIXED_THREAD=0), sleep=no_sleep)
            self.assertEqual(store.update_tieba_note.await_count, 1)
            self.assertEqual(failure.exception.collector_code, 'comments_timeout')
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

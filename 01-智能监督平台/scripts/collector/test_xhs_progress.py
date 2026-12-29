import asyncio
import unittest
from types import SimpleNamespace
from xhs_progress import instrument_xhs


class XhsProgressTests(unittest.TestCase):
    def test_first_note_is_saved_while_later_detail_is_still_running_and_is_not_duplicated(self):
        async def run():
            stored, events = [], []
            second_started = asyncio.Event()
            release = asyncio.Event()
            class Crawler:
                async def get_note_detail_async_task(self, note_id, source, token, semaphore):
                    if note_id == 'two':
                        second_started.set()
                        await release.wait()
                    return {'note_id': note_id, 'desc': 'body'}
                async def get_comments(self, *args):
                    pass
            async def save(note):
                stored.append(note['note_id'])
            async def save_comments(*args):
                pass
            store = SimpleNamespace(update_xhs_note=save, batch_update_xhs_note_comments=save_comments)
            instrument_xhs(Crawler, store, lambda kind, **fields: events.append((kind, fields)), lambda exc: 'engine_error')
            crawler, sem = Crawler(), asyncio.Semaphore(1)
            one = asyncio.create_task(crawler.get_note_detail_async_task('one', '', '', sem))
            two = asyncio.create_task(crawler.get_note_detail_async_task('two', '', '', sem))
            await second_started.wait()
            self.assertEqual(stored, ['one'])
            release.set()
            notes = await asyncio.gather(one, two)
            for note in notes:
                await store.update_xhs_note(note)
            self.assertEqual(stored, ['one', 'two'])
            self.assertEqual([fields['count'] for kind, fields in events if kind == 'result_saved'], [1, 2])
        asyncio.run(run())

    def test_detail_timeout_does_not_include_time_waiting_in_the_queue(self):
        async def run():
            class Crawler:
                async def get_note_detail_async_task(self, note_id, source, token, semaphore):
                    await asyncio.sleep(0.02)
                    return {'note_id': note_id}
                async def get_comments(self, *args):
                    pass
            async def save(*args):
                pass
            store = SimpleNamespace(update_xhs_note=save, batch_update_xhs_note_comments=save)
            events = []
            instrument_xhs(Crawler, store, lambda kind, **fields: events.append((kind, fields)), lambda exc: 'engine_error', timeout=0.035)
            crawler, sem = Crawler(), asyncio.Semaphore(1)
            results = await asyncio.gather(*(crawler.get_note_detail_async_task(str(i), '', '', sem) for i in range(3)))
            self.assertTrue(all(results))
            self.assertFalse(any(kind == 'error' for kind, fields in events))
        asyncio.run(run())

    def test_comment_failure_keeps_already_saved_note_and_reports_the_stage(self):
        async def run():
            notes, events = [], []
            class Crawler:
                async def get_note_detail_async_task(self, note_id, *args):
                    return {'note_id': note_id}
                async def get_comments(self, *args):
                    raise TimeoutError('private details must not enter progress')
            async def save(note):
                notes.append(note)
            async def save_comments(*args):
                pass
            store = SimpleNamespace(update_xhs_note=save, batch_update_xhs_note_comments=save_comments)
            instrument_xhs(Crawler, store, lambda kind, **fields: events.append((kind, fields)), lambda exc: 'engine_error')
            crawler = Crawler()
            await crawler.get_note_detail_async_task('one', '', '', asyncio.Semaphore(1))
            await crawler.get_comments('one', '', asyncio.Semaphore(1))
            self.assertEqual(len(notes), 1)
            self.assertIn(('error', {'code': 'comments_timeout'}), events)
            self.assertNotIn('private details', repr(events))
        asyncio.run(run())


    def test_irrelevant_note_is_not_saved_and_its_comments_are_skipped(self):
        async def run():
            notes, comments_called, events = [], [], []
            stats = {'saved': 0, 'irrelevant': 0, 'excluded_date': 0}
            class Crawler:
                async def get_note_detail_async_task(self, note_id, *args):
                    return {'note_id': note_id, 'title': '少女内衣盲盒' if note_id == 'ad' else '夏津村务公示', 'desc': ''}
                async def get_comments(self, note_id, *args):
                    comments_called.append(note_id)
            async def save(note):
                notes.append(note['note_id'])
            async def save_comments(*args):
                pass
            store = SimpleNamespace(update_xhs_note=save, batch_update_xhs_note_comments=save_comments)
            instrument_xhs(Crawler, store, lambda kind, **fields: events.append((kind, fields)), lambda exc: 'engine_error',
                relevance_matcher=lambda n: '夏津' in (n.get('title') or ''), page_stats=stats)
            crawler = Crawler()
            await crawler.get_note_detail_async_task('ad', '', '', asyncio.Semaphore(1))
            await crawler.get_note_detail_async_task('local', '', '', asyncio.Semaphore(1))
            await crawler.get_comments('ad', '', asyncio.Semaphore(1))
            await crawler.get_comments('local', '', asyncio.Semaphore(1))
            self.assertEqual(notes, ['local'])
            self.assertEqual(comments_called, ['local'])
            self.assertEqual(stats['saved'], 1)
            self.assertEqual(stats['irrelevant'], 1)
        asyncio.run(run())

    def test_in_page_irrelevant_streak_and_keyword_limit_short_circuit_details(self):
        async def run():
            fetched, saved, events = [], [], []
            stats = {'keyword': '夏津 廉政教育', 'page': 1, 'saved': 0, 'keyword_saved': 0, 'keyword_limit': None, 'irrelevant': 0, 'consecutive_irrelevant': 0, 'page_short_circuited': False, 'excluded_date': 0}
            class Crawler:
                async def get_note_detail_async_task(self, note_id, *args):
                    fetched.append(note_id)
                    return {'note_id': note_id, 'title': '无关内容', 'desc': ''}
                async def get_comments(self, *args):
                    pass
            async def save(note):
                saved.append(note['note_id'])
            async def save_comments(*args):
                pass
            store = SimpleNamespace(update_xhs_note=save, batch_update_xhs_note_comments=save_comments)
            instrument_xhs(Crawler, store, lambda kind, **fields: events.append((kind, fields)), lambda exc: 'engine_error',
                relevance_matcher=lambda n: '夏津' in (n.get('title') or ''), page_stats=stats, in_page_irrelevant_limit=6)
            crawler, sem = Crawler(), asyncio.Semaphore(1)
            for i in range(10):
                await crawler.get_note_detail_async_task(f'n{i}', '', '', sem)
            self.assertEqual(len(fetched), 6)
            self.assertTrue(stats['page_short_circuited'])
            self.assertTrue(any(kind == 'warning' and fields.get('code') == 'in_page_irrelevant_stopped' for kind, fields in events))

            # Quota short-circuit test
            fetched.clear()
            stats.update({'saved': 0, 'keyword_saved': 0, 'keyword_limit': 2, 'consecutive_irrelevant': 0, 'page_short_circuited': False})
            class RelevantCrawler:
                async def get_note_detail_async_task(self, note_id, *args):
                    fetched.append(note_id)
                    return {'note_id': note_id, 'title': f'夏津正文 {note_id}', 'desc': ''}
                async def get_comments(self, *args):
                    pass
            store2 = SimpleNamespace(update_xhs_note=save, batch_update_xhs_note_comments=save_comments)
            instrument_xhs(RelevantCrawler, store2, lambda kind, **fields: events.append((kind, fields)), lambda exc: 'engine_error',
                relevance_matcher=lambda n: '夏津' in (n.get('title') or ''), page_stats=stats)
            rc = RelevantCrawler()
            for i in range(5):
                await rc.get_note_detail_async_task(f'r{i}', '', '', sem)
            self.assertEqual(fetched, ['r0', 'r1'])
        asyncio.run(run())


if __name__ == '__main__':
    unittest.main()

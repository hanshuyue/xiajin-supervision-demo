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


if __name__ == '__main__':
    unittest.main()

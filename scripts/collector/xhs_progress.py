"""Publish each XHS note as soon as its detail is available, before batch comments.

The independently installed collector continues to provide all platform requests
and record normalization. These hooks only control work bounds and local progress.
"""
import asyncio


def instrument_xhs(crawler_class, store, emit, classify, timeout=45):
    original_detail = crawler_class.get_note_detail_async_task
    original_comments = crawler_class.get_comments
    original_note = store.update_xhs_note
    original_comment_batch = store.batch_update_xhs_note_comments
    saved = set()
    comment_ids = set()
    started_details = 0
    started_comments = 0

    async def save_note_once(note):
        note_id = note.get('note_id')
        if note_id and note_id not in saved:
            await original_note(note)
            saved.add(note_id)
            emit('result_saved', platform='xhs', count=len(saved), comments=len(comment_ids))

    async def save_comments(note_id, comments):
        await original_comment_batch(note_id, comments)
        comment_ids.update((note_id, item.get('id')) for item in comments if item.get('id'))
        emit('result_saved', platform='xhs', count=len(saved), comments=len(comment_ids))

    async def detail(crawler, note_id, xsec_source, xsec_token, semaphore):
        nonlocal started_details
        # Apply the timeout after the shared queue, not while other notes own it.
        async with semaphore:
            started_details += 1
            emit('stage', platform='xhs', stage='detail', index=started_details)
            try:
                note = await asyncio.wait_for(original_detail(crawler, note_id, xsec_source, xsec_token, asyncio.Semaphore(1)), timeout)
            except Exception as exc:
                code = 'detail_timeout' if isinstance(exc, asyncio.TimeoutError) else classify(exc)
                emit('error', code=code)
                if code in ('browser_closed', 'platform_restricted'):
                    raise
                return None
            if note:
                await save_note_once(note)
            else:
                emit('error', code='detail_unavailable')
            return note

    async def comments(crawler, note_id, xsec_token, semaphore):
        nonlocal started_comments
        async with semaphore:
            started_comments += 1
            emit('stage', platform='xhs', stage='comments', index=started_comments, total=len(saved))
            try:
                return await asyncio.wait_for(original_comments(crawler, note_id, xsec_token, asyncio.Semaphore(1)), timeout)
            except Exception as exc:
                code = 'comments_timeout' if isinstance(exc, asyncio.TimeoutError) else classify(exc)
                emit('error', code=code)
                if code in ('browser_closed', 'platform_restricted'):
                    raise
                return None

    store.update_xhs_note = save_note_once
    store.batch_update_xhs_note_comments = save_comments
    crawler_class.get_note_detail_async_task = detail
    crawler_class.get_comments = comments


def install_xhs_progress(emit, classify):
    from media_platform.xhs.core import XiaoHongShuCrawler
    from store import xhs
    instrument_xhs(XiaoHongShuCrawler, xhs, emit, classify)

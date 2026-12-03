"""Publish each XHS note as soon as its detail is available, before batch comments.

The independently installed collector continues to provide all platform requests
and record normalization. These hooks control work bounds, local progress,
in-page early-stop to avoid unnecessary detail bursts, and soft failures.
"""
import asyncio
import os
import random

FATAL_CODES = frozenset({'browser_closed', 'platform_restricted', 'login_required', 'profile_busy'})
DEFAULT_IN_PAGE_IRRELEVANT_LIMIT = 6


def _xhs_note_text(note):
    if not isinstance(note, dict):
        return ''
    parts = [note.get('title') or '', note.get('desc') or '']
    for tag in note.get('tag_list') or []:
        if isinstance(tag, dict) and tag.get('name'):
            parts.append(str(tag['name']))
        elif isinstance(tag, str):
            parts.append(tag)
    return ' '.join(str(p) for p in parts if p)


def instrument_xhs(
    crawler_class,
    store,
    emit,
    classify,
    timeout=45,
    *,
    comment_timeout=...,
    soft_failures=False,
    date_matcher=None,
    relevance_matcher=None,
    page_stats=None,
    in_page_irrelevant_limit=DEFAULT_IN_PAGE_IRRELEVANT_LIMIT,
    extra_jitter=0.0,
):
    original_detail = crawler_class.get_note_detail_async_task
    original_comments = crawler_class.get_comments
    original_note = store.update_xhs_note
    original_comment_batch = store.batch_update_xhs_note_comments
    effective_comment_timeout = timeout if comment_timeout is ... else comment_timeout
    saved = set()
    skipped_notes = set()
    comment_ids = set()
    started_details = 0
    started_comments = 0

    async def save_note_once(note):
        note_id = note.get('note_id')
        if not note_id or note_id in saved or note_id in skipped_notes:
            return
        if date_matcher is not None and not date_matcher(note.get('time')):
            skipped_notes.add(note_id)
            if page_stats is not None:
                page_stats['excluded_date'] = page_stats.get('excluded_date', 0) + 1
            return
        if relevance_matcher is not None and not relevance_matcher(note):
            skipped_notes.add(note_id)
            if page_stats is not None:
                page_stats['irrelevant'] = page_stats.get('irrelevant', 0) + 1
                page_stats['consecutive_irrelevant'] = page_stats.get('consecutive_irrelevant', 0) + 1
            return
        await original_note(note)
        saved.add(note_id)
        if page_stats is not None:
            page_stats['saved'] = page_stats.get('saved', 0) + 1
            page_stats['keyword_saved'] = page_stats.get('keyword_saved', 0) + 1
            page_stats['consecutive_irrelevant'] = 0
        emit('result_saved', platform='xhs', count=len(saved), comments=len(comment_ids))

    async def save_comments(note_id, comments):
        await original_comment_batch(note_id, comments)
        comment_ids.update((note_id, item.get('id')) for item in comments if item.get('id'))
        emit('result_saved', platform='xhs', count=len(saved), comments=len(comment_ids))

    async def detail(crawler, note_id, xsec_source, xsec_token, semaphore):
        nonlocal started_details
        # Apply the timeout after the shared queue, not while other notes own it.
        async with semaphore:
            if page_stats is not None:
                limit = page_stats.get('keyword_limit')
                if isinstance(limit, int) and limit > 0 and page_stats.get('keyword_saved', 0) >= limit:
                    skipped_notes.add(note_id)
                    return None
                if (
                    relevance_matcher is not None
                    and in_page_irrelevant_limit > 0
                    and page_stats.get('consecutive_irrelevant', 0) >= in_page_irrelevant_limit
                ):
                    skipped_notes.add(note_id)
                    if not page_stats.get('page_short_circuited'):
                        page_stats['page_short_circuited'] = True
                        emit(
                            'warning',
                            platform='xhs',
                            code='in_page_irrelevant_stopped',
                            keyword=page_stats.get('keyword', ''),
                            index=page_stats.get('page', 0),
                        )
                    return None
            started_details += 1
            emit('stage', platform='xhs', stage='detail', index=started_details)
            try:
                note = await asyncio.wait_for(original_detail(crawler, note_id, xsec_source, xsec_token, asyncio.Semaphore(1)), timeout)
            except Exception as exc:
                code = 'detail_timeout' if isinstance(exc, asyncio.TimeoutError) else classify(exc)
                if code in FATAL_CODES:
                    emit('error', code=code)
                    raise
                if soft_failures:
                    emit('warning', platform='xhs', code='detail_skipped', index=started_details, reason=code)
                else:
                    emit('error', code=code)
                return None
            if note:
                await save_note_once(note)
            else:
                if soft_failures:
                    emit('warning', platform='xhs', code='detail_skipped', index=started_details, reason='detail_unavailable')
                else:
                    emit('error', code='detail_unavailable')
            if extra_jitter > 0:
                await asyncio.sleep(random.uniform(0.3, extra_jitter))
            return note

    async def comments(crawler, note_id, xsec_token, semaphore):
        nonlocal started_comments
        if note_id in skipped_notes:
            return None
        async with semaphore:
            started_comments += 1
            emit('stage', platform='xhs', stage='comments', index=started_comments, total=len(saved))
            try:
                call = original_comments(crawler, note_id, xsec_token, asyncio.Semaphore(1))
                if effective_comment_timeout is not None:
                    return await asyncio.wait_for(call, effective_comment_timeout)
                return await call
            except Exception as exc:
                code = 'comments_timeout' if isinstance(exc, asyncio.TimeoutError) else classify(exc)
                if code in FATAL_CODES:
                    emit('error', code=code)
                    raise
                if soft_failures:
                    emit('warning', platform='xhs', code='comments_skipped', index=started_comments, reason=code)
                else:
                    emit('error', code=code)
                return None

    store.update_xhs_note = save_note_once
    store.batch_update_xhs_note_comments = save_comments
    crawler_class.get_note_detail_async_task = detail
    crawler_class.get_comments = comments


def install_xhs_progress(emit, classify, *, page_stats=None):
    import config
    from var import source_keyword_var
    from media_platform.xhs.core import XiaoHongShuCrawler
    from media_platform.xhs.client import XiaoHongShuClient
    from store import xhs
    from platform_adapters import publication_matches, relevance_matches, strict_region_enabled, require_all_keywords_enabled

    original_page_comments = XiaoHongShuClient.get_note_comments
    async def bounded_xhs_comment_page(client, *args, **kwargs):
        return await asyncio.wait_for(original_page_comments(client, *args, **kwargs), timeout=45)
    XiaoHongShuClient.get_note_comments = bounded_xhs_comment_page

    def check_xhs_relevance(note):
        if not (strict_region_enabled() or require_all_keywords_enabled()):
            return True
        try:
            keyword = source_keyword_var.get()
        except LookupError:
            keyword = ''
        return relevance_matches(_xhs_note_text(note), keyword)

    unlimited_comments = os.environ.get('OPINION_UNLIMITED_COMMENTS') == '1' or int(getattr(config, 'CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES', 0)) > 20
    base_sleep = float(getattr(config, 'CRAWLER_MAX_SLEEP_SEC', 5.0))
    instrument_xhs(
        XiaoHongShuCrawler,
        xhs,
        emit,
        classify,
        timeout=45,
        comment_timeout=None if unlimited_comments else 60,
        soft_failures=True,
        date_matcher=publication_matches if os.environ.get('OPINION_START_DATE') else None,
        relevance_matcher=check_xhs_relevance if (strict_region_enabled() or require_all_keywords_enabled()) else None,
        page_stats=page_stats,
        extra_jitter=min(3.0, max(0.8, base_sleep * 0.4)),
    )

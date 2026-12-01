"""Small, bounded search jobs on top of the independently installed clients.

The upstream clients own platform protocols and storage formats. This module owns
our console's requested limits, progress events, and incremental persistence.
"""
import asyncio
import math
import os
from pathlib import Path

from manual_login import emit, error_code


class CollectorStageError(RuntimeError):
    def __init__(self, code):
        self.collector_code = code
        super().__init__(code)


async def bounded_call(awaitable, *, timeout=45, timeout_code='search_timeout'):
    """Bound the complete operation, including retries inside upstream clients."""
    try:
        return await asyncio.wait_for(awaitable, timeout=timeout)
    except TimeoutError as exc:
        raise CollectorStageError(timeout_code) from exc
    except Exception as exc:
        raise CollectorStageError(error_code(exc)) from exc


def stage(platform, name, keyword, index=0, total=0):
    emit('stage', platform=platform, stage=name, keyword=keyword, index=index, total=total)


def _keys(config):
    return [value.strip() for value in config.KEYWORDS.split(',') if value.strip()]


def _comments_enabled(config):
    return config.ENABLE_GET_COMMENTS and config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES > 0


async def _pause(config, sleep):
    # Keep the operator's configured request pacing; incremental display is not
    # implemented by increasing concurrency or bypassing platform restrictions.
    await sleep(config.CRAWLER_MAX_SLEEP_SEC)


async def _comments(platform, keyword, index, total, operation):
    stage(platform, 'comments', keyword, index, total)
    try:
        await bounded_call(operation, timeout=60, timeout_code='comments_timeout')
    except CollectorStageError as exc:
        emit('item_failed', platform=platform, stage='comments', index=index, total=total, code=exc.collector_code)
        # Partial text has already been stored. A restricted or failed comment
        # request terminates the job honestly instead of claiming full success.
        raise


async def tieba_first_level_comments(client, detail, config, store, sleep=asyncio.sleep):
    """Use existing page API/extractor without upstream's silent error handler."""
    maximum = config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES
    collected, seen = [], set()
    pages = max(0, int(getattr(detail, 'total_replay_page', 0)))
    for page in range(1, min(pages, maximum) + 1):
        response = await client._get_pc_page_data(note_id=detail.note_id, page=page)
        rows = client._page_extractor.extract_tieba_note_parent_comments_from_api(response, note_detail=detail)
        if not isinstance(rows, list):
            raise CollectorStageError('comments_invalid_response')
        selected = []
        for row in rows:
            identity = getattr(row, 'comment_id', None)
            if identity and identity not in seen:
                seen.add(identity)
                selected.append(row)
            if len(collected) + len(selected) >= maximum:
                break
        if not selected:
            break
        await store.batch_update_tieba_note_comments(detail.note_id, selected)
        collected.extend(selected)
        if len(collected) >= maximum:
            break
        await _pause(config, sleep)
    return collected


async def search_douyin(crawler, config, store, keyword_var, request_var, publish_type, sleep=asyncio.sleep):
    total_saved = 0
    maximum = config.CRAWLER_MAX_NOTES_COUNT
    for keyword in _keys(config):
        keyword_var.set(keyword)
        request_var.set(keyword)
        saved, seen, search_id = 0, set(), ''
        for page in range(max(1, config.START_PAGE), max(1, config.START_PAGE) + math.ceil(maximum / 10)):
            stage('dy', 'search', keyword, saved, maximum)
            response = await bounded_call(crawler.dy_client.search_info_by_keyword(
                keyword=keyword, offset=(page - 1) * 10,
                publish_time=publish_type(config.PUBLISH_TIME_TYPE), search_id=search_id))
            if not isinstance(response, dict) or not isinstance(response.get('data'), list):
                raise CollectorStageError('search_invalid_response')
            if str(response.get('status_code', 0)) != '0':
                raise CollectorStageError('platform_restricted')
            rows = response['data']
            emit('search_results', platform='dy', keyword=keyword, count=len(rows))
            if not rows:
                break
            search_id = response.get('extra', {}).get('logid', '')
            previous = saved
            for row in rows:
                if saved >= maximum:
                    break
                if not isinstance(row, dict):
                    continue
                note = row.get('aweme_info')
                if not isinstance(note, dict):
                    mixed = row.get('aweme_mix_info') or {}
                    note = next((item for item in mixed.get('mix_items', []) if isinstance(item, dict)), None)
                if not isinstance(note, dict) or not note.get('aweme_id') or note['aweme_id'] in seen:
                    continue
                seen.add(note['aweme_id'])
                await store.update_douyin_aweme(aweme_item=note)
                saved += 1
                total_saved += 1
                emit('result_saved', platform='dy', count=total_saved)
                if _comments_enabled(config):
                    await _comments('dy', keyword, saved, maximum, crawler.dy_client.get_aweme_all_comments(
                        aweme_id=note['aweme_id'], crawl_interval=config.CRAWLER_MAX_SLEEP_SEC,
                        is_fetch_sub_comments=False, callback=store.batch_update_dy_aweme_comments,
                        max_count=config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES))
                    emit('result_saved', platform='dy', count=total_saved)
                await _pause(config, sleep)
            if saved == previous or saved >= maximum or response.get('has_more') == 0:
                break


async def search_weibo(crawler, config, store, keyword_var, filter_cards, search_type, sleep=asyncio.sleep):
    total_saved = 0
    maximum = config.CRAWLER_MAX_NOTES_COUNT
    types = {'default': search_type.DEFAULT, 'real_time': search_type.REAL_TIME,
             'popular': search_type.POPULAR, 'video': search_type.VIDEO}
    if config.WEIBO_SEARCH_TYPE not in types:
        raise CollectorStageError('search_invalid_response')
    for keyword in _keys(config):
        keyword_var.set(keyword)
        saved, seen = 0, set()
        for page in range(max(1, config.START_PAGE), max(1, config.START_PAGE) + math.ceil(maximum / 10)):
            stage('wb', 'search', keyword, saved, maximum)
            response = await bounded_call(crawler.wb_client.get_note_by_keyword(
                keyword=keyword, page=page, search_type=types[config.WEIBO_SEARCH_TYPE]))
            if not isinstance(response, dict) or not isinstance(response.get('cards'), list):
                raise CollectorStageError('search_invalid_response')
            rows = filter_cards(response['cards'])
            emit('search_results', platform='wb', keyword=keyword, count=len(rows))
            if not rows:
                break
            previous = saved
            for row in rows:
                if saved >= maximum:
                    break
                note = row.get('mblog') or {}
                note_id = note.get('id')
                if not note_id or note_id in seen:
                    continue
                seen.add(note_id)
                # Only retrieve full text for the selected note, never every
                # result on the returned page before the first write.
                if config.ENABLE_WEIBO_FULL_TEXT and note.get('isLongText'):
                    stage('wb', 'detail', keyword, saved + 1, maximum)
                    full = await bounded_call(crawler.wb_client.get_note_info_by_id(note_id), timeout_code='detail_timeout')
                    if not isinstance(full, dict) or not full.get('mblog'):
                        raise CollectorStageError('detail_invalid_response')
                    row = full
                await store.update_weibo_note(row)
                saved += 1
                total_saved += 1
                emit('result_saved', platform='wb', count=total_saved)
                if _comments_enabled(config):
                    await _comments('wb', keyword, saved, maximum, crawler.wb_client.get_note_all_comments(
                        note_id=note_id, crawl_interval=config.CRAWLER_MAX_SLEEP_SEC,
                        callback=store.batch_update_weibo_note_comments,
                        max_count=config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES))
                    emit('result_saved', platform='wb', count=total_saved)
                await _pause(config, sleep)
            if saved == previous or saved >= maximum:
                break


async def search_tieba(crawler, config, store, keyword_var, sort_type, note_type, sleep=asyncio.sleep):
    total_saved = 0
    maximum = config.CRAWLER_MAX_NOTES_COUNT
    for keyword in _keys(config):
        keyword_var.set(keyword)
        saved, seen = 0, set()
        for page in range(max(1, config.START_PAGE), max(1, config.START_PAGE) + math.ceil(maximum / 20)):
            stage('tieba', 'search', keyword, saved, maximum)
            rows = await bounded_call(crawler.tieba_client.get_notes_by_keyword(
                keyword=keyword, page=page, page_size=20,
                sort=sort_type.TIME_DESC, note_type=note_type.FIXED_THREAD))
            if not isinstance(rows, list):
                raise CollectorStageError('search_invalid_response')
            emit('search_results', platform='tieba', keyword=keyword, count=len(rows))
            if not rows:
                break
            previous = saved
            for row in rows:
                if saved >= maximum:
                    break
                note_id = getattr(row, 'note_id', None)
                if not note_id or note_id in seen:
                    continue
                seen.add(note_id)
                stage('tieba', 'detail', keyword, saved + 1, maximum)
                detail = await bounded_call(crawler.tieba_client.get_note_by_id(note_id), timeout_code='detail_timeout')
                if not detail:
                    raise CollectorStageError('detail_invalid_response')
                await store.update_tieba_note(detail)
                saved += 1
                total_saved += 1
                emit('result_saved', platform='tieba', count=total_saved)
                if _comments_enabled(config):
                    await _comments('tieba', keyword, saved, maximum,
                        tieba_first_level_comments(crawler.tieba_client, detail, config, store, sleep=sleep))
                    emit('result_saved', platform='tieba', count=total_saved)
                await _pause(config, sleep)
            if saved == previous or saved >= maximum:
                break


async def launch_dedicated_browser(crawler, chromium, playwright_proxy, user_agent=None, headless=True):
    platform = 'wb' if type(crawler).__name__ == 'WeiboCrawler' else 'tieba'
    profile = Path(os.environ['OPINION_PROFILE_DIR']) / platform
    profile.parent.mkdir(parents=True, exist_ok=True)
    # No channel='chrome': login-only and collection must launch the same
    # independently installed Chromium against the same platform directory.
    return await chromium.launch_persistent_context(
        str(profile), headless=headless, proxy=playwright_proxy,
        viewport={'width': 1280, 'height': 900}, user_agent=user_agent)


def install_platform_adapters():
    import config
    from var import source_keyword_var, request_keyword_var
    from media_platform.douyin.core import DouYinCrawler
    from media_platform.douyin.client import DouYinClient
    from media_platform.douyin.field import PublishTimeType
    from media_platform.weibo.core import WeiboCrawler
    from media_platform.weibo.client import WeiboClient
    from media_platform.weibo.field import SearchType
    from media_platform.weibo.help import filter_search_result_card
    from media_platform.tieba.core import TieBaCrawler
    from media_platform.tieba.field import SearchSortType, SearchNoteType
    from store import douyin, weibo, tieba

    async def dy_search(crawler):
        await search_douyin(crawler, config, douyin, source_keyword_var, request_keyword_var, PublishTimeType)
    async def wb_search(crawler):
        await search_weibo(crawler, config, weibo, source_keyword_var, filter_search_result_card, SearchType)
    async def tb_search(crawler):
        await search_tieba(crawler, config, tieba, source_keyword_var, SearchSortType, SearchNoteType)
    async def navigate_tieba(crawler):
        await crawler.context_page.goto(crawler.index_url, wait_until='domcontentloaded', timeout=60000)
    async def no_extra_tieba_search(crawler):
        # Console search must not append upstream-configured example forum jobs.
        return
    original_weibo_pong = WeiboClient.pong
    original_douyin_comments = DouYinClient.get_aweme_comments
    async def checked_douyin_comments(client, *args, **kwargs):
        response = await original_douyin_comments(client, *args, **kwargs)
        if not isinstance(response, dict) or str(response.get('status_code', 0)) != '0':
            raise CollectorStageError('platform_restricted')
        if not isinstance(response.get('comments'), list):
            # A successful API may represent a post with no comments as null.
            if response.get('comments') is None and response.get('total') == 0:
                return {**response, 'comments': []}
            raise CollectorStageError('comments_invalid_response')
        return response
    async def check_weibo_session(client):
        # Upstream pong performs five network retries of up to 60 seconds each
        # before opening login. Keep the login handoff reachable when it stalls.
        try:
            return await bounded_call(original_weibo_pong(client), timeout=20, timeout_code='network_error')
        except CollectorStageError as exc:
            emit('login_diagnostic', code='session_query_failed', reason=exc.collector_code)
            return False

    DouYinCrawler.search = dy_search
    DouYinClient.get_aweme_comments = checked_douyin_comments
    WeiboCrawler.search = wb_search
    TieBaCrawler.search = tb_search
    WeiboCrawler.launch_browser = launch_dedicated_browser
    WeiboClient.pong = check_weibo_session
    TieBaCrawler.launch_browser = launch_dedicated_browser
    TieBaCrawler._navigate_to_tieba_via_baidu = navigate_tieba
    TieBaCrawler.get_specified_tieba_notes = no_extra_tieba_search

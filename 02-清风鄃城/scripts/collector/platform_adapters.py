"""Search and comment adapters on top of the independently installed clients.

The upstream clients own platform protocols and storage formats. This module owns
our console's limits (including unlimited mode), pacing, region/keyword filtering,
soft-failure recovery, progress events, and incremental persistence.
"""
import asyncio
import itertools
import json
import math
import os
import random
import re
from pathlib import Path

from manual_login import emit, error_code

FATAL_CODES = frozenset({'platform_restricted', 'login_required', 'browser_closed', 'profile_busy', 'missing_dependency'})
WEIBO_EMPTY_MARKERS = ('暂无数据', '暂无内容', '这里还没有内容', '没有更多', '无搜索结果', '暂无评论', '暂时没有评论')
WEIBO_RESTRICTED_MARKERS = ('频繁', '访问受限', '安全验证', '访问验证', '风控', '验证码')
WEIBO_LOGIN_MARKERS = ('未登录', '请登录', '登录失效', 'login')
XIAJIN_UNIQUE_PLACES = ('夏津', '鄃城', '苏留庄', '新盛店', '郑保屯', '香赵庄', '渡口驿')
XIAJIN_QUALIFIED_TOWNS = ('银城街道', '北城街道', '南城镇', '东李镇', '白马湖镇', '雷集镇', '宋楼镇', '双庙镇', '田庄乡')
HTML_TAG_RE = re.compile(r'<[^>]+>')


class CollectorStageError(RuntimeError):
    def __init__(self, code):
        self.collector_code = code
        super().__init__(code)


async def bounded_call(awaitable, *, timeout=45, timeout_code='search_timeout'):
    """Bound a single network/API operation, including retries inside upstream clients."""
    try:
        return await asyncio.wait_for(awaitable, timeout=timeout)
    except TimeoutError as exc:
        raise CollectorStageError(timeout_code) from exc
    except CollectorStageError:
        raise
    except Exception as exc:
        raise CollectorStageError(error_code(exc)) from exc


def strict_region_enabled():
    return os.environ.get('OPINION_STRICT_REGION') == '1'


def require_all_keywords_enabled():
    return os.environ.get('OPINION_REQUIRE_ALL_KEYWORDS') == '1'


def tieba_forum_scan_enabled():
    return os.environ.get('OPINION_TIEBA_FORUM_SCAN') == '1'


def configured_region():
    return (os.environ.get('OPINION_REGION') or '夏津').strip() or '夏津'


def region_matches(text, forum_name=''):
    """Match target region in body/title/forum name; never trust search query or author nickname."""
    if not strict_region_enabled():
        return True
    region = configured_region()
    body = str(text or '')
    forum = str(forum_name or '')
    combined = f'{body} {forum}'
    if region and region in combined:
        return True
    if region in ('夏津', '夏津县'):
        if any(place in combined for place in XIAJIN_UNIQUE_PLACES):
            return True
        if '德州' in body and any(town in body for town in XIAJIN_QUALIFIED_TOWNS):
            return True
    return False


def keyword_terms_match(text, keyword, forum_name=''):
    if not require_all_keywords_enabled():
        return True
    kw = str(keyword or '').strip()
    if not kw or kw.startswith('贴吧：'):
        return True
    combined = f'{text or ""} {forum_name or ""}'.lower()
    region = configured_region().lower()
    terms = [part.strip().lower() for part in kw.split() if part.strip()]
    for term in terms:
        if term == region:
            if not region_matches(text, forum_name):
                return False
        elif term not in combined:
            return False
    return True


def relevance_matches(text, keyword='', forum_name='', *, check_terms=True):
    if not region_matches(text, forum_name):
        return False
    if check_terms and not keyword_terms_match(text, keyword, forum_name):
        return False
    return True


def _strip_html(value):
    return HTML_TAG_RE.sub(' ', str(value or ''))


def _weibo_note_text(row):
    note = (row.get('mblog') or {}) if isinstance(row, dict) else {}
    parts = [note.get('raw_text') or note.get('text') or '']
    page_info = note.get('page_info')
    if isinstance(page_info, dict):
        parts.append(page_info.get('page_title') or '')
        parts.append(page_info.get('content1') or '')
        parts.append(page_info.get('content2') or '')
    return _strip_html(' '.join(str(p) for p in parts if p))


def _douyin_note_text(note):
    if not isinstance(note, dict):
        return ''
    parts = [note.get('desc') or '', note.get('preview_title') or '']
    for extra in note.get('text_extra') or []:
        if isinstance(extra, dict) and extra.get('hashtag_name'):
            parts.append(str(extra['hashtag_name']))
    return ' '.join(str(p) for p in parts if p)


def publication_status(value):
    """Classify a post timestamp against OPINION_START_DATE in Beijing time."""
    cutoff = os.environ.get('OPINION_START_DATE')
    if not cutoff:
        return 'match'
    from datetime import datetime, timezone, timedelta
    zone = timezone(timedelta(hours=8))
    try:
        if value is None or value == '':
            return 'unknown'
        if isinstance(value, (int, float)) or str(value).isdigit():
            stamp = float(value)
            date = datetime.fromtimestamp(stamp / 1000 if stamp > 100000000000 else stamp, zone)
        else:
            raw = str(value).strip()
            if not raw:
                return 'unknown'
            try:
                date = datetime.fromisoformat(raw.replace('Z', '+00:00'))
            except ValueError:
                date = datetime.strptime(raw, '%a %b %d %H:%M:%S %z %Y')
            date = date.replace(tzinfo=zone) if date.tzinfo is None else date.astimezone(zone)
        return 'match' if date.date().isoformat() >= cutoff else 'older'
    except (ValueError, TypeError, OverflowError, OSError):
        return 'unknown'


def publication_matches(value):
    """Apply operator's Beijing publication cutoff before counting or fetching comments."""
    return publication_status(value) == 'match'


def stage(platform, name, keyword, index=0, total=0):
    emit('stage', platform=platform, stage=name, keyword=keyword, index=index, total=total)


def warn(platform, code, keyword='', index=0, reason=''):
    emit('warning', platform=platform, code=code, keyword=keyword, index=index, reason=reason)


def _keys(config):
    return [value.strip() for value in config.KEYWORDS.split(',') if value.strip()]


def _is_unlimited_notes(config):
    return os.environ.get('OPINION_UNLIMITED_NOTES') == '1' or int(getattr(config, 'CRAWLER_MAX_NOTES_COUNT', 0)) <= 0


def _is_unlimited_comments(config):
    return bool(getattr(config, 'ENABLE_GET_COMMENTS', False)) and (
        os.environ.get('OPINION_UNLIMITED_COMMENTS') == '1'
        or int(getattr(config, 'CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES', 0)) <= 0
    )


def _comments_enabled(config):
    return bool(getattr(config, 'ENABLE_GET_COMMENTS', False)) and (
        _is_unlimited_comments(config)
        or int(getattr(config, 'CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES', 0)) > 0
    )


def _parse_int_count(value):
    if value is None or value == '':
        return None
    try:
        return int(str(value).replace(',', '').strip())
    except (ValueError, TypeError):
        return None


def _jittered_delay(base_seconds):
    base = max(0.0, float(base_seconds))
    if base <= 0:
        return 0.0
    return base + random.uniform(0.0, min(3.0, base * 0.4))


async def _pause(config, sleep):
    # Keep the operator's configured request pacing with slight natural jitter.
    await sleep(_jittered_delay(getattr(config, 'CRAWLER_MAX_SLEEP_SEC', 5)))


async def _cooldown(config, sleep):
    base = max(float(getattr(config, 'CRAWLER_MAX_SLEEP_SEC', 5)) * 2.0, 10.0)
    await sleep(base + random.uniform(0.5, 3.0))


async def _keyword_cooldown(config, sleep):
    # Pause gently when transitioning to the next keyword to avoid back-to-back search bursts.
    base = max(float(getattr(config, 'CRAWLER_MAX_SLEEP_SEC', 5)) * 1.5, 8.0)
    await sleep(base + random.uniform(0.5, 3.0))


async def weibo_smart_request(client, method, url, **kwargs):
    """Avoid blind 5x retries on normal Weibo ok=0 empty pages or 0-comment responses."""
    from tools.httpx_util import make_async_client

    enable_return_response = kwargs.pop('return_response', False)
    max_attempts = 3
    last_exc = None
    for attempt in range(1, max_attempts + 1):
        await client._refresh_proxy_if_expired()
        try:
            async with make_async_client(proxy=client.proxy) as http_client:
                response = await http_client.request(method, url, timeout=client.timeout, **kwargs)
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                await asyncio.sleep(2)
                continue
            raise CollectorStageError(error_code(exc)) from exc

        if enable_return_response:
            return response

        if response.status_code in (403, 429, 418, 461, 471):
            raise CollectorStageError('platform_restricted')

        try:
            data = response.json()
        except (json.decoder.JSONDecodeError, ValueError):
            if attempt < max_attempts and (response.status_code == 432 or response.status_code >= 500):
                try:
                    await client.playwright_page.goto(client._host)
                    await asyncio.sleep(2 * attempt)
                    await client.update_cookies(browser_context=client.playwright_page.context)
                except Exception:
                    pass
                continue
            raise CollectorStageError('search_unavailable')

        if not isinstance(data, dict):
            raise CollectorStageError('search_invalid_response')

        ok_code = data.get('ok')
        if ok_code == 1:
            return data.get('data', {})

        msg = str(data.get('msg') or '').strip()
        if any(marker in msg for marker in WEIBO_RESTRICTED_MARKERS):
            raise CollectorStageError('platform_restricted')
        if any(marker in msg.lower() for marker in WEIBO_LOGIN_MARKERS):
            raise CollectorStageError('login_required')
        if not msg or any(marker in msg for marker in WEIBO_EMPTY_MARKERS):
            raise CollectorStageError('search_exhausted')
        raise CollectorStageError('search_unavailable')

    raise CollectorStageError(error_code(last_exc) if last_exc else 'search_unavailable')


async def weibo_first_level_comments(client, note_id, config, store, sleep=asyncio.sleep):
    """Paginate Weibo comments page-by-page with per-page timeout and unlimited support."""
    unlimited = _is_unlimited_comments(config)
    maximum = None if unlimited else int(config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES)
    collected, seen = [], set()
    max_id = -1
    max_id_type = 0
    while True:
        try:
            comments_res = await bounded_call(
                client.get_note_comments(note_id, max_id, max_id_type),
                timeout=45,
                timeout_code='comments_timeout',
            )
        except CollectorStageError as exc:
            if exc.collector_code == 'search_exhausted':
                break
            raise
        if not isinstance(comments_res, dict):
            raise CollectorStageError('comments_invalid_response')
        rows = comments_res.get('data') or []
        if not isinstance(rows, list):
            raise CollectorStageError('comments_invalid_response')
        selected = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            cid = str(row.get('id') or '')
            if cid and cid in seen:
                continue
            if cid:
                seen.add(cid)
            selected.append(row)
            if maximum is not None and len(collected) + len(selected) >= maximum:
                break
        if not selected:
            break
        await store.batch_update_weibo_note_comments(note_id, selected)
        collected.extend(selected)
        if maximum is not None and len(collected) >= maximum:
            break
        next_max_id = comments_res.get('max_id', 0)
        max_id_type = comments_res.get('max_id_type', 0)
        if not next_max_id or next_max_id == 0 or next_max_id == max_id:
            break
        max_id = next_max_id
        await _pause(config, sleep)
    return collected


async def douyin_first_level_comments(client, aweme_id, config, store, sleep=asyncio.sleep):
    """Paginate Douyin comments page-by-page with per-page timeout and unlimited support."""
    unlimited = _is_unlimited_comments(config)
    maximum = None if unlimited else int(config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES)
    collected, seen = [], set()
    cursor = 0
    while True:
        comments_res = await bounded_call(
            client.get_aweme_comments(aweme_id, cursor),
            timeout=45,
            timeout_code='comments_timeout',
        )
        if not isinstance(comments_res, dict):
            raise CollectorStageError('comments_invalid_response')
        rows = comments_res.get('comments') or []
        if not isinstance(rows, list):
            raise CollectorStageError('comments_invalid_response')
        selected = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            cid = str(row.get('cid') or row.get('comment_id') or '')
            if cid and cid in seen:
                continue
            if cid:
                seen.add(cid)
            selected.append(row)
            if maximum is not None and len(collected) + len(selected) >= maximum:
                break
        if not selected:
            break
        await store.batch_update_dy_aweme_comments(aweme_id, selected)
        collected.extend(selected)
        if maximum is not None and len(collected) >= maximum:
            break
        has_more = comments_res.get('has_more', 0)
        next_cursor = comments_res.get('cursor', 0)
        if not has_more or next_cursor == cursor:
            break
        cursor = next_cursor
        await _pause(config, sleep)
    return collected


async def tieba_first_level_comments(client, detail, config, store, sleep=asyncio.sleep):
    """Use existing page API/extractor with per-page timeout and unlimited support."""
    unlimited = _is_unlimited_comments(config)
    maximum = None if unlimited else int(config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES)
    collected, seen = [], set()
    pages = max(0, int(getattr(detail, 'total_replay_page', 0)))
    total_pages = pages if unlimited else min(pages, maximum)
    for page in range(1, total_pages + 1):
        response = await bounded_call(
            client._get_pc_page_data(note_id=detail.note_id, page=page),
            timeout=45,
            timeout_code='comments_timeout',
        )
        rows = client._page_extractor.extract_tieba_note_parent_comments_from_api(response, note_detail=detail)
        if not isinstance(rows, list):
            raise CollectorStageError('comments_invalid_response')
        selected = []
        for row in rows:
            identity = getattr(row, 'comment_id', None)
            if identity and identity not in seen:
                seen.add(identity)
                selected.append(row)
            if maximum is not None and len(collected) + len(selected) >= maximum:
                break
        if not selected:
            break
        await store.batch_update_tieba_note_comments(detail.note_id, selected)
        collected.extend(selected)
        if maximum is not None and len(collected) >= maximum:
            break
        await _pause(config, sleep)
    return collected


async def _run_comments_soft(platform, keyword, index, total, operation, *, per_page_bounded=False):
    stage(platform, 'comments', keyword, index, total)
    try:
        if per_page_bounded:
            await operation
        else:
            await bounded_call(operation, timeout=60, timeout_code='comments_timeout')
        return True
    except CollectorStageError as exc:
        if exc.collector_code == 'search_exhausted':
            return True
        if exc.collector_code in FATAL_CODES:
            emit('item_failed', platform=platform, stage='comments', index=index, total=total, code=exc.collector_code)
            raise
        reason = 'comments_unavailable' if exc.collector_code == 'search_unavailable' else exc.collector_code
        warn(platform, 'comments_skipped', keyword=keyword, index=index, reason=reason)
        return False


async def search_douyin(crawler, config, store, keyword_var, request_var, publish_type, sleep=asyncio.sleep):
    total_saved = 0
    unlimited = _is_unlimited_notes(config)
    maximum = None if unlimited else int(config.CRAWLER_MAX_NOTES_COUNT)
    global_seen = set()
    consecutive_keyword_failures = 0
    start_page = max(1, int(getattr(config, 'START_PAGE', 1)))
    filtering_relevance = strict_region_enabled() or require_all_keywords_enabled()
    for keyword_index, keyword in enumerate(_keys(config)):
        if keyword_index > 0:
            await _keyword_cooldown(config, sleep)
        keyword_var.set(keyword)
        request_var.set(keyword)
        saved, seen_in_keyword, search_id = 0, set(), ''
        consecutive_dup_pages = 0
        consecutive_irrelevant_pages = 0
        consecutive_comment_failures = 0
        max_pages = None if unlimited else (max(3, maximum * 3) if (os.environ.get('OPINION_START_DATE') or filtering_relevance) else math.ceil(maximum / 10))
        pages = itertools.count(start_page) if max_pages is None else range(start_page, start_page + max_pages)
        for page in pages:
            if page > start_page:
                await _pause(config, sleep)
            stage('dy', 'search', keyword, page, 0 if max_pages is None else max_pages)
            try:
                response = await bounded_call(crawler.dy_client.search_info_by_keyword(
                    keyword=keyword, offset=(page - 1) * 10,
                    publish_time=publish_type(config.PUBLISH_TIME_TYPE), search_id=search_id))
            except CollectorStageError as exc:
                if exc.collector_code == 'search_exhausted':
                    break
                if exc.collector_code in FATAL_CODES:
                    raise
                consecutive_keyword_failures += 1
                warn('dy', 'keyword_skipped', keyword=keyword, index=page, reason=exc.collector_code)
                if consecutive_keyword_failures >= 3 and saved == 0:
                    raise
                await _cooldown(config, sleep)
                break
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
            unseen_in_keyword = 0
            excluded_date = 0
            irrelevant_on_page = 0
            duplicates = 0
            for row in rows:
                if maximum is not None and saved >= maximum:
                    break
                if not isinstance(row, dict):
                    continue
                note = row.get('aweme_info')
                if not isinstance(note, dict):
                    mixed = row.get('aweme_mix_info') or {}
                    note = next((item for item in mixed.get('mix_items', []) if isinstance(item, dict)), None)
                if not isinstance(note, dict) or not note.get('aweme_id'):
                    duplicates += 1
                    continue
                aweme_id = note['aweme_id']
                if aweme_id not in seen_in_keyword:
                    seen_in_keyword.add(aweme_id)
                    unseen_in_keyword += 1
                if aweme_id in global_seen:
                    duplicates += 1
                    continue
                global_seen.add(aweme_id)
                if not publication_matches(note.get('create_time')):
                    excluded_date += 1
                    continue
                if filtering_relevance and not relevance_matches(_douyin_note_text(note), keyword):
                    irrelevant_on_page += 1
                    continue
                await store.update_douyin_aweme(aweme_item=note)
                saved += 1
                total_saved += 1
                consecutive_keyword_failures = 0
                emit('result_saved', platform='dy', count=total_saved)
                comment_count = _parse_int_count((note.get('statistics') or {}).get('comment_count'))
                if _comments_enabled(config) and (comment_count is None or comment_count > 0):
                    if consecutive_comment_failures < 5:
                        use_per_page = hasattr(crawler.dy_client, 'get_aweme_comments')
                        op = (
                            douyin_first_level_comments(crawler.dy_client, aweme_id, config, store, sleep=sleep)
                            if use_per_page
                            else crawler.dy_client.get_aweme_all_comments(
                                aweme_id=aweme_id, crawl_interval=config.CRAWLER_MAX_SLEEP_SEC,
                                is_fetch_sub_comments=False, callback=store.batch_update_dy_aweme_comments,
                                max_count=config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES)
                        )
                        ok = await _run_comments_soft('dy', keyword, saved, 0 if maximum is None else maximum, op, per_page_bounded=use_per_page)
                        if ok:
                            consecutive_comment_failures = 0
                        else:
                            consecutive_comment_failures += 1
                            if consecutive_comment_failures == 5:
                                warn('dy', 'comments_paused', keyword=keyword)
                        emit('result_saved', platform='dy', count=total_saved)
                await _pause(config, sleep)
            matched_on_page = saved - previous
            if filtering_relevance or excluded_date > 0:
                emit('page_filtered', platform='dy', index=page, count=matched_on_page, excluded=excluded_date, duplicates=duplicates, irrelevant=irrelevant_on_page)
            if (maximum is not None and saved >= maximum) or response.get('has_more') == 0:
                break
            if unseen_in_keyword == 0:
                consecutive_dup_pages += 1
                if consecutive_dup_pages >= 2:
                    warn('dy', 'duplicate_page_reached', keyword=keyword, index=page)
                    break
            else:
                consecutive_dup_pages = 0
            if filtering_relevance:
                if matched_on_page == 0 and irrelevant_on_page > 0 and excluded_date == 0:
                    consecutive_irrelevant_pages += 1
                    if consecutive_irrelevant_pages >= 2:
                        warn('dy', 'irrelevant_pages_reached', keyword=keyword, index=page)
                        break
                elif matched_on_page > 0:
                    consecutive_irrelevant_pages = 0


async def search_weibo(crawler, config, store, keyword_var, filter_cards, search_type, sleep=asyncio.sleep):
    total_saved = 0
    unlimited = _is_unlimited_notes(config)
    maximum = None if unlimited else int(config.CRAWLER_MAX_NOTES_COUNT)
    global_seen = set()
    consecutive_keyword_failures = 0
    filtering_relevance = strict_region_enabled() or require_all_keywords_enabled()
    types = {'default': search_type.DEFAULT, 'real_time': search_type.REAL_TIME,
             'popular': search_type.POPULAR, 'video': search_type.VIDEO}
    if config.WEIBO_SEARCH_TYPE not in types:
        raise CollectorStageError('search_invalid_response')
    effective_search_type = (
        types['real_time']
        if os.environ.get('OPINION_START_DATE') and config.WEIBO_SEARCH_TYPE == 'default'
        else types[config.WEIBO_SEARCH_TYPE]
    )
    start_page = max(1, int(getattr(config, 'START_PAGE', 1)))
    for keyword_index, keyword in enumerate(_keys(config)):
        if keyword_index > 0:
            await _keyword_cooldown(config, sleep)
        keyword_var.set(keyword)
        saved, seen_in_keyword = 0, set()
        comment_notes = []
        consecutive_old_pages = 0
        consecutive_dup_pages = 0
        consecutive_irrelevant_pages = 0
        max_pages = None if unlimited else max(3, maximum * 3)
        pages = itertools.count(start_page) if max_pages is None else range(start_page, start_page + max_pages)
        for page in pages:
            if page > start_page:
                await _pause(config, sleep)
            stage('wb', 'search', keyword, page, 0 if max_pages is None else max_pages)
            try:
                response = await bounded_call(crawler.wb_client.get_note_by_keyword(
                    keyword=keyword, page=page, search_type=effective_search_type))
            except CollectorStageError as exc:
                if exc.collector_code == 'search_exhausted':
                    break
                if exc.collector_code in FATAL_CODES:
                    raise
                consecutive_keyword_failures += 1
                warn('wb', 'keyword_skipped', keyword=keyword, index=page, reason=exc.collector_code)
                if consecutive_keyword_failures >= 3 and saved == 0:
                    raise
                await _cooldown(config, sleep)
                break
            if not isinstance(response, dict) or not isinstance(response.get('cards'), list):
                raise CollectorStageError('search_invalid_response')
            rows = filter_cards(response['cards'])
            emit('search_results', platform='wb', keyword=keyword, count=len(rows))
            if not rows:
                break
            previous = saved
            excluded_date = 0
            older_on_page = 0
            irrelevant_on_page = 0
            duplicates = 0
            unseen_in_keyword = 0
            for row in rows:
                if maximum is not None and saved >= maximum:
                    break
                note = row.get('mblog') or {}
                note_id = note.get('id')
                if not note_id:
                    duplicates += 1
                    continue
                if note_id not in seen_in_keyword:
                    seen_in_keyword.add(note_id)
                    unseen_in_keyword += 1
                if note_id in global_seen:
                    duplicates += 1
                    continue
                global_seen.add(note_id)
                date_state = publication_status(note.get('created_at') or note.get('create_time'))
                if date_state != 'match':
                    excluded_date += 1
                    if date_state == 'older':
                        older_on_page += 1
                    continue
                is_long = bool(config.ENABLE_WEIBO_FULL_TEXT and note.get('isLongText'))
                if filtering_relevance and not is_long and not relevance_matches(_weibo_note_text(row), keyword):
                    irrelevant_on_page += 1
                    continue
                # Only retrieve full text for the selected note, never every
                # result on the returned page before the first write.
                if is_long:
                    stage('wb', 'detail', keyword, saved + 1, 0 if maximum is None else maximum)
                    try:
                        full = await bounded_call(crawler.wb_client.get_note_info_by_id(note_id), timeout_code='detail_timeout')
                        if isinstance(full, dict) and full.get('mblog'):
                            row = full
                        else:
                            warn('wb', 'detail_skipped', keyword=keyword, index=saved + 1, reason='detail_invalid_response')
                    except CollectorStageError as exc:
                        if exc.collector_code in FATAL_CODES:
                            raise
                        warn('wb', 'detail_skipped', keyword=keyword, index=saved + 1, reason=exc.collector_code)
                    if filtering_relevance and not relevance_matches(_weibo_note_text(row), keyword):
                        irrelevant_on_page += 1
                        await _pause(config, sleep)
                        continue
                await store.update_weibo_note(row)
                saved += 1
                total_saved += 1
                consecutive_keyword_failures = 0
                emit('result_saved', platform='wb', count=total_saved)
                saved_note = row.get('mblog') or note
                comments_count = _parse_int_count(saved_note.get('comments_count'))
                if comments_count is None or comments_count > 0:
                    comment_notes.append(note_id)
                await _pause(config, sleep)
            matched_on_page = saved - previous
            emit('page_filtered', platform='wb', index=page, count=matched_on_page, excluded=excluded_date, duplicates=duplicates, irrelevant=irrelevant_on_page)
            if maximum is not None and saved >= maximum:
                break
            if unseen_in_keyword == 0:
                consecutive_dup_pages += 1
                if consecutive_dup_pages >= 2:
                    warn('wb', 'duplicate_page_reached', keyword=keyword, index=page)
                    break
            else:
                consecutive_dup_pages = 0
            if filtering_relevance:
                if matched_on_page == 0 and irrelevant_on_page > 0 and excluded_date == 0:
                    consecutive_irrelevant_pages += 1
                    if consecutive_irrelevant_pages >= 2:
                        warn('wb', 'irrelevant_pages_reached', keyword=keyword, index=page)
                        break
                elif matched_on_page > 0:
                    consecutive_irrelevant_pages = 0
            if os.environ.get('OPINION_START_DATE') and effective_search_type == types['real_time']:
                if matched_on_page == 0 and older_on_page > 0:
                    consecutive_old_pages += 1
                    if consecutive_old_pages >= 2:
                        warn('wb', 'date_cutoff_reached', keyword=keyword, index=page)
                        break
                elif matched_on_page > 0:
                    consecutive_old_pages = 0

        if _comments_enabled(config) and comment_notes:
            consecutive_comment_failures = 0
            for comment_index, note_id in enumerate(comment_notes, 1):
                if consecutive_comment_failures >= 5:
                    warn('wb', 'comments_paused', keyword=keyword)
                    break
                use_per_page = hasattr(crawler.wb_client, 'get_note_comments')
                op = (
                    weibo_first_level_comments(crawler.wb_client, note_id, config, store, sleep=sleep)
                    if use_per_page
                    else crawler.wb_client.get_note_all_comments(
                        note_id=note_id, crawl_interval=config.CRAWLER_MAX_SLEEP_SEC,
                        callback=store.batch_update_weibo_note_comments,
                        max_count=config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES)
                )
                ok = await _run_comments_soft('wb', keyword, comment_index, len(comment_notes), op, per_page_bounded=use_per_page)
                if ok:
                    consecutive_comment_failures = 0
                else:
                    consecutive_comment_failures += 1
                    await _pause(config, sleep)
                emit('result_saved', platform='wb', count=total_saved)


async def _tieba_process_job(crawler, config, store, keyword_var, label, fetch_page, *, global_seen, total_saved, maximum, start_page, check_relevance, check_terms, forum_fallback='', sleep=asyncio.sleep):
    keyword_var.set(label)
    saved, seen_in_job = 0, set()
    consecutive_old_pages = 0
    consecutive_dup_pages = 0
    consecutive_irrelevant_pages = 0
    consecutive_comment_failures = 0
    max_pages = None if maximum is None else (max(3, maximum * 3) if (os.environ.get('OPINION_START_DATE') or check_relevance) else math.ceil(maximum / 20))
    pages = itertools.count(start_page) if max_pages is None else range(start_page, start_page + max_pages)
    failed_completely = False
    last_error = None
    for page in pages:
        if page > start_page:
            await _pause(config, sleep)
        stage('tieba', 'search', label, page, 0 if max_pages is None else max_pages)
        try:
            rows = await bounded_call(fetch_page(page))
        except CollectorStageError as exc:
            if exc.collector_code == 'search_exhausted':
                break
            if exc.collector_code in FATAL_CODES:
                raise
            last_error = exc
            failed_completely = saved == 0
            warn('tieba', 'keyword_skipped', keyword=label, index=page, reason=exc.collector_code)
            await _cooldown(config, sleep)
            break
        if not isinstance(rows, list):
            raise CollectorStageError('search_invalid_response')
        emit('search_results', platform='tieba', keyword=label, count=len(rows))
        if not rows:
            break
        previous = saved
        unseen_in_job = 0
        older_on_page = 0
        excluded_date = 0
        irrelevant_on_page = 0
        duplicates = 0
        for row in rows:
            if maximum is not None and saved >= maximum:
                break
            note_id = getattr(row, 'note_id', None)
            if not note_id:
                duplicates += 1
                continue
            if note_id not in seen_in_job:
                seen_in_job.add(note_id)
                unseen_in_job += 1
            if note_id in global_seen:
                duplicates += 1
                continue
            global_seen.add(note_id)
            row_forum = getattr(row, 'tieba_name', '') or forum_fallback
            row_preview = f"{getattr(row, 'title', '') or ''} {getattr(row, 'desc', '') or ''}".strip()
            if check_relevance and (row_preview or row_forum):
                if not region_matches(row_preview, row_forum):
                    irrelevant_on_page += 1
                    continue
            row_date_raw = getattr(row, 'publish_time', None)
            if row_date_raw:
                preview_date_state = publication_status(row_date_raw)
                if preview_date_state != 'match':
                    excluded_date += 1
                    if preview_date_state == 'older':
                        older_on_page += 1
                    continue
            stage('tieba', 'detail', label, saved + 1, 0 if maximum is None else maximum)
            try:
                detail = await bounded_call(crawler.tieba_client.get_note_by_id(note_id), timeout_code='detail_timeout')
            except CollectorStageError as exc:
                if exc.collector_code in FATAL_CODES:
                    raise
                warn('tieba', 'detail_skipped', keyword=label, index=saved + 1, reason=exc.collector_code)
                continue
            if not detail:
                warn('tieba', 'detail_skipped', keyword=label, index=saved + 1, reason='detail_invalid_response')
                continue
            detail_forum = getattr(detail, 'tieba_name', '') or row_forum
            if detail_forum and not getattr(detail, 'tieba_name', ''):
                try:
                    detail.tieba_name = detail_forum
                except Exception:
                    pass
            detail_text = f"{getattr(detail, 'title', '') or ''} {getattr(detail, 'desc', '') or ''}".strip()
            if check_relevance and (detail_text or detail_forum):
                if not relevance_matches(detail_text, label, detail_forum, check_terms=check_terms):
                    irrelevant_on_page += 1
                    await _pause(config, sleep)
                    continue
            date_state = publication_status(getattr(detail, 'publish_time', None))
            if date_state != 'match':
                excluded_date += 1
                if date_state == 'older':
                    older_on_page += 1
                continue
            await store.update_tieba_note(detail)
            saved += 1
            total_saved += 1
            emit('result_saved', platform='tieba', count=total_saved)
            replay_num = _parse_int_count(getattr(detail, 'total_replay_num', None))
            if _comments_enabled(config) and (replay_num is None or replay_num > 0):
                if consecutive_comment_failures < 5:
                    ok = await _run_comments_soft(
                        'tieba', label, saved, 0 if maximum is None else maximum,
                        tieba_first_level_comments(crawler.tieba_client, detail, config, store, sleep=sleep),
                        per_page_bounded=True,
                    )
                    if ok:
                        consecutive_comment_failures = 0
                    else:
                        consecutive_comment_failures += 1
                        if consecutive_comment_failures == 5:
                            warn('tieba', 'comments_paused', keyword=label)
                    emit('result_saved', platform='tieba', count=total_saved)
            await _pause(config, sleep)
        matched_on_page = saved - previous
        if check_relevance or excluded_date > 0:
            emit('page_filtered', platform='tieba', index=page, count=matched_on_page, excluded=excluded_date, duplicates=duplicates, irrelevant=irrelevant_on_page)
        if maximum is not None and saved >= maximum:
            break
        if unseen_in_job == 0:
            consecutive_dup_pages += 1
            if consecutive_dup_pages >= 2:
                warn('tieba', 'duplicate_page_reached', keyword=label, index=page)
                break
        else:
            consecutive_dup_pages = 0
        if check_relevance:
            if matched_on_page == 0 and irrelevant_on_page > 0 and excluded_date == 0:
                consecutive_irrelevant_pages += 1
                if consecutive_irrelevant_pages >= 2:
                    warn('tieba', 'irrelevant_pages_reached', keyword=label, index=page)
                    break
            elif matched_on_page > 0:
                consecutive_irrelevant_pages = 0
        if os.environ.get('OPINION_START_DATE'):
            if matched_on_page == 0 and older_on_page > 0:
                consecutive_old_pages += 1
                if consecutive_old_pages >= 2:
                    warn('tieba', 'date_cutoff_reached', keyword=label, index=page)
                    break
            elif matched_on_page > 0:
                consecutive_old_pages = 0
        elif matched_on_page == 0 and unseen_in_job == 0:
            break
    return total_saved, saved, failed_completely, last_error


async def search_tieba(crawler, config, store, keyword_var, sort_type, note_type, sleep=asyncio.sleep):
    total_saved = 0
    unlimited = _is_unlimited_notes(config)
    maximum = None if unlimited else int(config.CRAWLER_MAX_NOTES_COUNT)
    global_seen = set()
    consecutive_keyword_failures = 0
    start_page = max(1, int(getattr(config, 'START_PAGE', 1)))
    filtering_relevance = strict_region_enabled() or require_all_keywords_enabled()

    scanned_forum = False
    if tieba_forum_scan_enabled() and hasattr(crawler.tieba_client, 'get_notes_by_tieba_name'):
        forum_target = configured_region().removesuffix('吧') or '夏津'
        forum_label = f'贴吧：{forum_target}吧'
        scanned_forum = True
        total_saved, _, _, _ = await _tieba_process_job(
            crawler, config, store, keyword_var, forum_label,
            lambda page: crawler.tieba_client.get_notes_by_tieba_name(tieba_name=forum_target, page_num=(page - 1) * 30),
            global_seen=global_seen, total_saved=total_saved, maximum=maximum, start_page=start_page,
            check_relevance=False, check_terms=False, forum_fallback=f'{forum_target}吧', sleep=sleep,
        )

    for keyword_index, keyword in enumerate(_keys(config)):
        if scanned_forum or keyword_index > 0:
            await _keyword_cooldown(config, sleep)
        total_saved, saved_for_kw, failed_completely, last_error = await _tieba_process_job(
            crawler, config, store, keyword_var, keyword,
            lambda page, kw=keyword: crawler.tieba_client.get_notes_by_keyword(
                keyword=kw, page=page, page_size=20,
                sort=sort_type.TIME_DESC, note_type=note_type.FIXED_THREAD),
            global_seen=global_seen, total_saved=total_saved, maximum=maximum, start_page=start_page,
            check_relevance=filtering_relevance, check_terms=require_all_keywords_enabled(), sleep=sleep,
        )
        if failed_completely and last_error is not None:
            consecutive_keyword_failures += 1
            if consecutive_keyword_failures >= 3:
                raise last_error
        elif saved_for_kw > 0:
            consecutive_keyword_failures = 0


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
    WeiboClient.request = weibo_smart_request
    TieBaCrawler.search = tb_search
    WeiboCrawler.launch_browser = launch_dedicated_browser
    WeiboClient.pong = check_weibo_session
    TieBaCrawler.launch_browser = launch_dedicated_browser
    TieBaCrawler._navigate_to_tieba_via_baidu = navigate_tieba
    TieBaCrawler.get_specified_tieba_notes = no_extra_tieba_search

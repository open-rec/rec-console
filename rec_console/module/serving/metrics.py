"""Bounded standalone replay and common report checks for both deployments."""

from collections import defaultdict
from math import ceil, erfc, sqrt


def counts():
    return dict.fromkeys(
        "users converters requests cards clicked dislikes items p99 missing "
        "errors empty degraded timedOut invalid overlap".split(), 0)


def standalone(rows, plan):
    groups = {g: counts() for g in 'AB'}
    events = defaultdict(list)
    outcomes, decisions, unique = {}, {}, {}
    for row in rows:
        if row['kind'] == 'retraction':
            unique.pop(row['eventId'], None)
            continue
        trace = row["traceId"]
        if row['kind'] == 'event':
            if row['eventId']:
                unique[row['eventId']] = row
        elif (row["ab_id"], row["revision"]) == (
                plan["ab_id"], plan["revision"]):
            if row['kind'] == 'decision':
                decisions.setdefault(trace, row)
            else:
                outcomes[trace] = row

    for event in unique.values():
        events[event['traceId']].append(event)
    latencies = defaultdict(list)
    inventory = defaultdict(set)
    assigned = {}
    for trace, decision in sorted(decisions.items(), key=lambda pair: (
            pair[1]['loggedAt'], pair[0])):
        arm = decision['group_id']
        stats = groups[arm]
        stats['requests'] += 1
        subject = decision['subject']
        first = subject not in assigned
        if first:
            stats['users'] += 1
            assigned[subject] = arm
        if assigned[subject] != arm:
            stats['overlap'] += 1
        result = outcomes.get(trace)
        if result is None:
            stats['missing'] += 1
            continue
        if any(result[k] != decision[k] for k in (
                'group_id', 'checksum', 'runtime', 'graphVersion')):
            stats['invalid'] += 1
            continue
        latencies[arm].append(result['elapsedMs'])
        stats['errors'] += result['status'] != 'ok'
        stats['empty'] += not result['items'] and result['status'] == 'ok'
        for key in ('timedOut', 'degraded'):
            stats[key] += bool(result[key])
        seen, clicked, dislikes = {}, set(), set()
        for event in sorted(events[trace], key=lambda e: (
                int(e['time']), e['type'] != 'expose')):
            if event['type'] not in ('expose', 'click', 'dislike'):
                continue
            pos = event['position']
            when = int(event['time'])
            delta = when - result['loggedAt'] // 1000
            if (subject != event['subject']
                    or event['scene'] != decision['scene']
                    or event['requestId'] != decision['requestId']
                    or not 1 <= pos <= len(result['items'])
                    or result['items'][pos - 1] != event['itemId']):
                stats['invalid'] += 1
            elif event['type'] == 'expose' and 0 <= delta <= 300:
                seen.setdefault(pos, when)
                inventory[arm].add(event['itemId'])
            elif (event['type'] != 'expose' and pos in seen
                  and 0 <= when - seen[pos] <= 1800):
                if event['type'] == 'click':
                    clicked.add(pos)
                else:
                    dislikes.add(pos)
            else:
                stats['invalid'] += 1
        stats['cards'] += len(seen)
        stats['clicked'] += len(clicked)
        stats['dislikes'] += len(dislikes)
        stats['converters'] += first and bool(clicked)

    for arm, stats in groups.items():
        stats['items'] = len(inventory[arm])
        times = sorted(latencies[arm])
        if times:
            stats['p99'] = times[ceil(.99 * len(times)) - 1]
    return groups


def wilson(p, n):
    z = 1.959963984540054
    scale = 1 + z ** 2 / n
    mid = (p + z ** 2 / (2 * n)) / scale
    half = z * sqrt((p * (1 - p) + z ** 2 / (4 * n)) / n) / scale
    return mid - half, mid + half


def compare(groups, plan, policy, lost, cluster, mature):
    a, b = groups['A'], groups['B']
    blocks = []
    interval = delta = srm = None
    if not cluster:
        blocks.append("Standalone 仅供诊断，最多保留 24 小时和一万条记录")
    if not mature:
        blocks.append("观察窗口或迟到等待期未结束")
    if lost or any(g[k] for g in (a, b)
                   for k in ('overlap', 'invalid', 'missing')):
        blocks.append("存在丢失、跨组或归因异常")
    if min(a['users'], b['users']) < policy['minUsers']:
        blocks.append("样本不足")
    if not a['cards'] or not b['cards']:
        blocks.append("缺少有效曝光")
    if plan['a']['checksum'] == plan['b']['checksum']:
        blocks.append("A/A 校验，仅用于验证分流")
    total = a['users'] + b['users']
    weight = plan['bWeightBps'] / 10000
    if total:
        srm = erfc(abs(b['users'] - weight * total)
                   / sqrt(2 * total * weight * (1 - weight)))
        if srm < .001:
            blocks.append("分组比例异常")
    if a['users'] and b['users']:
        pa = a['converters'] / a['users']
        pb = b['converters'] / b['users']
        la, ua = wilson(pa, a['users'])
        lb, ub = wilson(pb, b['users'])
        delta = pb - pa
        interval = [
            delta - sqrt((pb - lb) ** 2 + (ua - pa) ** 2),
            delta + sqrt((ub - pb) ** 2 + (pa - la) ** 2)]
        if interval[0] <= policy['minLiftBps'] / 10000:
            blocks.append("收益证据不足")
        for metric in ('errors', 'degraded', 'timedOut', 'empty', 'dislikes'):
            base = 'cards' if metric == 'dislikes' else 'requests'
            if (b[metric] / max(b[base], 1)
                    > a[metric] / max(a[base], 1) + .005):
                blocks.append(f"{metric} 增幅超过 0.5 个百分点")
        if b['p99'] > policy['maxP99']:
            blocks.append("P99 超过上限")
    return dict(groups=groups, lost=lost, blockers=blocks, delta=delta,
                interval=interval, srm=srm, cluster=cluster)

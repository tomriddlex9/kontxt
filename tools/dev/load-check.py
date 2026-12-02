"""Bounded synthetic load check for the plan's local latency budgets."""
import argparse
import asyncio
import json
import math
import os
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

root = Path(__file__).resolve().parents[2]
for line in (root / '.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        os.environ.setdefault(key, value)
parser = argparse.ArgumentParser()
parser.add_argument('--requests', type=int, default=120)
parser.add_argument('--concurrency', type=int, default=6)
args = parser.parse_args()
if not 1 <= args.requests <= 1000 or not 1 <= args.concurrency <= 32:
    parser.error('Use 1..1000 requests and 1..32 concurrent requests')


async def main():
    studio, runtime = os.environ['STUDIO_API_URL'], os.environ['ORCHESTRATOR_URL']
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(studio + '/v1/auth/login', json={
            'email': 'admin@context.local', 'password': os.environ['SEED_ADMIN_PASSWORD']})
        response.raise_for_status()
        session = response.json()['session_token']
        session_headers = {'authorization': 'Bearer ' + session}
        try:
            response = await client.get(studio + '/v1/auth/me', headers=session_headers)
            response.raise_for_status()
            headers = {'authorization': 'Bearer ' + response.json()['access_token']}
            semaphore = asyncio.Semaphore(args.concurrency)
            start_date = (date.today() + timedelta(days=30)).isoformat()
            result = {'requestsPerRoute': args.requests, 'concurrency': args.concurrency, 'routes': {}}
            for route, budget in [('structured', 300), ('ask', 1500)]:
                async def run(index):
                    async with semaphore:
                        employee, expected = [('E1042', 'yes_with_conditions'), ('E1107', 'no'),
                                              ('E1219', 'no'), ('E1301', 'cant_decide')][index % 4]
                        payload = {'employee_id': employee, 'inputs': {
                            'days': 5, 'start_date': start_date, 'destination': 'Dubai', 'abroad_days': 10}}
                        path = '/v1/contexts/ctx_wfa:run'
                        if route == 'ask':
                            path = '/v1/ask'
                            payload['context_id'] = 'ctx_wfa'
                            payload['question'] = f'Can I take 5 days leave from {start_date} then work from Dubai for 10 days?'
                        began = time.perf_counter()
                        response = await client.post(runtime + path, json=payload, headers=headers)
                        response.raise_for_status()
                        assert response.json()['outcome']['value'] == expected, 'Outcome changed under load'
                        return (time.perf_counter() - began) * 1000
                began = time.perf_counter()
                latencies = sorted(await asyncio.gather(*(run(i) for i in range(args.requests))))
                p95 = latencies[math.ceil(len(latencies) * .95) - 1]
                result['routes'][route] = {'p50Ms': round(latencies[len(latencies)//2], 2),
                    'p95Ms': round(p95, 2), 'maxMs': round(max(latencies), 2), 'budgetMs': budget,
                    'passed': p95 < budget, 'requestsPerSecond': round(args.requests / (time.perf_counter()-began), 2)}
            (root / '.local').mkdir(exist_ok=True)
            (root / '.local/load-check.json').write_text(json.dumps(result, indent=2) + '\n')
            print(json.dumps(result, indent=2))
            assert all(route['passed'] for route in result['routes'].values()), 'Local latency target exceeded'
        finally:
            await client.post(studio + '/v1/auth/logout', headers=session_headers)


asyncio.run(main())

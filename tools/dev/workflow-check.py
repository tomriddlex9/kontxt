"""Verify a real test job is accepted offline and completes after worker recovery.

Run `queue` with the local worker stopped, restart it, then run `verify`.
Only control identifiers are stored between the two invocations.
"""
import argparse
import json
import os
import time
from pathlib import Path

import httpx

root = Path(__file__).resolve().parents[2]
for line in (root / '.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key,value = line.split('=',1)
        os.environ.setdefault(key,value)
parser = argparse.ArgumentParser()
parser.add_argument('action',choices=['queue','verify'])
args = parser.parse_args()
state_file = root / '.local/workflow-check.json'
with httpx.Client(base_url=os.environ['STUDIO_API_URL'],timeout=20) as client:
    response = client.post('/v1/auth/login',json={'email':'owner@context.local',
        'password':os.environ['SEED_ADMIN_PASSWORD']})
    response.raise_for_status()
    headers = {'authorization':'Bearer '+response.json()['session_token']}
    try:
        if args.action == 'queue':
            response = client.post('/v1/contexts',headers=headers,json={'name':'Worker recovery verification',
                'question':'Can this employee take the requested privilege leave?',
                'source':'template','templateId':'ctx_pl_elig','domain':'HR'})
            response.raise_for_status()
            context = response.json()
            # Explicitly confirm the authored fixture candidates before testing.
            # No approvals, access grants or publication rights are inferred.
            mappings = context['assembly']['mappings']
            for mapping in mappings.values():
                if mapping['target']['kind'] != 'none':
                    mapping['status'] = 'confirmed'
            response = client.patch(f"/v1/contexts/{context['id']}/versions/{context['version']}/data",
                headers=headers,json={'revision':context['assembly']['revision'],'patch':{'mappings':mappings}})
            response.raise_for_status()
            context = response.json()
            confirmed = [f"{pin['kpId']}:{rule_id}" for pin in context['pins'] for rule_id in pin['ruleIds']]
            response = client.patch(f"/v1/contexts/{context['id']}/versions/{context['version']}/knowledge",
                headers=headers,json={'revision':context['assembly']['revision'],'patch':{'confirmedRules':confirmed}})
            response.raise_for_status()
            context = response.json()
            response = client.post(f"/v1/contexts/{context['id']}/versions/{context['version']}/tests:run",headers=headers)
            assert response.status_code==202, 'Test work must be accepted into the durable queue'
            job = response.json()
            status = client.get('/v1/agent-runs/'+job['id'],headers=headers)
            status.raise_for_status()
            assert status.json()['status']=='queued', 'Stop the local worker before the queue phase'
            state_file.write_text(json.dumps({'contextId':context['id'],'version':context['version'],'jobId':job['id']}))
            print('Test job accepted while worker stopped; durable queued status confirmed.')
        else:
            state = json.loads(state_file.read_text())
            for _ in range(200):
                response = client.get('/v1/agent-runs/'+state['jobId'],headers=headers)
                response.raise_for_status()
                status = response.json()['status']
                if status in {'done','failed'}:
                    break
                time.sleep(.2)
            assert status=='done', 'Recovered test execution did not complete'
            response = client.get('/v1/contexts/'+state['contextId'],headers=headers)
            response.raise_for_status()
            tests = response.json()['assembly']['tests']
            assert tests and tests['pass']==tests['total'] and tests['total']>0
            events = client.get('/v1/agent-runs/'+state['jobId']+'/events',headers=headers)
            assert events.status_code==200 and 'event: done' in events.text
            print(f"Worker recovery passed: {tests['pass']}/{tests['total']} actual examples persisted and progress replayed.")
    finally:
        client.post('/v1/auth/logout',headers=headers)

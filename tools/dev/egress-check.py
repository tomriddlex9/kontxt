"""Real signed local handoff → durable ingestion → nine proposal adapters."""
import json
import os
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

import httpx
import jwt

root = Path(__file__).resolve().parents[2]
for line in (root / '.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key,value = line.split('=',1)
        os.environ.setdefault(key,value)
seed = json.loads((root/'db/seed/demo.json').read_text())
event = {'specversion':'1.0','id':'evt_'+uuid.uuid4().hex,'type':'handoff.created','source':'helio-kp',
    'time':datetime.now(UTC).isoformat(),'data':{'name':'Signed intake verification '+uuid.uuid4().hex[:8],
    'domain':'HR','pins':next(c['pins'] for c in seed['contexts'] if c['id']=='ctx_wfa')}}
signature = jwt.encode(event,(root/'.local/keys/egress-private.pem').read_bytes(),algorithm='EdDSA',
                       headers={'kid':'local-egress'})
with httpx.Client(base_url=os.environ['STUDIO_API_URL'],timeout=20) as client:
    response = client.post('/v1/auth/login',json={'email':'admin@context.local',
        'password':os.environ['SEED_ADMIN_PASSWORD']})
    response.raise_for_status()
    headers = {'authorization':'Bearer '+response.json()['session_token']}
    response = client.get('/v1/settings',headers=headers)
    response.raise_for_status()
    enabled = response.json().get('egressEnabled',False)
    try:
        client.patch('/v1/settings',headers=headers,json={'egressEnabled':True}).raise_for_status()
        response = client.post('/v1/egress/events',json=event,headers={'x-signature':signature})
        response.raise_for_status()
        assert response.json()['status']=='applied'
        duplicate = client.post('/v1/egress/events',json=event,headers={'x-signature':signature})
        assert duplicate.json()['status']=='duplicate'
        for _ in range(200):
            response = client.get('/v1/contexts',headers=headers)
            response.raise_for_status()
            matches = [c for c in response.json() if c['name']==event['data']['name']]
            if matches:
                response = client.get('/v1/contexts/'+matches[0]['id'],headers=headers)
                response.raise_for_status()
                context = response.json()
                agents = {p['agent'] for p in context['assembly']['proposals']}
                if len(agents)==9:
                    break
            time.sleep(.2)
        assert len(agents)==9, 'Signed intake did not complete all nine proposal adapters'
        assert context['state']=='suggested' and context['assembly']['tests'] is None
        assert context['assembly']['submitted'] is False
        print('Signed handoff passed: idempotent intake, Suggested Context, nine proposal adapters, no automatic approval/publication.')
    finally:
        client.patch('/v1/settings',headers=headers,json={'egressEnabled':enabled}).raise_for_status()
        client.post('/v1/auth/logout',headers=headers)

"""Checks real local services without printing credentials, facts or access claims."""
import json
import os
import time
from datetime import date, timedelta
from pathlib import Path

import httpx
from jsonschema import Draft202012Validator

root = Path(__file__).resolve().parents[2]
for line in (root/'.env').read_text().splitlines():
    if line and not line.startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        os.environ.setdefault(key, value)
studio = os.environ['STUDIO_API_URL']
runtime = os.environ['ORCHESTRATOR_URL']
schema = json.loads((root/'packages/contracts/schemas/models.schema.json').read_text())

def validate(model, value):
    Draft202012Validator({**schema, '$ref': '#/$defs/'+model}).validate(value)

with httpx.Client(timeout=20) as client:
    for base in [studio, runtime]:
        client.get(base+'/readyz').raise_for_status()
    assert client.get(studio+'/v1/contexts').status_code == 401
    response = client.post(studio+'/v1/auth/login', json={
        'email': 'admin@context.local', 'password': os.environ['SEED_ADMIN_PASSWORD']})
    response.raise_for_status()
    session = response.json()['session_token']
    headers = {'authorization': 'Bearer '+session}
    me = client.get(studio+'/v1/auth/me', headers=headers)
    me.raise_for_status()
    identity = me.json()
    validate('AppUser', identity['user'])
    bootstrap = client.get(studio+'/v1/bootstrap', headers=headers)
    bootstrap.raise_for_status()
    validate('Bootstrap', bootstrap.json())
    runtime_headers = {'authorization': 'Bearer '+identity['access_token']}
    for employee, expected in [('E1042','yes_with_conditions'),('E1107','no'),('E1219','no'),('E1301','cant_decide')]:
        response = client.post(runtime+'/v1/contexts/ctx_wfa:run', headers=runtime_headers, json={
            'employee_id':employee, 'mode':'live',
            'inputs': {'days':5, 'start_date':(date.today()+timedelta(days=30)).isoformat(), 'abroad_days':10, 'destination':'Dubai'}})
        response.raise_for_status()
        package=response.json()
        validate('ContextPackage', package)
        assert package['outcome']['value']==expected, (employee,package['outcome']['value'])
        assert package['citations'] and package['rules'] and package['trace_id']
        if expected=='cant_decide':
            assert package['missing'] and package['missing'][0]['owner']
        for attempt in range(30):
            saved=client.get(studio+'/v1/runs/'+package['run_id'],headers=headers)
            if saved.status_code==200:
                break
            time.sleep(.1)
        saved.raise_for_status()
        assert saved.json()==package, 'Historical package must be an exact saved snapshot'
    assert client.get(studio+'/v1/runs/run_missing',headers=headers).status_code==404
    client.post(studio+'/v1/auth/logout',headers=headers).raise_for_status()
    assert client.get(studio+'/v1/auth/me',headers=headers).status_code==401
print('Real-service integration passed: login, contract bootstrap, four CEL outcomes, saved immutable packages, logout.')

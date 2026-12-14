import os
import time
from datetime import UTC, datetime
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import make_conninfo
from pydantic import ValidationError

from app import main


@pytest.mark.parametrize('data', [{'before_rate': -1}, {'after_rate': 1.1}, {'latency_seconds': float('inf')},
                                  {'next_failure': 'timeout'}, {'unexpected': True}])
def test_fault_configuration_rejects_invalid_values(data):
    with pytest.raises(ValidationError):
        main.Faults.model_validate(data)


def test_fault_probability_precedes_after_and_one_shot_overrides_it():
    assert main.choose_failure(main.Faults(before_rate=1, after_rate=1)) == 'before'
    assert main.choose_failure(main.Faults(before_rate=0, after_rate=1)) == 'after'
    assert main.choose_failure(main.Faults(before_rate=1, next_failure='after')) == 'after'
    assert main.choose_failure(main.Faults()) is None


@pytest.fixture
def isolated_provider(monkeypatch):
    dsn = os.environ.get('INFRA_TEST_DSN')
    if not dsn:
        pytest.skip('Set INFRA_TEST_DSN to a PostgreSQL database where the test user can create a schema')
    schema = f'test_{uuid4().hex}'
    with psycopg.connect(dsn, autocommit=True) as admin:
        admin.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(schema)))
        monkeypatch.setenv('INFRA_DATABASE_URL', make_conninfo(dsn, options=f'-c search_path={schema}'))
        monkeypatch.setenv('INFRA_TOKEN', 'pytest-only-token')
        monkeypatch.setenv('INFRA_ENABLE_FAULT_CONTROLS', 'true')
        monkeypatch.setenv('INFRA_CREATE_DELAY_SECONDS', '1')
        now = datetime(2026, 12, 14, 12, tzinfo=UTC)

        async def test_clock(_client):
            return now

        monkeypatch.setattr(main, 'business_time', test_clock)
        try:
            yield now, {'X-Internal-Token': 'pytest-only-token'}
        finally:
            admin.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(sql.Identifier(schema)))


def test_before_failure_creates_no_server_and_after_failure_survives_restart(isolated_provider):
    now, headers = isolated_provider
    resource = str(uuid4())
    operation = f'/operations/{uuid4()}'
    payload = {'resource_id': resource, 'action': 'create', 'name': 'batch-worker'}
    with TestClient(main.app, headers=headers) as client:
        assert client.put('/faults', json={'next_failure': 'before'}).status_code == 200
        assert client.put(operation, json=payload).status_code == 503
        assert client.get(f'/servers/{resource}').status_code == 404
        assert client.get(operation).json()['applied_at'] is None
        assert client.put('/faults', json={'next_failure': 'after'}).status_code == 200
        assert client.put(operation, json=payload).status_code == 503
        assert client.get(operation).json()['server']['state'] == 'provisioning'

    with TestClient(main.app, headers=headers) as client:
        result = client.put(operation, json=payload)
        assert result.status_code == 200
        assert result.json()['applied_at'] == now.isoformat().replace('+00:00', 'Z')
        assert client.put(operation, json={**payload, 'name': 'different'}).status_code == 409
        assert len(client.get('/servers').json()) == 1
        assert client.get('/servers?unknown=true').status_code == 400
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            if client.get(f'/servers/{resource}').json()['state'] == 'running':
                break
            time.sleep(0.1)
        else:
            pytest.fail('Persisted provisioning did not resume after restart')
        stop = f'/operations/{uuid4()}'
        assert client.put('/faults', json={'next_failure': 'after'}).status_code == 200
        assert client.put(stop, json={'resource_id': resource, 'action': 'stop'}).status_code == 503
        assert client.get(stop).json()['server']['state'] == 'stopped'
        delete = f'/operations/{uuid4()}'
        assert client.put('/faults', json={'next_failure': 'after'}).status_code == 200
        assert client.put(delete, json={'resource_id': resource, 'action': 'delete'}).status_code == 503
        assert client.get(delete).json()['server']['state'] == 'deleted'
